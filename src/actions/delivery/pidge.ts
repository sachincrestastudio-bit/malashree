"use server";

import { PidgeService } from "@/services/delivery/PidgeService";
import { Order } from "@/models/Order";
import { connectToDatabase } from "@/database/mongoose";
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";

export async function dispatchOrderToPidgeAction(orderId: string) {
  try {
    const res = await PidgeService.dispatchOrderToPidge(orderId);
    try {
      revalidatePath(`/admin/orders`);
      revalidatePath(`/kitchen/order/${orderId}`);
      revalidatePath(`/orders/${orderId}/track`);
    } catch {}
    return { success: true, trackingUrl: res.trackingUrl, pidgeOrderId: res.pidgeOrderId };
  } catch (err: any) {
    console.error("dispatchOrderToPidgeAction error:", err);
    return { error: err.message || "Failed to dispatch order to Pidge" };
  }
}

export async function syncPidgeOrderAction(orderId: string) {
  try {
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
