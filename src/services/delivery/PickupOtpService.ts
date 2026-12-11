import crypto from "crypto";
import mongoose from "mongoose";
import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";
import { DeliveryAuditLog } from "@/models/DeliveryAuditLog";
import { TimelineService } from "@/services/TimelineService";
import { EventBusService } from "@/services/realtime/EventBusService";

const MAX_OTP_ATTEMPTS = 5;

export class PickupOtpService {
  /**
   * Generates a cryptographically random 4-digit numeric OTP.
   */
  static generateCode(): string {
    return crypto.randomInt(1000, 10000).toString();
  }

  /**
   * Constant-time 4-digit OTP equality check.
   */
  private static matchesCode(expected: string, provided: string): boolean {
    const a = Buffer.from(expected.trim(), "utf8");
    const b = Buffer.from(provided.trim(), "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  /**
   * Ensures the order has an active 4-digit pickup OTP (generates one if missing).
   */
  static async ensurePickupOtp(orderId: string) {
    await connectToDatabase();
    const order = await this.findOrderByIdOrNumber(orderId);
    if (!order) throw new Error("Order not found");

    if (!order.pickupOtp) {
      order.pickupOtp = this.generateCode();
      order.pickupOtpGeneratedAt = new Date();
      order.pickupOtpVerified = false;
      order.pickupOtpVerifiedAt = null;
      order.pickupOtpVerifiedBy = null;
      order.pickupOtpAttempts = 0;
      await order.save();
    }

    return {
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      pickupOtp: order.pickupOtp,
      pickupOtpGeneratedAt: order.pickupOtpGeneratedAt,
      pickupOtpVerified: Boolean(order.pickupOtpVerified),
    };
  }

  /**
   * Regenerates a fresh 4-digit pickup OTP and resets attempt count.
   */
  static async regeneratePickupOtp(orderId: string, requestedBy: string, role: string) {
    await connectToDatabase();
    const order = await this.findOrderByIdOrNumber(orderId);
    if (!order) throw new Error("Order not found");

    if (order.orderStatus === "delivered" || order.orderStatus === "cancelled") {
      throw new Error(`Cannot regenerate Pickup OTP for a ${order.orderStatus} order.`);
    }

    if (order.pickupOtpVerified && order.orderStatus === "out_for_delivery") {
      throw new Error("Pickup OTP is already verified and order is out for delivery.");
    }

    let nextOtp = this.generateCode();
    while (order.pickupOtp && nextOtp === order.pickupOtp) {
      nextOtp = this.generateCode();
    }

    order.pickupOtp = nextOtp;
    order.pickupOtpGeneratedAt = new Date();
    order.pickupOtpVerified = false;
    order.pickupOtpVerifiedAt = null;
    order.pickupOtpVerifiedBy = null;
    order.pickupOtpAttempts = 0;

    if (!order.timeline) order.timeline = [];
    order.timeline.push(
      TimelineService.createTimelineEntry(
        order.orderStatus,
        requestedBy,
        role,
        "Driver Pickup OTP regenerated",
      ),
    );

    await order.save();

    return {
      success: true,
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      pickupOtp: order.pickupOtp,
      pickupOtpGeneratedAt: order.pickupOtpGeneratedAt,
    };
  }

  /**
   * Verifies the 4-digit OTP presented by the product-collecting driver
   * and transitions the order from `ready` to `out_for_delivery`.
   */
  static async verifyAndHandover(params: {
    orderId: string;
    otp: string;
    verifiedBy: string;
    role: string;
    kitchenScopeId?: string;
    driverName?: string;
    driverPhone?: string;
    ipAddress?: string;
  }) {
    await connectToDatabase();

    const cleanOtp = (params.otp || "").replace(/\s+/g, "");
    if (!/^\d{4}$/.test(cleanOtp)) {
      return {
        success: false,
        error: "Please enter a valid 4-digit numeric Pickup OTP.",
      };
    }

    const order = await this.findOrderByIdOrNumber(params.orderId);
    if (!order) {
      return { success: false, error: "Order not found." };
    }

    // Tenant isolation for kitchen managers
    if (
      params.role === "kitchen_manager" &&
      params.kitchenScopeId &&
      order.kitchen?.toString() !== params.kitchenScopeId.toString()
    ) {
      return {
        success: false,
        error: "Unauthorized: This order belongs to a different kitchen.",
      };
    }

    if (order.orderStatus === "out_for_delivery" && order.pickupOtpVerified) {
      return {
        success: false,
        error: "Order pickup has already been verified and handed to rider.",
      };
    }

    if (order.orderStatus !== "ready") {
      return {
        success: false,
        error: `Order must be marked "Ready" before driver pickup verification (current: ${order.orderStatus}).`,
      };
    }

    if (!order.pickupOtp) {
      order.pickupOtp = this.generateCode();
      order.pickupOtpGeneratedAt = new Date();
      order.pickupOtpAttempts = 0;
      await order.save();
      return {
        success: false,
        error: "A new Pickup OTP was just generated for this order. Please confirm the latest OTP from the driver or Admin Orders.",
      };
    }

    const currentAttempts = order.pickupOtpAttempts || 0;
    if (currentAttempts >= MAX_OTP_ATTEMPTS) {
      return {
        success: false,
        locked: true,
        attemptsRemaining: 0,
        error: `Maximum ${MAX_OTP_ATTEMPTS} invalid attempts reached. Please regenerate a new Pickup OTP.`,
      };
    }

    if (!this.matchesCode(order.pickupOtp, cleanOtp)) {
      order.pickupOtpAttempts = currentAttempts + 1;
      await order.save();
      const remaining = Math.max(0, MAX_OTP_ATTEMPTS - order.pickupOtpAttempts);
      return {
        success: false,
        locked: remaining === 0,
        attemptsRemaining: remaining,
        error:
          remaining > 0
            ? `Incorrect Pickup OTP. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
            : `Incorrect Pickup OTP. Maximum attempts reached — please regenerate a new OTP.`,
      };
    }

    const driverNameTrimmed = params.driverName?.trim() || order.pidgeRiderName || null;
    const driverPhoneTrimmed = params.driverPhone?.trim() || order.pidgeRiderPhone || null;

    const oldStatus = order.orderStatus;
    order.pickupOtpVerified = true;
    order.pickupOtpVerifiedAt = new Date();
    order.pickupOtpVerifiedBy = params.verifiedBy;
    order.orderStatus = "out_for_delivery";
    order.pickedUpTime = new Date();
    if (driverNameTrimmed) order.collectedByDriverName = driverNameTrimmed;
    if (driverPhoneTrimmed) order.collectedByDriverPhone = driverPhoneTrimmed;

    const handoverRemarks = driverNameTrimmed
      ? `Pickup OTP verified · Order handed to driver (${driverNameTrimmed}${driverPhoneTrimmed ? `, ${driverPhoneTrimmed}` : ""})`
      : "Pickup OTP verified · Order handed to collecting driver";

    if (!order.timeline) order.timeline = [];
    order.timeline.push(
      TimelineService.createTimelineEntry(
        "out_for_delivery",
        params.verifiedBy,
        params.role,
        handoverRemarks,
      ),
    );

    try {
      await order.save();
    } catch (error: any) {
      if (error.name === "VersionError") {
        return {
          success: false,
          error: "Order was updated by another process. Please refresh and try again.",
        };
      }
      throw error;
    }

    try {
      await TimelineService.createAuditLog(
        order._id.toString(),
        "PICKUP_OTP_VERIFIED",
        oldStatus,
        "out_for_delivery",
        params.verifiedBy,
        params.role,
        params.ipAddress || "0.0.0.0",
        handoverRemarks,
      );
    } catch (auditErr) {
      console.warn("Order audit log notice:", auditErr);
    }

    if (order.driverId) {
      try {
        await DeliveryAuditLog.create({
          driverId: order.driverId,
          orderId: order._id,
          action: "PICKUP_OTP_VERIFIED",
          previousStatus: oldStatus,
          newStatus: "out_for_delivery",
          reason: handoverRemarks,
        });
      } catch (driverLogErr) {
        console.warn("Delivery audit log notice:", driverLogErr);
      }
    }

    try {
      EventBusService.publish("OutForDelivery", {
        order: JSON.parse(JSON.stringify(order)),
        customerId: order.customer?.toString(),
        kitchenId: order.kitchen?.toString(),
        driverId: order.driverId ? order.driverId.toString() : null,
      });
    } catch (evtErr) {
      console.warn("EventBus publish notice:", evtErr);
    }

    return {
      success: true,
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      collectedByDriverName: order.collectedByDriverName,
      pickupOtpVerifiedAt: order.pickupOtpVerifiedAt,
    };
  }

  private static async findOrderByIdOrNumber(orderId: string) {
    const isObjectId = mongoose.Types.ObjectId.isValid(orderId);
    return Order.findOne({
      $or: [
        { orderNumber: orderId },
        ...(isObjectId ? [{ _id: orderId }] : []),
      ],
    });
  }
}
