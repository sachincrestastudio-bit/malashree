import crypto from "crypto";
import { connectToDatabase } from "@/database/mongoose";
import { SystemSetting } from "@/models/SystemSetting";

export interface CashfreeOrderInput {
  orderId: string;
  amount: number; // in INR
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  returnUrl?: string;
  notifyUrl?: string;
}

interface CashfreeOrderResponse {
  cf_order_id?: string;
  order_id?: string;
  order_amount?: number;
  order_currency?: string;
  order_status?: string;
  payment_session_id?: string;
  message?: string;
}

export class CashfreeService {
  private static readonly API_VERSION = "2023-08-01";

  static async getConfig() {
    let appId = (process.env.CASHFREE_APP_ID || "").trim();
    let secretKey = (process.env.CASHFREE_SECRET_KEY || "").trim();
    let envMode = (process.env.CASHFREE_ENV || "").trim().toLowerCase();
    let webhookSecret = (process.env.CASHFREE_WEBHOOK_SECRET || "").trim();

    if (!appId || !secretKey || !envMode || !webhookSecret) {
      try {
        await connectToDatabase();
        const setting = (await SystemSetting.findOne().lean()) as any;
        if (setting) {
          if (!appId && setting.cashfreeAppId) appId = setting.cashfreeAppId;
          if (!secretKey && setting.cashfreeSecretKey) secretKey = setting.cashfreeSecretKey;
          if (!envMode && setting.cashfreeEnv) {
            envMode = String(setting.cashfreeEnv).toLowerCase();
          }
          if (!webhookSecret && setting.cashfreeWebhookSecret) {
            webhookSecret = setting.cashfreeWebhookSecret;
          }
        }
      } catch (err) {
        console.warn("Cashfree config DB fallback notice:", err);
      }
    }

    if (!envMode) {
      envMode = (process.env.CASHFREE_ENV || "sandbox").toLowerCase();
    }

    const isProduction = envMode === "production" || envMode === "prod";
    const baseUrl = isProduction
      ? "https://api.cashfree.com/pg"
      : "https://sandbox.cashfree.com/pg";

    const hasKeys = Boolean(appId.trim() && secretKey.trim());

    return {
      appId: appId.trim(),
      secretKey: secretKey.trim(),
      webhookSecret: (webhookSecret || secretKey).trim(),
      environment: isProduction ? ("production" as const) : ("sandbox" as const),
      baseUrl,
      hasKeys,
    };
  }

  /**
   * Creates a Cashfree PG Order and returns `payment_session_id` + `cf_order_id`.
   * Falls back cleanly to a local demo session when Cashfree keys are not yet configured.
   */
  static async createOrder(input: CashfreeOrderInput) {
    const config = await this.getConfig();
    const cleanPhone = (input.customerPhone || "").replace(/[^0-9]/g, "").slice(-10) || "9876543210";

    if (!config.hasKeys) {
      return {
        isMock: true,
        environment: config.environment,
        cf_order_id: `cf_mock_${Date.now()}`,
        order_id: input.orderId,
        order_amount: Number(input.amount.toFixed(2)),
        order_currency: "INR",
        order_status: "ACTIVE",
        payment_session_id: `session_mock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      };
    }

    const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
    const payload = {
      order_id: input.orderId,
      order_amount: Number(input.amount.toFixed(2)),
      order_currency: "INR",
      customer_details: {
        customer_id: input.customerId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 45) || "cust_guest",
        customer_name: input.customerName || "Malashree Customer",
        customer_email: input.customerEmail || "customer@malashree.in",
        customer_phone: cleanPhone,
      },
      order_meta: {
        return_url: input.returnUrl || `${appBaseUrl}/checkout?cf_order_id={order_id}`,
        notify_url: input.notifyUrl || `${appBaseUrl}/api/payments/webhook`,
      },
    };

    const res = await fetch(`${config.baseUrl}/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-version": this.API_VERSION,
        "x-client-id": config.appId,
        "x-client-secret": config.secretKey,
      },
      body: JSON.stringify(payload),
    });

    const responseText = await res.text();
    let data: CashfreeOrderResponse | null = null;
    try {
      data = responseText ? (JSON.parse(responseText) as CashfreeOrderResponse) : null;
    } catch {
      if (res.ok) {
        throw new Error("Cashfree returned an invalid response while creating the payment order.");
      }
    }

    if (!res.ok) {
      const gatewayMessage =
        typeof data?.message === "string" ? data.message : responseText.trim().slice(0, 300);
      throw new Error(
        gatewayMessage
          ? `Cashfree create order failed (${res.status}): ${gatewayMessage}`
          : `Cashfree create order failed (${res.status})`,
      );
    }

