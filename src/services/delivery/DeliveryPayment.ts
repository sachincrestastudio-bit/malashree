import { Transaction } from "@/models/Transaction";

type DeliveryPayment = {
  _id: unknown;
  customer: unknown;
  kitchen: unknown;
  grandTotal: number;
  paymentMethod: string;
  paymentStatus: string;
  paymentWaivedBy?: unknown;
};

export class DeliveryPaymentError extends Error {}

export async function verifyDeliveryPayment(order: DeliveryPayment, verifyOnlinePayment: boolean) {
  const complimentary = order.paymentMethod === "complimentary" &&
    order.paymentStatus === "waived" &&
    Boolean(order.paymentWaivedBy) &&
    String(order.paymentWaivedBy) === String(order.customer);

  if (order.paymentStatus !== "completed" && !complimentary) {
    throw new DeliveryPaymentError("The order payment is incomplete.");
  }

  if (verifyOnlinePayment && !complimentary) {
    const verified = await Transaction.exists({
      order: order._id,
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
    if (!verified) throw new DeliveryPaymentError("A verified online payment is required for automatic dispatch.");
  }

  return complimentary;
}
