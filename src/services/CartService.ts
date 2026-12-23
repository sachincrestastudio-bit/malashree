import mongoose from "mongoose";
import { connectToDatabase } from "../database/mongoose";
import { Cart } from "../models/Cart";
import { MenuItem } from "../models/MenuItem";
import { SystemSetting } from "../models/SystemSetting";
import { Kitchen } from "../models/Kitchen";
import { PricingService, DEFAULT_DELIVERY_RATE_PER_KM } from "./PricingService";
import { CouponService } from "./CouponService";
import { findDish } from "../lib/data";

export interface CartDeliveryGeo {
  customerLat?: number | null;
  customerLng?: number | null;
  roadDistanceKm?: number | null;
}

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function resolveKitchenLatLng(kitchen: any): { lat: number; lng: number } | null {
  const raw = kitchen?.location?.coordinates;
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const c0 = Number(raw[0]);
  const c1 = Number(raw[1]);
  if (!Number.isFinite(c0) || !Number.isFinite(c1)) return null;
  if (c0 < 50 && c1 > 60) return { lat: c0, lng: c1 };
  return { lat: c1, lng: c0 };
}

export class CartService {
  /**
   * Calculates the trusted server-side totals for an array of requested items,
   * applying dynamic GST and distance-based ₹30/km delivery pricing from MongoDB.
   */
  static async calculateCart(
    kitchenId: string,
    requestedItems: { dishId: string; qty: number }[],
    couponCode: string | null = null,
    deliveryGeo?: CartDeliveryGeo,
  ) {
    await connectToDatabase();

    const objectIds = requestedItems
      .map((i) => i.dishId)
      .filter((id) => mongoose.Types.ObjectId.isValid(id));

    let validItems: any[] = [];
    if (objectIds.length > 0) {
      validItems = await MenuItem.find({
        _id: { $in: objectIds },
        deletedAt: null,
      }).lean();
    }

    const validItemsMap = new Map(
      validItems.map((item: any) => {
        let price = Number(item.price);
        if (kitchenId && item.branchPricing && Array.isArray(item.branchPricing)) {
          const override = item.branchPricing.find(
            (bp: any) => bp.kitchenId?.toString() === kitchenId.toString()
          );
          if (override && override.price !== undefined && override.price !== null) {
            price = Number(override.price) || price;
          }
        }
        return [item._id.toString(), price];
      })
    );

    const itemsToPrice = [];
    const validCartItems = [];

    for (const req of requestedItems) {
      let price = validItemsMap.get(req.dishId);
      if (price === undefined) {
        const staticDish = findDish(req.dishId);
        if (staticDish) price = staticDish.price;
      }
      if (price !== undefined && req.qty > 0) {
        itemsToPrice.push({ price, quantity: req.qty });
        if (mongoose.Types.ObjectId.isValid(req.dishId)) {
          validCartItems.push({ menuItemId: req.dishId, quantity: req.qty });
        }
      }
    }

    // Read system settings and kitchen coordinates
    const [settings, kitchen] = await Promise.all([
      SystemSetting.findOne().lean() as Promise<any>,
      mongoose.Types.ObjectId.isValid(kitchenId)
        ? (Kitchen.findById(kitchenId).select("location").lean() as Promise<any>)
        : Promise.resolve(null),
    ]);

    const taxPercentage = settings?.taxPercentage ?? 5;
    const packagingCharge = settings?.packagingCharge ?? 15;
    const platformFee = settings?.platformFee ?? 5;
    const deliveryFeePerKm = settings?.deliveryFeePerKm ?? DEFAULT_DELIVERY_RATE_PER_KM;
    const defaultDeliveryFee = settings?.deliveryFeePerKm ?? settings?.defaultDeliveryFee ?? deliveryFeePerKm;
    const freeDeliveryThreshold = settings?.freeDeliveryThreshold ?? 0;

    // Resolve distance in km from coordinates (preferring plausible Google road distance)
    let resolvedDistanceKm: number | null = null;
    const kitchenCoords = resolveKitchenLatLng(kitchen);
    const hasClientCoords =
      typeof deliveryGeo?.customerLat === "number" &&
      Number.isFinite(deliveryGeo.customerLat) &&
      typeof deliveryGeo?.customerLng === "number" &&
      Number.isFinite(deliveryGeo.customerLng);

    const candidateRoadKm =
      typeof deliveryGeo?.roadDistanceKm === "number" &&
      Number.isFinite(deliveryGeo.roadDistanceKm) &&
      deliveryGeo.roadDistanceKm >= 0
        ? Math.round(deliveryGeo.roadDistanceKm * 10) / 10
        : null;

    if (kitchenCoords && hasClientCoords) {
      const straightKm = Math.max(
        0.1,
        Math.round(
          haversineDistanceKm(
            kitchenCoords.lat,
            kitchenCoords.lng,
            deliveryGeo!.customerLat!,
            deliveryGeo!.customerLng!,
          ) * 10,
        ) / 10,
      );
      if (
        candidateRoadKm !== null &&
        candidateRoadKm >= Math.max(0.1, straightKm * 0.85) &&
        candidateRoadKm <= Math.max(straightKm * 3.5, straightKm + 10)
      ) {
        resolvedDistanceKm = candidateRoadKm;
      } else {
        resolvedDistanceKm = straightKm;
      }
    } else if (candidateRoadKm !== null && candidateRoadKm <= 50) {
      resolvedDistanceKm = candidateRoadKm;
    }

    const discountPercentage = await CouponService.validateCoupon(kitchenId, couponCode);
    const totals = PricingService.calculateTotals(
      itemsToPrice,
      discountPercentage,
      taxPercentage,
      packagingCharge,
      platformFee,
      defaultDeliveryFee,
      freeDeliveryThreshold,
      resolvedDistanceKm,
      deliveryFeePerKm,
    );

    return { totals, validCartItems };
  }

  /**
   * Syncs a user's DB cart by completely recalculating it with the given items.
   */
  static async syncUserCart(
    userId: string,
    kitchenId: string,
    items: { dishId: string; qty: number }[],
    couponCode: string | null = null,
    deliveryGeo?: CartDeliveryGeo,
  ) {
    const { totals, validCartItems } = await this.calculateCart(
      kitchenId,
      items,
      couponCode,
      deliveryGeo,
    );

    const cart = await Cart.findOneAndUpdate(
      { userId, kitchenId, status: "active" },
      {
        $set: {
          items: validCartItems,
          couponCode,
          subtotal: totals.subtotal,
          discount: totals.discount,
          tax: totals.tax,
          deliveryFee: totals.deliveryFee,
          grandTotal: totals.grandTotal,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );

    return { cart, totals };
  }

  /**
   * Gets the active cart for a user in a specific kitchen.
   */
  static async getUserCart(userId: string, kitchenId: string) {
    await connectToDatabase();
    return await Cart.findOne({ userId, kitchenId, status: "active" }).lean();
  }

  /**
   * Clears the user's active cart for the kitchen.
   */
  static async clearUserCart(userId: string, kitchenId: string) {
    await connectToDatabase();
    await Cart.findOneAndDelete({ userId, kitchenId, status: "active" });
  }
}
