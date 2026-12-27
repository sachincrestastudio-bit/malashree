"use server";

import { PidgeService } from "@/services/delivery/PidgeService";
import { Order } from "@/models/Order";
import { connectToDatabase } from "@/database/mongoose";
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { getCurrentUser } from "@/actions/user";
import { withDeliveryLock } from "@/services/delivery/DeliveryLock";
import { ShadowfaxService } from "@/services/delivery/ShadowfaxService";

export async function dispatchOrderToPidgeAction(orderId: string) {
  try {
    const admin = await getCurrentUser();
    if (admin?.role !== "admin") return { error: "Admin access is required." };
    const res = await withDeliveryLock(orderId, async () => {
      const order = await Order.findById(orderId).lean();
      if (!order || !["placed", "accepted", "preparing", "ready"].includes(order.orderStatus)) {
        throw new Error("This order cannot be dispatched.");
      }
      if (order.pidgeOrderId || order.driverId) throw new Error("A delivery is already assigned to this order.");
      if (order.shadowfax?.orderId && order.shadowfax.status !== "CANCELLED" && !await PidgeService.getAuthToken()) {
        throw new Error("Pidge could not authenticate. Check its configuration before switching.");
      }
      await ShadowfaxService.cancel(orderId, "Seller switched delivery to Pidge", "Seller", true);
      const dispatchable = await Order.exists({
        _id: orderId,
        orderStatus: { $in: ["placed", "accepted", "preparing", "ready"] },
        pidgeOrderId: null,
        driverId: null,
        $or: [{ "shadowfax.orderId": null }, { "shadowfax.status": "CANCELLED" }],
      });
      if (!dispatchable) throw new Error("The courier assignment has changed. Refresh the order.");
      return PidgeService.dispatchOrderToPidge(orderId);
    });
    try {
      revalidatePath(`/admin/orders`);
      revalidatePath(`/kitchen/order/${orderId}`);
      revalidatePath(`/orders/${orderId}/track`);
    } catch {}
    return { success: true, trackingUrl: res.trackingUrl, pidgeOrderId: res.pidgeOrderId };
  } catch (err: any) {
    console.error("dispatchOrderToPidgeAction error:", err);
    return { error: err.message || "Failed to dispatch order to Pidge" };
  } finally {
    revalidatePath("/admin/orders");
  }
}

export async function syncPidgeOrderAction(orderId: string) {
  try {
    const admin = await getCurrentUser();
    if (admin?.role !== "admin") return { error: "Admin access is required." };
    await connectToDatabase();
    const isObjectId = mongoose.Types.ObjectId.isValid(orderId);
    const order = await Order.findOne({
      $or: [{ orderNumber: orderId }, ...(isObjectId ? [{ _id: orderId }] : [])],
    }).lean();

    if (!order) return { error: "Order not found" };
    if (!(order as any).pidgeOrderId) return { error: "Order has not been dispatched to Pidge yet" };

    const synced = await PidgeService.syncOrderTrackingFromPidge(order, true);
    try {
      revalidatePath(`/admin/orders`);
      revalidatePath(`/orders/${(order as any).orderNumber}/track`);
      revalidatePath(`/orders/${(order as any)._id.toString()}/track`);
    } catch {}

    return {
      success: true,
      pidgeStatus: synced?.pidgeStatus || (order as any).pidgeStatus,
      pidgeTrackingUrl: synced?.pidgeTrackingUrl || (order as any).pidgeTrackingUrl || null,
      pidgeTrackCode: synced?.pidgeTrackCode || (order as any).pidgeTrackCode || null,
      pidgeRiderName: synced?.pidgeRiderName || (order as any).pidgeRiderName || null,
    };
  } catch (err: any) {
    console.error("syncPidgeOrderAction error:", err);
    return { error: err.message || "Failed to sync Pidge order" };
  }
}
