import { connectToDatabase } from "@/database/mongoose";
import { Kitchen } from "@/models/Kitchen";
import { Order } from "@/models/Order";
import { Transaction } from "@/models/Transaction";
import { User } from "@/models/User";
import { geocodePuneAddress } from "@/lib/geocoding";
import { withDeliveryLock } from "./DeliveryLock";
import {
  ShadowfaxApiError,
  shadowfaxConfig,
  shadowfaxRequest,
  shadowfaxTrackingUrl,
  type ShadowfaxUpdate,
} from "./ShadowfaxApi";

const beforePickup = ["ACCEPTED", "ALLOTTED", "ARRIVED"];
const inTransit = ["DISPATCHED", "ARRIVED_CUSTOMER_DOORSTEP"];
const flow = [...beforePickup, ...inTransit, "DELIVERED"];
const terminal = ["CANCELLED", "CANCELLED_BY_CUSTOMER", "RETURNED_TO_SELLER"];
export const SHADOWFAX_BOOKING_UNKNOWN = "BOOKING_UNCONFIRMED";

type OrderEnvelope = { data?: ShadowfaxUpdate };

function statusOf(update?: ShadowfaxUpdate) {
  const value = update?.order_status || update?.status;
  return typeof value === "string" ? value.toUpperCase() : "";
}

function indianPhone(value?: string) {
  return value?.replace(/\D/g, "").replace(/^(?:91|0)(?=\d{10}$)/, "") || "";
}

function isCoordinate(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max;
}

