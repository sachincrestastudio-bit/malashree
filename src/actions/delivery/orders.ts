"use server";

import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";
import { DriverProfile } from "@/models/DriverProfile";
import { Kitchen } from "@/models/Kitchen";
import { PidgeService } from "@/services/delivery/PidgeService";
import { geocodePuneAddress } from "@/lib/geocoding";
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";

export async function updateOrderStatus(orderId: string, newStatus: string) {
  try {
    await connectToDatabase();

    const isObjectId = mongoose.Types.ObjectId.isValid(orderId);
    const order = await Order.findOne({
      $or: [
        { orderNumber: orderId },
        ...(isObjectId ? [{ _id: orderId }] : []),
      ],
    });

    if (!order) return { error: "Order not found" };

    if (newStatus === "out_for_delivery" && order.orderStatus !== "ready") {
      return { error: "Only ready orders can be marked as picked up." };
    }

    order.orderStatus = newStatus;

    if (newStatus === "out_for_delivery") {
      order.pickedUpTime = new Date();
    } else if (newStatus === "delivered") {
      order.actualDeliveryTime = new Date();
    }

    order.timeline.push({
      status: newStatus,
      time: new Date(),
      updatedBy: "driver",
      role: "driver",
      remarks: `Order status updated to ${newStatus}`,
    });

    await order.save();

    revalidatePath(`/delivery/order/${orderId}`);
    revalidatePath("/delivery/orders");
    revalidatePath(`/orders/${orderId}/track`);

    return { success: true };
  } catch (err: any) {
    console.error("updateOrderStatus error:", err);
    return { error: "Failed to update order status" };
  }
}

export async function updateDriverGps(driverId: string, lat: number, lng: number) {
  try {
    await connectToDatabase();
    await DriverProfile.findOneAndUpdate(
      { user: driverId },
      {
        "location.lat": lat,
        "location.lng": lng,
        "location.lastUpdated": new Date(),
      },
      { upsert: true }
    );
    return { success: true };
  } catch (err: any) {
    console.error("updateDriverGps error:", err);
    return { error: "Failed to update driver GPS" };
  }
}

export async function getOrderTrackingData(orderId: string, forceSync = false) {
  try {
    await connectToDatabase();

    // Ensure models are registered
    Kitchen.modelName;
    DriverProfile.modelName;

    const isObjectId = mongoose.Types.ObjectId.isValid(orderId);
    const order = await Order.findOne({
      $or: [
        { orderNumber: orderId },
        ...(isObjectId ? [{ _id: orderId }] : []),
      ],
    })
      .populate("kitchen", "name location code address")
      .populate("driverId", "name phone")
      .lean();

    if (!order) return null;

    let driverProfile = null;
    if (order.driverId) {
      driverProfile = await DriverProfile.findOne({ user: (order.driverId as any)._id }).lean();
    }

    // Sync latest Pidge fulfillment/tracking info if Pidge order is active
    const pidgeLive = await PidgeService.syncOrderTrackingFromPidge(order, forceSync);

    const normalizedUrl = PidgeService.buildTrackingPortalUrl({
      trackCode: pidgeLive?.pidgeTrackCode ?? (order as any).pidgeTrackCode,
      pidgeOrderId: (order as any).pidgeOrderId,
      rawUrl: pidgeLive?.pidgeTrackingUrl ?? (order as any).pidgeTrackingUrl,
      isDev: (process.env.PIDGE_API_URL || "").includes(".dev."),
    });

    const sanitizedOrder: any = {
      ...order,
      ...(pidgeLive
        ? {
            pidgeStatus: pidgeLive.pidgeStatus ?? (order as any).pidgeStatus,
            pidgeTrackingUrl: normalizedUrl ?? (order as any).pidgeTrackingUrl,
            pidgeTrackCode: pidgeLive.pidgeTrackCode ?? (order as any).pidgeTrackCode,
            pidgeCarrierName: pidgeLive.pidgeCarrierName ?? (order as any).pidgeCarrierName,
            pidgeRiderName: pidgeLive.pidgeRiderName ?? (order as any).pidgeRiderName,
            pidgeRiderPhone: pidgeLive.pidgeRiderPhone ?? (order as any).pidgeRiderPhone,
          }
        : {
            pidgeTrackingUrl: normalizedUrl ?? (order as any).pidgeTrackingUrl,
          }),
    };
    delete sanitizedOrder.pickupOtp;
    delete sanitizedOrder.pickupOtpGeneratedAt;
    delete sanitizedOrder.pickupOtpVerified;
    delete sanitizedOrder.pickupOtpVerifiedAt;
    delete sanitizedOrder.pickupOtpVerifiedBy;
    delete sanitizedOrder.pickupOtpAttempts;
    delete sanitizedOrder.deliveryLock;
    delete sanitizedOrder.shadowfax;
    if (!order.pidgeOrderId && order.shadowfax?.orderId && order.shadowfax.status !== "CANCELLED") {
      sanitizedOrder.shadowfax = {
        status: order.shadowfax.status,
        trackingUrl: order.shadowfax.trackingUrl,
      };
    }
    // Ensure customer dropoff coordinates are available for the tracking map
    if (
      sanitizedOrder.deliveryAddress &&
      (typeof sanitizedOrder.deliveryAddress.latitude !== "number" ||
        typeof sanitizedOrder.deliveryAddress.longitude !== "number")
    ) {
      const addrQuery =
        sanitizedOrder.deliveryAddress.fullAddress ||
        [
          sanitizedOrder.deliveryAddress.street,
          sanitizedOrder.deliveryAddress.city,
          sanitizedOrder.deliveryAddress.zipCode,
        ]
          .filter(Boolean)
          .join(", ");
      const geo = await geocodePuneAddress(addrQuery);
      if (geo) {
        sanitizedOrder.deliveryAddress = {
          ...sanitizedOrder.deliveryAddress,
          latitude: geo.lat,
          longitude: geo.lng,
        };
      }
    }

    const isOrderInactive =
      sanitizedOrder.orderStatus === "cancelled" || sanitizedOrder.orderStatus === "delivered";
    const hasAssignedRider = Boolean(sanitizedOrder.pidgeRiderName || order.driverId);
    const cachedPidgeCoords =
      !isOrderInactive &&
      hasAssignedRider &&
      (order as any).pidgeDriverLat &&
      (order as any).pidgeDriverLng
        ? { lat: Number((order as any).pidgeDriverLat), lng: Number((order as any).pidgeDriverLng) }
        : null;

    return JSON.parse(
      JSON.stringify({
        order: sanitizedOrder,
        driverProfile,
        pidgeDriverLocation: isOrderInactive ? null : pidgeLive?.driverCoords || cachedPidgeCoords,
      })
    );
  } catch (err: any) {
    console.error("getOrderTrackingData error:", err);
    return null;
  }
}
