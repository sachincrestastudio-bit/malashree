import { requireKitchenAccess } from "@/actions/kitchen/auth";
import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";
import mongoose from "mongoose";
import { KitchenOrderDetailClient } from "./KitchenOrderDetailClient";

export default async function KitchenOrderDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireKitchenAccess();
  const { id } = await params;
  await connectToDatabase();

  const kitchenScope = user.role === "kitchen_manager" && user.kitchenId
    ? {
        $or: [
          { kitchen: mongoose.Types.ObjectId.isValid(user.kitchenId) ? new mongoose.Types.ObjectId(user.kitchenId) : user.kitchenId },
          { kitchenId: user.kitchenId },
        ],
      }
    : {};

  const order = (await Order.findOne({ _id: id, ...kitchenScope })
    .populate("customer", "name phone")
    .populate("driverId", "name phone")
    .lean()) as any;

  if (!order) {
    return (
      <div className="bg-white border border-ink/10 rounded-2xl p-8 text-center text-ink font-mono text-sm">
        Order not found or access denied.
      </div>
    );
  }

  return (
    <KitchenOrderDetailClient
      order={{
        id: order._id.toString(),
        orderNumber: order.orderNumber,
        orderStatus: order.orderStatus,
        customerName: order.customer?.name || "Customer",
        customerPhone: order.customer?.phone || "",
        createdAt: order.createdAt ? new Date(order.createdAt).toLocaleTimeString() : "-",
        specialInstructions: order.specialInstructions || "",
        items: (order.items || []).map((item: any) => ({
          name: item.dishName || item.name || "Dish Item",
          quantity: item.quantity || 1,
          specialInstructions: item.specialInstructions || "",
        })),
        hasPickupOtp: Boolean(order.pickupOtp),
        pickupOtpVerified: Boolean(order.pickupOtpVerified),
        pickupOtpVerifiedAt: order.pickupOtpVerifiedAt
          ? new Date(order.pickupOtpVerifiedAt).toISOString()
          : null,
        pickupOtpAttempts: order.pickupOtpAttempts || 0,
        collectedByDriverName: order.collectedByDriverName || null,
        collectedByDriverPhone: order.collectedByDriverPhone || null,
        assignedDriverName: order.driverId?.name || order.pidgeRiderName || null,
        assignedDriverPhone: order.driverId?.phone || order.pidgeRiderPhone || null,
      }}
    />
  );
}
