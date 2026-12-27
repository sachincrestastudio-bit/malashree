"use server";

import { CheckoutService, type CheckoutDeliveryDetails } from "../services/CheckoutService";
import { getAssignedKitchenId, getAssignedKitchenDetails } from "./kitchen";
import { getCurrentUser } from "./user";
import { connectToDatabase } from "../database/mongoose";
import { Order } from "../models/Order";
import { PidgeService } from "../services/delivery/PidgeService";
import { ShadowfaxService } from "../services/delivery/ShadowfaxService";
import { withDeliveryLock } from "../services/delivery/DeliveryLock";
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";

/**
 * Validates and places an order based on the user's cart,
 * requesting delivery from Shadowfax.
 */
export const placeOrder = async (
  cartItems: { dishId: string; qty: number }[],
  couponCode: string | null,
  addressString: string | undefined,
  paymentMethod: string,
  preferredBranchIdentifier?: string,
  deliveryDetails?: CheckoutDeliveryDetails,
) => {
  try {
    let kitchenId = await getAssignedKitchenId();
    if (preferredBranchIdentifier) {
      const resolvedKitchen = await getAssignedKitchenDetails(preferredBranchIdentifier);
      if (resolvedKitchen?._id) {
        kitchenId = resolvedKitchen._id.toString();
      }
    }

    if (!kitchenId) {
      return { success: false, error: "Kitchen assignment is missing. Please refresh." };
    }

    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "You must be logged in to place an order." };
    }

    if (paymentMethod === "cod" || paymentMethod === "cash") {
      return { success: false, error: "Cash on Delivery (COD) is not available. Please choose online payment." };
    }

    const { order } = await CheckoutService.processCheckout(
      user.id,
      kitchenId,
      cartItems,
      couponCode,
      addressString,
      paymentMethod,
      deliveryDetails,
    );

    return {
      success: true,
      orderNumber: order.orderNumber,
    };
  } catch (error: any) {
    console.error("placeOrder error:", error);
    return { success: false, error: error.message || "An error occurred during checkout." };
  }
};

/**
 * Allows the customer (or admin/kitchen manager) to immediately cancel an order
 * and cancel the linked courier delivery.
 */
export const cancelCustomerOrderAction = async (
  orderIdOrNumber: string,
  reason = "Cancelled by customer from order page",
) => {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Please log in to cancel this order." };
    }

    await connectToDatabase();

    const isObjectId = mongoose.Types.ObjectId.isValid(orderIdOrNumber);
    const matchingOrder = await Order.findOne({
      $or: [
        { orderNumber: orderIdOrNumber },
        ...(isObjectId ? [{ _id: orderIdOrNumber }] : []),
      ],
    });

    if (!matchingOrder) {
      return { success: false, error: "Order not found." };
    }

    const isOwner = matchingOrder.customer?.toString() === user.id;
    const isPrivileged = user.role === "admin" || user.role === "kitchen_manager";
    if (!isOwner && !isPrivileged) {
      return { success: false, error: "Unauthorized: You cannot cancel this order." };
    }

    const orderId = matchingOrder._id.toString();
    return await withDeliveryLock(orderId, async () => {
      const order = await Order.findById(orderId);
      if (!order) return { success: false, error: "Order not found." };

      if (order.orderStatus === "delivered") {
        return { success: false, error: "Delivered orders cannot be cancelled." };
      }

      if (order.orderStatus === "cancelled") {
        return {
          success: true,
          alreadyCancelled: true,
          orderNumber: order.orderNumber,
          pidgeCancelled: Boolean(order.pidgeOrderId),
        };
      }

      await ShadowfaxService.cancel(orderId, reason, isOwner ? "Customer" : "Seller");

      let pidgeCancelled = false;
      let pidgeCancelMessage: string | null = null;

      if (order.pidgeOrderId) {
        const pidgeRes = await PidgeService.cancelDelivery(order.pidgeOrderId, reason);
        pidgeCancelled = Boolean(pidgeRes.success);
        if (!pidgeRes.success) {
          pidgeCancelMessage =
            typeof pidgeRes.rawResponse === "string"
              ? pidgeRes.rawResponse
              : pidgeRes.rawResponse?.error?.message || `Pidge cancel HTTP ${pidgeRes.httpStatus}`;
        } else {
          order.pidgeStatus = "CANCELLED";
        }
      }

      order.orderStatus = "cancelled";
      if (!order.timeline) order.timeline = [];
      order.timeline.push({
        status: "cancelled",
        time: new Date(),
        updatedBy: user.id,
        role: isOwner ? "customer" : user.role,
        remarks: order.pidgeOrderId
          ? pidgeCancelled
            ? `${reason} · Pidge task ${order.pidgeOrderId} cancelled`
            : `${reason} · Pidge cancel notice: ${pidgeCancelMessage}`
          : reason,
      });

      await order.save();

      try {
        revalidatePath(`/orders/${order.orderNumber}/track`);
        revalidatePath(`/orders/${order._id.toString()}/track`);
        revalidatePath("/profile");
        revalidatePath("/admin/orders");
        revalidatePath("/kitchen/dashboard");
        revalidatePath("/kitchen/orders");
      } catch {}

      return {
        success: true,
        orderNumber: order.orderNumber,
        pidgeOrderId: order.pidgeOrderId || null,
        pidgeCancelled,
        pidgeCancelMessage,
      };
    });
  } catch (error: any) {
    console.error("cancelCustomerOrderAction error:", error);
    return { success: false, error: error.message || "Failed to cancel order." };
  }
};
