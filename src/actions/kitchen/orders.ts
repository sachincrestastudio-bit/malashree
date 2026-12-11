"use server";

import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";
import { MenuItem } from "@/models/MenuItem";
import { requireKitchenAccess } from "./auth";
import { PickupOtpService } from "@/services/delivery/PickupOtpService";
import { revalidatePath } from "next/cache";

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
    await connectToDatabase();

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

    if (newStatus === "out_for_delivery" && !order.pickupOtpVerified) {
      return {
        error: "Driver Pickup OTP verification is required before handing over the order.",
      };
    }

    order.orderStatus = newStatus;
    if (newStatus === "preparing") {
      order.actualReadyTime = new Date(Date.now() + 15 * 60000);
    } else if (newStatus === "ready") {
      order.actualReadyTime = new Date();
      if (!order.pickupOtp) {
        order.pickupOtp = PickupOtpService.generateCode();
        order.pickupOtpGeneratedAt = new Date();
        order.pickupOtpVerified = false;
        order.pickupOtpVerifiedAt = null;
        order.pickupOtpVerifiedBy = null;
        order.pickupOtpAttempts = 0;
      }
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
        newStatus === "ready"
          ? "Kitchen marked order ready and generated Driver Pickup OTP"
          : `Kitchen status updated to ${newStatus}`,
    });

    await order.save();

    revalidateOrderPaths(orderId, order.orderNumber);

    return { success: true };
  } catch (err: any) {
    console.error("updateKitchenOrderStatus Error:", err);
    return { error: err.message || "Failed to update order status." };
  }
}

export async function verifyDriverPickupOtp(
  orderId: string,
  otp: string,
  driverName?: string,
  driverPhone?: string,
) {
  try {
    const user = await requireKitchenAccess();
    const res = await PickupOtpService.verifyAndHandover({
      orderId,
      otp,
      verifiedBy: user.id,
      role: user.role,
      kitchenScopeId: user.assignedKitchen || undefined,
      driverName,
      driverPhone,
    });

    if (!res.success) {
      return res;
    }

    revalidateOrderPaths(res.orderId || orderId, res.orderNumber);
    return res;
  } catch (err: any) {
    console.error("verifyDriverPickupOtp Error:", err);
    return { success: false, error: err.message || "Failed to verify Driver Pickup OTP." };
  }
}

export async function regenerateOrderPickupOtp(orderId: string) {
  try {
    const user = await requireKitchenAccess();
    await connectToDatabase();

    const order = await Order.findById(orderId);
    if (!order) {
      return { success: false, error: "Order not found." };
    }

    if (
      user.role === "kitchen_manager" &&
      user.assignedKitchen &&
      order.kitchen?.toString() !== user.assignedKitchen.toString()
    ) {
      return { success: false, error: "Unauthorized: This order belongs to a different kitchen." };
    }

    const res = await PickupOtpService.regeneratePickupOtp(orderId, user.id, user.role);
    revalidateOrderPaths(res.orderId, res.orderNumber);
    return { success: true, message: "A fresh 4-digit Pickup OTP has been sent to the driver & Admin Dispatch." };
  } catch (err: any) {
    console.error("regenerateOrderPickupOtp Error:", err);
    return { success: false, error: err.message || "Failed to regenerate Pickup OTP." };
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