    if (typeof data?.order_id !== "string" || typeof data.payment_session_id !== "string") {
      throw new Error("Cashfree response did not include the order ID and payment session.");
    }

    return {
      isMock: false,
      environment: config.environment,
      cf_order_id: data.cf_order_id,
      order_id: data.order_id,
      order_amount: data.order_amount,
      order_currency: data.order_currency || "INR",
      order_status: data.order_status,
      payment_session_id: data.payment_session_id,
    };
  }

  /**
   * Verifies a Cashfree order's payment status via Cashfree PG GET /orders/{order_id}
   * and GET /orders/{order_id}/payments.
   */
  static async verifyOrderPayment(orderId: string) {
    const config = await this.getConfig();

    if (!config.hasKeys) {
      return {
        isMock: true,
        paid: true,
        orderId,
        orderStatus: "PAID",
        cfPaymentId: `cf_pay_mock_${Date.now()}`,
        paymentMethod: "upi",
        raw: { order_id: orderId, order_status: "PAID", mock: true },
      };
    }

    const [orderRes, paymentsRes] = await Promise.all([
      fetch(`${config.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
        method: "GET",
        headers: {
          "x-api-version": this.API_VERSION,
          "x-client-id": config.appId,
          "x-client-secret": config.secretKey,
        },
      }),
      fetch(`${config.baseUrl}/orders/${encodeURIComponent(orderId)}/payments`, {
        method: "GET",
        headers: {
          "x-api-version": this.API_VERSION,
          "x-client-id": config.appId,
          "x-client-secret": config.secretKey,
        },
      }),
    ]);

    const orderData = await orderRes.json();
    if (!orderRes.ok) {
      throw new Error(orderData?.message || `Cashfree order verification failed (${orderRes.status})`);
    }

    const paymentsList = paymentsRes.ok ? await paymentsRes.json() : [];
    const successfulPayment = Array.isArray(paymentsList)
      ? paymentsList.find((p: any) => p.payment_status === "SUCCESS") || paymentsList[0]
      : null;

    const isPaid =
      orderData.order_status === "PAID" ||
      successfulPayment?.payment_status === "SUCCESS";

    const methodGroup = String(successfulPayment?.payment_group || "upi").toLowerCase();
    const mappedMethod = methodGroup.includes("card")
      ? "card"
      : "upi";

    return {
      isMock: false,
      paid: isPaid,
      orderId: orderData.order_id,
      cfOrderId: orderData.cf_order_id,
      orderStatus: orderData.order_status,
      cfPaymentId: successfulPayment?.cf_payment_id
        ? String(successfulPayment.cf_payment_id)
        : `cf_ord_${orderData.cf_order_id || orderId}`,
      paymentMethod: mappedMethod,
      raw: { order: orderData, payment: successfulPayment },
    };
  }

  /**
   * Verifies Cashfree Webhook HMAC-SHA256 signature (`x-webhook-signature` + `x-webhook-timestamp`).
   */
  static async verifyWebhookSignature(
    rawBody: string,
    timestamp: string | null,
    signature: string | null,
  ): Promise<boolean> {
    if (!timestamp || !signature) return false;
    const config = await this.getConfig();
    if (!config.webhookSecret) return false;

    const signedPayload = `${timestamp}${rawBody}`;
    const expected = crypto
      .createHmac("sha256", config.webhookSecret)
      .update(signedPayload)
      .digest("base64");

    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(signature, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  /**
   * Initiates a Cashfree PG Refund via POST /orders/{order_id}/refunds.
   */
  static async initiateRefund(orderId: string, amount: number, reason = "Customer requested refund") {
    const config = await this.getConfig();
    const refundId = `rfnd_${Date.now()}`;

    if (!config.hasKeys) {
      return {
        cf_refund_id: `cf_${refundId}`,
        refund_id: refundId,
        refund_amount: amount,
        refund_status: "SUCCESS",
        isMock: true,
      };
    }

    const res = await fetch(`${config.baseUrl}/orders/${encodeURIComponent(orderId)}/refunds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-version": this.API_VERSION,
        "x-client-id": config.appId,
        "x-client-secret": config.secretKey,
      },
      body: JSON.stringify({
        refund_amount: Number(amount.toFixed(2)),
        refund_id: refundId,
        refund_note: reason,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.message || `Cashfree refund failed (${res.status})`);
    }

    return {
      cf_refund_id: data.cf_refund_id || data.refund_id || refundId,
      refund_id: data.refund_id || refundId,
      refund_amount: data.refund_amount ?? amount,
      refund_status: data.refund_status || "PENDING",
      isMock: false,
    };
  }
}