function eventDate(value?: string) {
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export class ShadowfaxService {
  static async dispatchAutomatically(orderId: string) {
    try {
      await this.dispatch(orderId, true);
    } catch (error) {
      console.warn("Shadowfax automatic dispatch", orderId, error instanceof Error ? error.message : "failed");
    }
  }

  static async dispatch(orderId: string, automatic = false) {
    return withDeliveryLock(orderId, async () => {
      const order = await Order.findById(orderId).lean();
      if (!order) throw new Error("Order not found.");
      if (order.shadowfax?.orderId || order.pidgeOrderId || order.driverId) {
        throw new Error("A delivery is already assigned to this order.");
      }
      if (order.shadowfax?.status === SHADOWFAX_BOOKING_UNKNOWN) {
        throw new Error("Verify the previous Shadowfax booking before retrying.");
      }
      if (!["placed", "accepted", "preparing", "ready"].includes(order.orderStatus)) {
        throw new Error("This order cannot be dispatched.");
      }

      let requestedBooking = false;
      try {
        const { clientCode, production } = shadowfaxConfig();
        const complimentary = order.paymentMethod === "complimentary" &&
          order.paymentStatus === "waived" &&
          Boolean(order.paymentWaivedBy) &&
          String(order.paymentWaivedBy) === String(order.customer);
        if (order.paymentStatus !== "completed" && !complimentary) {
          throw new Error("The order payment is incomplete.");
        }
        const orderValue = complimentary ? (order.paymentWaivedAmount ?? order.grandTotal) : order.grandTotal;
        if (production && automatic && !complimentary) {
          const verified = await Transaction.exists({
            order: orderId,
            customer: order.customer,
            kitchen: order.kitchen,
            status: "captured",
            amount: order.grandTotal,
            "gatewayResponse.isMock": { $ne: true },
            $or: [
              { "gatewayResponse.orderStatus": "PAID" },
              { "gatewayResponse.type": "PAYMENT_SUCCESS_WEBHOOK" },
              { gateway: "razorpay", transactionId: { $type: "string" } },
            ],
          });
          if (!verified) throw new Error("A verified online payment is required for automatic dispatch.");
        }

        const [kitchen, customer] = await Promise.all([
          Kitchen.findById(order.kitchen).select("name address phone location preparationTime").lean(),
          User.findById(order.customer).select("name phone").lean(),
        ]);
        const [pickupLng, pickupLat] = kitchen?.location?.coordinates || [];
        const address = order.deliveryAddress;
        const fullAddress = address?.fullAddress ||
          [address?.street, address?.city, address?.state, address?.zipCode].filter(Boolean).join(", ");
        const pickupPhone = indianPhone(kitchen?.phone);
        const dropPhone = indianPhone(address?.contactPhone || customer?.phone);
        if (!kitchen?.address?.trim() || !isCoordinate(pickupLat, 90) ||
          !isCoordinate(pickupLng, 180) || pickupPhone.length !== 10) {
          throw new Error("The kitchen needs a pickup address, coordinates, and a 10-digit phone number.");
        }
        if (!fullAddress || dropPhone.length !== 10) {
          throw new Error("The delivery needs a customer address and a 10-digit phone number.");
        }
        let dropLat = address?.latitude;
        let dropLng = address?.longitude;
        if (!isCoordinate(dropLat, 90) || !isCoordinate(dropLng, 180)) {
          const result = await geocodePuneAddress(fullAddress);
          dropLat = result?.lat;
          dropLng = result?.lng;
        }
        if (!isCoordinate(dropLat, 90) || !isCoordinate(dropLng, 180)) {
          throw new Error("The customer address needs valid delivery coordinates.");
        }
        const serviceability = await shadowfaxRequest<{ serviceable?: boolean }>(
          "/api/v1/order-serviceability/", "PUT", {
            pickup_latitude: String(pickupLat),
            pickup_longitude: String(pickupLng),
            drop_latitude: String(dropLat),
            drop_longitude: String(dropLng),
            COID: order.orderNumber,
            stage_of_check: "post_order",
            paid: "true",
            order_value: orderValue,
          },
        );
        if (serviceability.serviceable !== true) {
          throw new Error("Shadowfax is unavailable for this delivery.");
        }

        // Keep the booking blocked for reconciliation if Shadowfax receives the request but the response is lost.
        await Order.updateOne({ _id: orderId }, {
          $set: { "shadowfax.status": SHADOWFAX_BOOKING_UNKNOWN },
          $unset: { "shadowfax.error": 1 },
        });
        requestedBooking = true;
        const { data } = await shadowfaxRequest<OrderEnvelope>("/api/v2/orders/", "POST", {
          client_code: clientCode,
          order_details: {
            client_order_id: order.orderNumber,
            order_value: orderValue,
            paid: "true",
            preparation_time: order.orderStatus === "ready" ? 0 : (kitchen.preparationTime || 30),
            ...(order.specialInstructions && {
              delivery_instruction: { drop_instruction_text: order.specialInstructions },
            }),
          },
          pickup_details: {
            name: kitchen.name,
            address: kitchen.address,
            city: "Pune",
            latitude: pickupLat,
            longitude: pickupLng,
            contact_number: pickupPhone,
          },
          drop_details: {
            name: customer?.name || "Customer",
            address: fullAddress,
            city: address?.city || "Pune",
            latitude: dropLat,
            longitude: dropLng,
            contact_number: dropPhone,
          },
          order_items: order.items.map((item: { menuItem: unknown; dishName: string; price: number; quantity: number }) => ({
            id: String(item.menuItem),
            name: item.dishName,
            price: item.price,
            quantity: item.quantity,
          })),
        });
        if (!/^\d+$/.test(String(data?.sfx_order_id || ""))) {
          throw new Error("Shadowfax did not return a delivery ID.");
        }
        const status = statusOf(data);
        await this.applyUpdate(orderId, {
          ...data,
          order_status: [...flow, ...terminal].includes(status) ? status : "ACCEPTED",
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Shadowfax dispatch failed.";
        const rejected = error instanceof ShadowfaxApiError && error.definitiveRejection;
        const unknown = requestedBooking && !rejected;
        await Order.updateOne(
          { _id: orderId, "shadowfax.orderId": null },
          { $set: {
            "shadowfax.status": unknown ? SHADOWFAX_BOOKING_UNKNOWN : "FAILED",
            "shadowfax.error": unknown ? message + " Verify the booking in Shadowfax before switching couriers." : message,
          } },
        );
        throw error;
      }

      await this.notifyReady(orderId);
      return order.orderNumber as string;
    });
  }

  static async applyUpdate(orderId: string, update: ShadowfaxUpdate) {
    const id = String(update.sfx_order_id || "");
    const status = statusOf(update);
    if (!/^\d+$/.test(id) || ![...flow, ...terminal].includes(status)) return;

    const prior = [...flow.slice(0, flow.indexOf(status) + 1)];
    if (status === "CANCELLED") prior.push(...beforePickup, status);
    if (status === "CANCELLED_BY_CUSTOMER") prior.push(...beforePickup, ...inTransit, status);
    if (status === "RETURNED_TO_SELLER") prior.push(...beforePickup, ...inTransit, ...terminal.slice(1));

    const url = shadowfaxTrackingUrl(update.track_url || update.track);
    const result = await Order.updateOne(
      {
        _id: orderId,
        pidgeOrderId: null,
        $or: [
          { "shadowfax.orderId": id, "shadowfax.status": { $in: prior } },
          { "shadowfax.orderId": null, "shadowfax.status": SHADOWFAX_BOOKING_UNKNOWN },
        ],
      },
      {
        $set: { "shadowfax.orderId": id, "shadowfax.status": status, ...(url && { "shadowfax.trackingUrl": url }) },
        $unset: { "shadowfax.error": 1 },
      },
    );
    if (!result.matchedCount || (!inTransit.includes(status) && status !== "DELIVERED")) return;

    const delivered = status === "DELIVERED";
    const newStatus = delivered ? "delivered" : "out_for_delivery";
    const time = eventDate(delivered ? update.delivery_time : update.dispatch_time);
    await Order.updateOne(
      {
        _id: orderId,
        "shadowfax.orderId": id,
        "shadowfax.status": status,
        orderStatus: { $nin: ["cancelled", "delivered", newStatus] },
      },
      {
        $set: { orderStatus: newStatus, ...(delivered ? { actualDeliveryTime: time } : { pickedUpTime: time }) },
        $inc: { __v: 1 },
        $push: { timeline: { status: newStatus, time, role: "system", remarks: "Shadowfax " + status } },
      },
    );
  }

  static async handleCallback(update: ShadowfaxUpdate) {
    const id = String(update.sfx_order_id || "");
    if (!/^\d+$/.test(id) || !statusOf(update)) return;
    await connectToDatabase();
    const order = await Order.findOne({
      $or: [
        { "shadowfax.orderId": id },
        ...(typeof update.client_order_id === "string" ? [{
          orderNumber: update.client_order_id,
          "shadowfax.status": SHADOWFAX_BOOKING_UNKNOWN,
        }] : []),
      ],
    }).select("_id").lean();
    if (order) await this.applyUpdate(String(order._id), update);
  }

  static async sync(orderId: string, externalId?: string) {
    const order = await Order.findById(orderId).lean();
    const knownId = order?.shadowfax?.orderId;
    const id = knownId || externalId;
    if (!order || !id || !/^\d+$/.test(id)) throw new Error("Enter a valid Shadowfax delivery ID.");
    if (!knownId && order.shadowfax?.status !== SHADOWFAX_BOOKING_UNKNOWN) {
      throw new Error("This order has no Shadowfax booking to verify.");
    }
    const { data } = await shadowfaxRequest<OrderEnvelope>("/api/v2/orders/" + id + "/status/");
    if (!data || ![...flow, ...terminal].includes(statusOf(data))) throw new Error("Shadowfax returned no delivery status.");
    if (data.sfx_order_id && String(data.sfx_order_id) !== id) throw new Error("Shadowfax returned a different delivery ID.");
    if (!knownId && (data.client_order_id || data.order_details?.client_order_id) !== order.orderNumber) {
      throw new Error("That Shadowfax delivery could not be matched to this order.");
    }
    await this.applyUpdate(orderId, { ...data, sfx_order_id: id });
    return statusOf(data);
  }

  static async cancel(orderId: string, reason: string, user: "Customer" | "Seller", fallback = false) {
    const order = await Order.findById(orderId).lean();
    if (order?.shadowfax?.status === SHADOWFAX_BOOKING_UNKNOWN) {
      throw new Error("Confirm the pending Shadowfax booking before changing delivery.");
    }
    if (!order?.shadowfax?.orderId || order.shadowfax.status === "CANCELLED") return;
    const status = await this.sync(orderId);
    if (status === "CANCELLED") {
      const confirmed = await Order.exists({ _id: orderId, "shadowfax.status": "CANCELLED" });
      if (confirmed) return;
      throw new Error("Shadowfax returned a cancellation that conflicts with a pickup update.");
    }
    if (!fallback && status === "CANCELLED_BY_CUSTOMER") return;
    if (fallback && (!beforePickup.includes(status) || !beforePickup.includes(order.shadowfax.status))) {
      throw new Error("Pidge fallback is available before Shadowfax picks up the order.");
    }
    if (status === "DELIVERED" || status === "RETURNED_TO_SELLER") {
      throw new Error("This Shadowfax delivery has already ended.");
    }
    await shadowfaxRequest("/api/v2/orders/" + order.shadowfax.orderId + "/cancel/", "PUT", {
      reason: reason.trim().slice(0, 128) || "Order cancelled",
      user,
    });
    const confirmedStatus = await this.sync(orderId);
    const confirmed = await Order.findById(orderId).select("shadowfax.status").lean();
    if (confirmedStatus === "CANCELLED" && confirmed?.shadowfax?.status === "CANCELLED") return;
    if (!fallback && confirmedStatus === "CANCELLED_BY_CUSTOMER") return;
    throw new Error("Shadowfax has yet to confirm cancellation. Sync the delivery and try again.");
  }

  static async notifyReady(orderId: string) {
    const order = await Order.findById(orderId).lean();
    if (order?.orderStatus !== "ready" || !order.shadowfax?.orderId ||
      !beforePickup.includes(order.shadowfax.status) || order.shadowfax.readySentAt) return;
    const filter = { _id: orderId, "shadowfax.orderId": order.shadowfax.orderId,
      "shadowfax.status": { $in: beforePickup } };
    try {
      await shadowfaxRequest("/api/v2/orders/" + encodeURIComponent(order.orderNumber) + "/dispatch-ready/", "PUT", {
        shipment_ready_timestamp: (order.actualReadyTime || new Date()).toISOString(),
      });
      await Order.updateOne(filter, { $set: { "shadowfax.readySentAt": new Date() }, $unset: { "shadowfax.error": 1 } });
    } catch (error) {
      await Order.updateOne(filter, { $set: { "shadowfax.error": "Shadowfax pickup readiness update failed. Sync to retry." } });
    }
  }
}
