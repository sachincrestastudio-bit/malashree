"use server";

import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";
import { MenuItem } from "@/models/MenuItem";
import { requireKitchenAccess } from "./auth";
import { revalidatePath } from "next/cache";
import { withDeliveryLock } from "@/services/delivery/DeliveryLock";
import { ShadowfaxService } from "@/services/delivery/ShadowfaxService";

function revalidateOrderPaths(orderId: string, orderNumber?: string) {
  try {
    revalidatePath("/kitchen/orders");
    revalidatePath("/kitchen/dashboard");
    revalidatePath(`/kitchen/order/${orderId}`);
    revalidatePath("/delivery/orders");
    revalidatePath(`/delivery/order/${orderId}`);
    revalidatePath("/admin/orders");
    revalidatePath("/admin");
    if (orderNumber) {
      revalidatePath(`/orders/${orderNumber}/track`);
    }
  } catch {}
}

export async function updateKitchenOrderStatus(orderId: string, newStatus: string) {
  try {
    const user = await requireKitchenAccess();
    return await withDeliveryLock(orderId, async () => {
      const order = await Order.findById(orderId);
      if (!order) {
        return { error: "Order not found." };
      }

      // Role check: kitchen_manager can only update orders for their assigned kitchen
      if (
        user.role === "kitchen_manager" &&
        user.assignedKitchen &&
        order.kitchen?.toString() !== user.assignedKitchen.toString()
      ) {
        return { error: "Unauthorized: This order belongs to a different kitchen." };
      }

      if (newStatus === "out_for_delivery" && order.orderStatus !== "ready") {
        return { error: "Only ready orders can be marked as picked up by a rider." };
      }

      if (newStatus === "cancelled" && order.orderStatus !== "cancelled") {
        await ShadowfaxService.cancel(orderId, "Cancelled by kitchen", "Seller");
      }

      order.orderStatus = newStatus;
      if (newStatus === "preparing") {
        order.actualReadyTime = new Date(Date.now() + 15 * 60000);
      } else if (newStatus === "ready") {
        order.actualReadyTime = new Date();
      } else if (newStatus === "out_for_delivery") {
        order.pickedUpTime = new Date();
      }

      if (!order.timeline) {
        order.timeline = [];
      }

      order.timeline.push({
        status: newStatus,
        time: new Date(),
        updatedBy: user.id,
        role: "kitchen",
        remarks:
          newStatus === "ready" ? "Kitchen marked order ready" :
            newStatus === "out_for_delivery" ? "Kitchen marked rider pickup" :
              `Kitchen status updated to ${newStatus}`,
      });

      await order.save();
      if (newStatus === "ready") await ShadowfaxService.notifyReady(orderId);

      revalidateOrderPaths(orderId, order.orderNumber);

      return { success: true };
    });
  } catch (err: any) {
    console.error("updateKitchenOrderStatus Error:", err);
    return { error: err.message || "Failed to update order status." };
  }
}

export async function toggleDishStock(dishId: string, isAvailable: boolean) {
  try {
    const user = await requireKitchenAccess();
    await connectToDatabase();

    const dish = await MenuItem.findById(dishId);
    if (!dish) {
      return { error: "Dish not found." };
    }

    dish.isAvailable = isAvailable;
    await dish.save();

    try {
      revalidatePath("/kitchen/menu");
      revalidatePath("/menu");
    } catch (e) {}

    return { success: true };
  } catch (err: any) {
    console.error("toggleDishStock Error:", err);
    return { error: err.message || "Failed to toggle stock status." };
  }
}
