import { connectToDatabase } from "../database/mongoose";
import { CartService } from "./CartService";
import { OrderService } from "./OrderService";
import { OrderNumberService } from "./OrderNumberService";
import { AddressService } from "./AddressService";
import { Kitchen } from "../models/Kitchen";
import { MenuItem } from "../models/MenuItem";
import { SystemSetting } from "../models/SystemSetting";
import { User } from "../models/User";
import { Order } from "../models/Order";
import { PidgeService } from "./delivery/PidgeService";
import { PaymentService } from "./finance/PaymentService";
import { geocodePuneAddress } from "../lib/geocoding";

export interface CheckoutDeliveryDetails {
  lat?: number | null;
  lng?: number | null;
  roadDistanceKm?: number | null;
  exactAddress?: string | null;
  googleAddress?: string | null;
  contactPhone?: string | null;
  specialInstructions?: string | null;
  cashfreeOrderId?: string | null;
  cashfreePaymentId?: string | null;
}

export class CheckoutService {
  /**
   * Orchestrates the entire checkout flow:
   * 1. Validates kitchen, cart, prices, and full delivery address + coordinates.
   * 2. Saves the Order.
   * 3. Dispatches the order to Pidge with pickup/drop addresses, coordinates, and items if enabled.
   */
  static async processCheckout(
    userId: string,
    kitchenId: string,
    cartItems: { dishId: string; qty: number }[],
    couponCode: string | null,
    addressString: string | undefined,
    paymentMethod: string,
    deliveryDetails?: CheckoutDeliveryDetails,
  ) {
    await connectToDatabase();

    // 1. Verify kitchen exists
    const kitchen = await Kitchen.findById(kitchenId).lean();
    if (!kitchen) {
      throw new Error("Kitchen not found.");
    }

    // 2. Validate Cart and Resolve dropoff coordinates first so ₹30/km delivery pricing is authoritative
    if (cartItems.length === 0) {
      throw new Error("Cart is empty.");
    }

    let resolvedLat =
      typeof deliveryDetails?.lat === "number" && !Number.isNaN(deliveryDetails.lat)
        ? deliveryDetails.lat
        : null;
    let resolvedLng =
      typeof deliveryDetails?.lng === "number" && !Number.isNaN(deliveryDetails.lng)
        ? deliveryDetails.lng
        : null;

    // Never pass exactAddress to geocoding if coordinates weren't supplied; only geocode googleAddress or addressString
    if (resolvedLat === null || resolvedLng === null) {
      const geoTarget = (deliveryDetails?.googleAddress || (!deliveryDetails?.exactAddress ? addressString : "") || "").trim();
      if (geoTarget) {
        const geo = await geocodePuneAddress(geoTarget);
        if (geo) {
          resolvedLat = geo.lat;
          resolvedLng = geo.lng;
        }
      }
    }

    const { totals, validCartItems } = await CartService.calculateCart(
      kitchenId,
      cartItems,
      couponCode,
      {
        customerLat: resolvedLat,
        customerLng: resolvedLng,
        roadDistanceKm: deliveryDetails?.roadDistanceKm,
      },
    );
    if (validCartItems.length === 0) {
      throw new Error("No valid items in cart. Dishes may be unavailable.");
    }

    // 4. Validate and structure full address without truncation (preserving exact user-typed address verbatim)
    const addressSnapshot = AddressService.validateAndFormat(
      addressString,
      { lat: resolvedLat, lng: resolvedLng },
      deliveryDetails?.contactPhone,
      deliveryDetails?.exactAddress,
      deliveryDetails?.googleAddress,
    );
    if (!addressSnapshot) {
      throw new Error("Delivery address is missing or invalid.");
    }

    // Persist phone onto User record if missing and provided at checkout
    const contactPhone = deliveryDetails?.contactPhone?.trim();
    if (contactPhone) {
      const dbUser = (await User.findById(userId).select("phone").lean()) as any;
      if (dbUser && !dbUser.phone) {
        await User.findByIdAndUpdate(userId, { phone: contactPhone });
      }
    }

    // 5. Generate Order Snapshots
    const dishIds = validCartItems.map((i) => i.menuItemId);
    const menuItems = await MenuItem.find({ _id: { $in: dishIds } }).lean();
    const itemMap = new Map(
      menuItems.map((m: any) => {
        let price = Number(m.price);
        if (kitchenId && m.branchPricing && Array.isArray(m.branchPricing)) {
          const override = m.branchPricing.find(
            (bp: any) => bp.kitchenId?.toString() === kitchenId.toString()
          );
          if (override && override.price !== undefined && override.price !== null) {
            price = Number(override.price) || price;
          }
        }
        return [m._id.toString(), { name: m.name, price }];
      }),
    );

    const orderItemsSnapshot = validCartItems.map((item) => {
      const dishDetails = itemMap.get(item.menuItemId.toString());
      return {
        menuItem: item.menuItemId,
        dishName: dishDetails ? dishDetails.name : "Unknown Dish",
        quantity: item.quantity,
        price: dishDetails ? dishDetails.price : 0,
        specialInstructions: "",
      };
    });

    const orderNumber = OrderNumberService.generate();
    const orderPayload = {
      orderNumber,
      customer: userId,
      kitchen: kitchenId,
      kitchenName: kitchen.name,
      deliveryAddress: addressSnapshot,
      specialInstructions: deliveryDetails?.specialInstructions?.trim() || undefined,
      items: orderItemsSnapshot,
      subtotal: totals.subtotal,
      deliveryFee: totals.deliveryFee,
      deliveryDistance: totals.distanceKm ?? undefined,
      tax: totals.tax,
      discount: totals.discount,
      grandTotal: totals.grandTotal,
      couponCode,
      paymentMethod,
      paymentStatus: paymentMethod === "cod" ? "pending" : "completed",
      orderStatus: "placed",
      estimatedDeliveryTime: new Date(Date.now() + 30 * 60000),
      timeline: [{ status: "placed", time: new Date() }],
    };

    // 6. Create Order
    const newOrder = await OrderService.createOrder(orderPayload);

    // 6.5 Link or record Cashfree Transaction
    try {
      await PaymentService.attachOrRecordCheckoutTransaction({
        orderId: newOrder._id.toString(),
        customerId: userId,
        kitchenId,
        amount: totals.grandTotal,
        paymentMethod,
        cashfreeOrderId: deliveryDetails?.cashfreeOrderId,
        cashfreePaymentId: deliveryDetails?.cashfreePaymentId,
      });
    } catch (txErr: any) {
      console.error("Transaction record warning for order", orderNumber, ":", txErr?.message);
    }

    // 7. Clear user's DB cart
    await CartService.clearUserCart(userId, kitchenId);

    // 8. Automatically dispatch to Pidge with full pickup, dropoff & item details
    let pidgeOrderId: string | null = null;
    let pidgeError: string | null = null;
    try {
      const settings = (await SystemSetting.findOne().lean()) as any;
      if (!settings || settings.pidgeIntegrationActive !== false) {
        const dispatchRes = await PidgeService.dispatchOrderToPidge(newOrder._id.toString());
        pidgeOrderId = dispatchRes?.pidgeOrderId || null;
      }
    } catch (err: any) {
      pidgeError = err?.message || "Pidge auto-dispatch failed";
      console.error("Auto Pidge dispatch error for order", orderNumber, ":", pidgeError);
      try {
        await Order.findByIdAndUpdate(newOrder._id, {
          $push: {
            timeline: {
              status: "placed",
              time: new Date(),
              updatedBy: "System (Pidge Dispatch)",
              role: "system",
              remarks: `Auto Pidge dispatch failed: ${pidgeError}. Admin can retry dispatch.`,
            },
          },
        });
      } catch {}
    }

    return {
      order: newOrder,
      pidgeOrderId,
      pidgeError,
    };
  }
}
