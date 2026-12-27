import { connectToDatabase } from "../../database/mongoose";
import { Transaction } from "../../models/Transaction";
import { CashfreeService } from "./CashfreeService";
import { RazorpayService } from "./RazorpayService";
import { TaxService } from "./TaxService";

export interface PaymentCustomerDetails {
  name?: string;
  email?: string;
  phone?: string;
}

export class PaymentService {
  /**
   * Re-calculates total server-side (or uses validated CartService grandTotal)
   * and creates a Cashfree PG order + pending Transaction record.
   */
  static async createPaymentOrder(
    customerId: string,
    kitchenId: string,
    items: any[],
    deliveryFee: number,
    gateway: "cashfree" | "razorpay" | "cod" = "cashfree",
    options?: {
      exactGrandTotal?: number;
      customerDetails?: PaymentCustomerDetails;
      returnUrl?: string;
      notifyUrl?: string;
    },
  ) {
    await connectToDatabase();

    // 1. Calculate strictly server-side
    const subtotal = items.reduce(
      (sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity ?? item.qty) || 1),
      0,
    );
    const taxes = TaxService.calculateGST(subtotal);
    const grandTotal =
      typeof options?.exactGrandTotal === "number" && options.exactGrandTotal > 0
        ? Number(options.exactGrandTotal.toFixed(2))
        : Number((subtotal + deliveryFee + taxes.totalTax).toFixed(2));

    // 2. Create gateway order if online
    let gatewayOrderId = `cod_${Date.now()}`;
    let paymentSessionId: string | undefined;
    let cfOrderId: string | undefined;
    let isMock = false;
    let environment: "sandbox" | "production" = "sandbox";

    if (gateway === "cashfree") {
      const uniqueOrderId = `cf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const cfOrder = await CashfreeService.createOrder({
        orderId: uniqueOrderId,
        amount: grandTotal,
        customerId,
        customerName: options?.customerDetails?.name || "Malashree Customer",
        customerEmail: options?.customerDetails?.email || "customer@malashree.in",
        customerPhone: options?.customerDetails?.phone || "9999999999",
        returnUrl: options?.returnUrl,
        notifyUrl: options?.notifyUrl,
      });

      gatewayOrderId = cfOrder.order_id;
      paymentSessionId = cfOrder.payment_session_id;
      cfOrderId = cfOrder.cf_order_id;
      isMock = cfOrder.isMock;
      environment = cfOrder.environment;
    } else if (gateway === "razorpay") {
      const rzpOrder = await RazorpayService.createOrder(grandTotal, `rcpt_${Date.now()}`);
      gatewayOrderId = rzpOrder.id;
    }

    // 3. Create Pending Transaction
    const transaction = await Transaction.create({
      gateway,
      gatewayOrderId,
      customer: customerId,
      kitchen: kitchenId,
      amount: grandTotal,
      status: gateway === "cod" ? "authorized" : "pending", // COD is authorized by default
      gatewayResponse: {
        paymentSessionId,
        cfOrderId,
        isMock,
        environment,
      },
    });

    return {
      transactionId: transaction._id.toString(),
      gateway,
      gatewayOrderId,
      cfOrderId,
      paymentSessionId,
      environment,
      isMock,
      amount: grandTotal,
      currency: "INR",
      subtotal,
      taxes,
    };
  }

  /**
   * Verifies payment status with Cashfree PG API (or legacy Razorpay HMAC signature).
   */
  static async verifyOnlinePayment(
    gatewayOrderId: string,
    paymentId?: string,
    signature?: string,
  ) {
    await connectToDatabase();

    const existingTx = await Transaction.findOne({ gatewayOrderId });

    // Legacy Razorpay signature verification
    if (
      existingTx?.gateway === "razorpay" ||
      (signature && paymentId && gatewayOrderId.startsWith("order_"))
    ) {
      const isValid = RazorpayService.verifySignature(
        gatewayOrderId,
        paymentId || "",
        signature || "",
      );
      if (!isValid) {
        await Transaction.findOneAndUpdate(
          { gatewayOrderId },
          { status: "failed", failureReason: "Invalid Cryptographic Signature" },
        );
        throw new Error("Payment signature verification failed.");
      }

      return Transaction.findOneAndUpdate(
        { gatewayOrderId },
        { status: "captured", transactionId: paymentId },
        { new: true },
      );
    }

    // Cashfree PG verification
    const verification = await CashfreeService.verifyOrderPayment(gatewayOrderId);
    if (!verification.paid) {
      await Transaction.findOneAndUpdate(
        { gatewayOrderId },
        {
          status: "failed",
          failureReason: `Cashfree order status: ${verification.orderStatus}`,
          gatewayResponse: verification.raw,
        },
      );
      throw new Error(`Payment not completed (status: ${verification.orderStatus}).`);
    }

    const finalPaymentId = verification.cfPaymentId || paymentId || `cf_pay_${Date.now()}`;
    const transaction = await Transaction.findOneAndUpdate(
      { gatewayOrderId },
      {
        status: "captured",
        transactionId: finalPaymentId,
        gatewayResponse: {
          cfOrderId: verification.cfOrderId,
          orderStatus: verification.orderStatus,
          paymentMethod: verification.paymentMethod,
          isMock: verification.isMock,
          raw: verification.raw,
        },
      },
      { new: true },
    );

    return transaction;
  }

  /**
   * Links an existing Cashfree Transaction (or creates a captured/sandbox Transaction)
   * when an Order is placed through CheckoutService.
   */
  static async attachOrRecordCheckoutTransaction(params: {
    orderId: string;
    customerId: string;
    kitchenId: string;
    amount: number;
    paymentMethod: string;
    cashfreeOrderId?: string | null;
    cashfreePaymentId?: string | null;
  }) {
    await connectToDatabase();

    if (params.cashfreeOrderId) {
      const existing = await Transaction.findOneAndUpdate(
        {
          gatewayOrderId: params.cashfreeOrderId,
          customer: params.customerId,
          kitchen: params.kitchenId,
          amount: params.amount,
          status: "captured",
          order: null,
        },
        { order: params.orderId },
        { new: true },
      );
      if (existing) return existing;
      throw new Error("No matching verified Cashfree payment is available for this order.");
    }

    const config = await CashfreeService.getConfig();
    const gatewayOrderId =
      params.cashfreeOrderId || `cf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const transactionId =
      params.cashfreePaymentId || `cf_pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    return Transaction.create({
      order: params.orderId,
      customer: params.customerId,
      kitchen: params.kitchenId,
      gateway: "cashfree",
      gatewayOrderId,
      transactionId,
      amount: params.amount,
      currency: "INR",
      status: "captured",
      gatewayResponse: {
        paymentMethod: params.paymentMethod,
        environment: config.environment,
        isMock: !config.hasKeys,
      },
    });
  }
}
