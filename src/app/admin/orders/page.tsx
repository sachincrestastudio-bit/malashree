"use server";

import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";
import { User } from "@/models/User";
import AdminOrdersClient from "./AdminOrdersClient";

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage() {
  await connectToDatabase();

  const [rawOrders, rawDrivers] = await Promise.all([
    Order.find()
      .sort({ createdAt: -1 })
      .limit(100)
      .populate("customer", "name")
      .populate("driverId", "name phone")
      .lean(),
    User.find({ role: "driver", deletedAt: null })
      .select("name email phone")
      .sort({ name: 1 })
      .lean(),
  ]);

  const orders = rawOrders.map((o: any) => ({
    id: o._id.toString(),
    orderNumber: o.orderNumber,
    customerName: o.customer?.name || "Customer",
    kitchenName: o.kitchenName || "Kitchen",
    grandTotal: o.grandTotal || 0,
    orderStatus: o.orderStatus,
    createdAt: o.createdAt ? new Date(o.createdAt).toLocaleString("en-IN") : "-",
    pidgeOrderId: o.pidgeOrderId || undefined,
    pidgeTrackingUrl: o.pidgeTrackingUrl
      ? o.pidgeTrackingUrl.includes("?track_code=")
        ? o.pidgeTrackingUrl.replace("?track_code=", "?t=")
        : o.pidgeTrackingUrl
      : o.pidgeTrackCode
        ? `https://tracking.pidge.in/?t=${encodeURIComponent(o.pidgeTrackCode)}`
        : undefined,
    pidgeStatus: o.pidgeStatus || undefined,
    pickupOtp: o.pickupOtp || undefined,
    pickupOtpVerified: Boolean(o.pickupOtpVerified),
    pickupOtpVerifiedAt: o.pickupOtpVerifiedAt
      ? new Date(o.pickupOtpVerifiedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
      : undefined,
    collectedByDriverName: o.collectedByDriverName || undefined,
    driverId: o.driverId?._id ? o.driverId._id.toString() : undefined,
    driverName: o.driverId?.name || undefined,
  }));

  const drivers = rawDrivers.map((d: any) => ({
    id: d._id.toString(),
    name: d.name,
    email: d.email,
    phone: d.phone || "",
  }));

  return <AdminOrdersClient orders={orders} drivers={drivers} />;
}
