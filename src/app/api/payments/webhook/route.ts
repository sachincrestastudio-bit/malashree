import { NextResponse } from "next/server";
import { Transaction } from "@/models/Transaction";
import { connectToDatabase } from "@/database/mongoose";
import { CashfreeService } from "@/services/finance/CashfreeService";

/**
 * Cashfree Payments PG Webhook Handler
 * Verifies `x-webhook-signature` + `x-webhook-timestamp` HMAC-SHA256 headers
 * and handles PAYMENT_SUCCESS_WEBHOOK, PAYMENT_FAILED_WEBHOOK, and REFUND_STATUS_WEBHOOK.
 */
export async function POST(req: Request) {
  try {
    const bodyText = await req.text();
    const signature = req.headers.get("x-webhook-signature");
    const timestamp = req.headers.get("x-webhook-timestamp");

    const isValid = await CashfreeService.verifyWebhookSignature(bodyText, timestamp, signature);
    if (!isValid) {
      return NextResponse.json({ error: "Invalid Cashfree Webhook Signature" }, { status: 400 });
    }

    const payload = JSON.parse(bodyText);
    await connectToDatabase();

    const eventType = payload?.type || payload?.event;
    const data = payload?.data || {};
    const orderObj = data?.order || {};
    const paymentObj = data?.payment || {};
    const refundObj = data?.refund || {};
    const orderId = orderObj?.order_id;

    if (eventType === "PAYMENT_SUCCESS_WEBHOOK" && orderId) {
      await Transaction.findOneAndUpdate(
        { gatewayOrderId: orderId },
        {
          status: "captured",
          transactionId: paymentObj?.cf_payment_id ? String(paymentObj.cf_payment_id) : undefined,
          gatewayResponse: payload,
        },
      );
    } else if (
      (eventType === "PAYMENT_FAILED_WEBHOOK" || eventType === "PAYMENT_USER_DROPPED_WEBHOOK") &&
      orderId
    ) {
      await Transaction.findOneAndUpdate(
        { gatewayOrderId: orderId },
        {
          status: "failed",
          failureReason:
            paymentObj?.payment_message ||
            data?.error_details?.error_description ||
            "Payment failed on Cashfree",
          gatewayResponse: payload,
        },
      );
    } else if (eventType === "REFUND_STATUS_WEBHOOK" && orderId) {
      const status = String(refundObj?.refund_status || "").toUpperCase();
      if (status === "SUCCESS") {
        await Transaction.findOneAndUpdate(
          { gatewayOrderId: orderId },
          {
            $set: {
              refundStatus: "processed",
              gatewayResponse: payload,
            },
          },
        );
      } else if (status === "FAILED" || status === "CANCELLED") {
        await Transaction.findOneAndUpdate(
          { gatewayOrderId: orderId },
          {
            $set: {
              refundStatus: "failed",
              gatewayResponse: payload,
            },
          },
        );
      }
    }

    return NextResponse.json({ status: "ok" });
  } catch (error: any) {
    console.error("[Cashfree Webhook Error]", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
