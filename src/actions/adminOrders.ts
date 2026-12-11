"use server";

import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";
import { User } from "@/models/User";
import { DriverProfile } from "@/models/DriverProfile";
import { getCurrentUser } from "./user";
import { PickupOtpService } from "@/services/delivery/PickupOtpService";
import { hashPassword } from "@/utils/password";
import { revalidatePath } from "next/cache";

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") {
    throw new Error("Unauthorized: Super Admin privileges required.");
  }
  return user;
}

function revalidateAllOrderViews(orderId: string, orderNumber?: string) {
  try {
    revalidatePath("/admin/orders");
    revalidatePath("/kitchen/dashboard");
    revalidatePath("/kitchen/orders");
    revalidatePath(`/kitchen/order/${orderId}`);
    revalidatePath("/delivery/orders");
    revalidatePath(`/delivery/order/${orderId}`);
    if (orderNumber) revalidatePath(`/orders/${orderNumber}/track`);
  } catch {}
}

export async function generateOrRegenerateOrderOtpAction(orderId: string) {
  try {
    const admin = await requireAdmin();
    await connectToDatabase();

    const order = await Order.findById(orderId);
    if (!order) return { error: "Order not found." };

    if (!order.pickupOtp) {
      const res = await PickupOtpService.ensurePickupOtp(orderId);
      revalidateAllOrderViews(res.orderId, res.orderNumber);
      return { success: true, pickupOtp: res.pickupOtp };
    }

    const res = await PickupOtpService.regeneratePickupOtp(orderId, admin.id, "admin");
    revalidateAllOrderViews(res.orderId, res.orderNumber);
    return { success: true, pickupOtp: res.pickupOtp };
  } catch (err: any) {
    console.error("generateOrRegenerateOrderOtpAction Error:", err);
    return { error: err.message || "Failed to generate Pickup OTP." };
  }
}

export async function assignDriverToOrderAction(orderId: string, driverUserId: string) {
  try {
    const admin = await requireAdmin();
    await connectToDatabase();

    if (!driverUserId) {
      return { error: "Please select a driver." };
    }

    const [order, driver] = await Promise.all([
      Order.findById(orderId),
      User.findOne({ _id: driverUserId, role: "driver", deletedAt: null }).lean() as Promise<any>,
    ]);

    if (!order) return { error: "Order not found." };
    if (!driver) return { error: "Selected driver account not found." };

    order.driverId = driver._id;

    // Ensure pickup OTP exists once a driver is assigned
    if (!order.pickupOtp && order.orderStatus !== "delivered" && order.orderStatus !== "cancelled") {
      order.pickupOtp = PickupOtpService.generateCode();
      order.pickupOtpGeneratedAt = new Date();
      order.pickupOtpVerified = false;
      order.pickupOtpAttempts = 0;
    }

    if (!order.timeline) order.timeline = [];
    order.timeline.push({
      status: order.orderStatus,
      time: new Date(),
      updatedBy: admin.id,
      role: "admin",
      remarks: `Assigned driver: ${driver.name}${driver.phone ? ` (${driver.phone})` : ""}`,
    });

    await order.save();
    revalidateAllOrderViews(order._id.toString(), order.orderNumber);

    return {
      success: true,
      driverName: driver.name,
      pickupOtp: order.pickupOtp,
    };
  } catch (err: any) {
    console.error("assignDriverToOrderAction Error:", err);
    return { error: err.message || "Failed to assign driver." };
  }
}

export async function createDriverAccountAction(formData: {
  name: string;
  email: string;
  phone: string;
  password: string;
  vehicleType?: string;
  vehicleNumber?: string;
}) {
  try {
    await requireAdmin();
    await connectToDatabase();

    if (!formData.name?.trim() || !formData.email?.trim() || !formData.password || formData.password.length < 6) {
      return { error: "Name, email, and a password (min 6 chars) are required." };
    }

    const cleanEmail = formData.email.trim().toLowerCase();
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return { error: "A user with this email already exists." };
    }

    const passwordHash = await hashPassword(formData.password);
    const driverUser = await User.create({
      name: formData.name.trim(),
      email: cleanEmail,
      phone: formData.phone?.trim() || "",
      passwordHash,
      role: "driver",
    });

    await DriverProfile.create({
      user: driverUser._id,
      vehicleType: formData.vehicleType || "bike",
      vehicleNumber: formData.vehicleNumber?.trim() || "",
      isOnline: true,
    });

    revalidatePath("/admin/orders");

    return {
      success: true,
      driver: {
        id: driverUser._id.toString(),
        name: driverUser.name,
        email: driverUser.email,
        phone: driverUser.phone || "",
      },
    };
  } catch (err: any) {
    console.error("createDriverAccountAction Error:", err);
    return { error: err.message || "Failed to create driver account." };
  }
}
