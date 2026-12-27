import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";
import { User } from "@/models/User";
import { SHADOWFAX_BOOKING_UNKNOWN } from "@/services/delivery/ShadowfaxService";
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
    paymentWaived: o.paymentStatus === "waived",
    orderStatus: o.orderStatus,
    createdAt: o.createdAt ? new Date(o.createdAt).toLocaleString("en-IN") : "-",
    shadowfax: o.shadowfax?.status ? {
      orderId: o.shadowfax.orderId,
      status: o.shadowfax.status,
      trackingUrl: o.shadowfax.trackingUrl,
      error: o.shadowfax.error,
      awaitingVerification: o.shadowfax.status === SHADOWFAX_BOOKING_UNKNOWN,
    } : undefined,
    pidgeOrderId: o.pidgeOrderId || undefined,
    pidgeTrackingUrl: o.pidgeTrackingUrl
      ? o.pidgeTrackingUrl.includes("?track_code=")
        ? o.pidgeTrackingUrl.replace("?track_code=", "?t=")
        : o.pidgeTrackingUrl
      : o.pidgeTrackCode
        ? `https://tracking.pidge.in/?t=${encodeURIComponent(o.pidgeTrackCode)}`
        : undefined,
    pidgeStatus: o.pidgeStatus || undefined,
    pidgeDispatchError: o.pidgeDispatchError || undefined,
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
