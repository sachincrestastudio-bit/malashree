"use server";

import { connectToDatabase } from "../database/mongoose";
import { User } from "../models/User";
import { Order } from "../models/Order";
import { getAuthCookie, verifyToken } from "../utils/jwt";

export const getCurrentUser = async () => {
  try {
    const token = await getAuthCookie();
    if (!token) return null;

    const payload = await verifyToken(token);
    if (!payload) return null;

    await connectToDatabase();
    const user = (await User.findById(payload.id).lean()) as any;
    if (!user) {
      console.log("getCurrentUser: No user found in DB for ID:", payload.id);
      return null;
    }

    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone || "",
      address: user.address || "",
      googleAddress: user.googleAddress || "",
      exactAddress: user.exactAddress || "",
      role: user.role,
      assignedKitchen: user.assignedKitchen ? user.assignedKitchen.toString() : null,
      joinedDate: user.createdAt ? new Date(user.createdAt).toLocaleDateString("en-IN") : "-",
      lastLogin: user.lastLogin,
      loyaltyPoints: user.loyaltyPoints || 0,
    };
  } catch (err: any) {
    if (err?.digest === "DYNAMIC_SERVER_USAGE" || err?.message?.includes("DYNAMIC_SERVER_USAGE")) {
      return null;
    }
    console.error("getCurrentUser Error:", err);
    return null;
  }
};

export const getUserOrders = async () => {
  try {
    const user = await getCurrentUser();
    if (!user) return [];

    await connectToDatabase();

    const rawOrders = await Order.find({ customer: user.id, deletedAt: null })
      .populate("driverId", "name phone")
      .sort({ createdAt: -1 })
      .lean();

    return rawOrders.map((o: any) => {
      const normalizedUrl =
        o.pidgeTrackingUrl && o.pidgeTrackingUrl.includes("?track_code=")
          ? o.pidgeTrackingUrl.replace("?track_code=", "?t=")
          : o.pidgeTrackingUrl || null;

      return {
        id: o.orderNumber || o._id.toString(),
        orderNumber: o.orderNumber || o._id.toString(),
        mongoId: o._id.toString(),
        date: o.createdAt ? new Date(o.createdAt).toISOString() : new Date().toISOString(),
        createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : new Date().toISOString(),
        dateFormatted: o.createdAt ? new Date(o.createdAt).toLocaleString("en-IN") : "-",
        status: o.orderStatus || "placed",
        orderStatus: o.orderStatus || "placed",
        paymentStatus: o.paymentStatus || "pending",
        pidgeOrderId: o.pidgeOrderId || null,
        pidgeStatus: o.pidgeStatus || null,
        pidgeCarrierName: o.pidgeCarrierName || null,
        pidgeTrackingUrl: normalizedUrl,
        riderName: o.collectedByDriverName || o.pidgeRiderName || o.driverId?.name || null,
        riderPhone: o.collectedByDriverPhone || o.pidgeRiderPhone || o.driverId?.phone || null,
        items: (o.items || []).map((i: any) => ({
          dishName: i.dishName || "Dishes",
          name: i.dishName || "Dishes",
          qty: i.quantity || 1,
          quantity: i.quantity || 1,
          price: i.price || 0,
        })),
        total: o.grandTotal || 0,
        totalAmount: o.grandTotal || 0,
        kitchenName: o.kitchenName || "Malashree Kitchen",
      };
    });
  } catch (err: any) {
    if (err?.digest === "DYNAMIC_SERVER_USAGE" || err?.message?.includes("DYNAMIC_SERVER_USAGE")) {
      return [];
    }
    console.error("getUserOrders Error:", err);
    return [];
  }
};

/**
 * Saves the customer's dual-module address (Google suggestion + exact user-typed address)
 * directly to their User profile without passing exactAddress through Google APIs.
 */
export const saveUserAddressAction = async (input: {
  googleAddress?: string;
  exactAddress: string;
}) => {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Please log in to save an address." };
    }

    const exact = (input.exactAddress || "").trim();
    const google = (input.googleAddress || "").trim();
    if (!exact) {
      return { success: false, error: "Please enter your exact address." };
    }

    const combined = [exact, google].filter(Boolean).join(", ");
    await connectToDatabase();
    await User.findByIdAndUpdate(user.id, {
      address: combined,
      exactAddress: exact,
      googleAddress: google,
    });

    return {
      success: true,
      address: combined,
      exactAddress: exact,
      googleAddress: google,
    };
  } catch (err: any) {
    console.error("saveUserAddressAction error:", err);
    return { success: false, error: err?.message || "Failed to save address." };
  }
};
