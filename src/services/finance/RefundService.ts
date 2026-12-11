import { connectToDatabase } from "../../database/mongoose";
import { Transaction } from "../../models/Transaction";
import { CashfreeService } from "./CashfreeService";
import { RazorpayService } from "./RazorpayService";

export class RefundService {
  /**
   * Processes a refund via Cashfree PG (or legacy Razorpay) and updates the local Transaction record.
   */
  static async processRefund(transactionId: string, amount?: number, reason?: string) {
    await connectToDatabase();

    const transaction = await Transaction.findById(transactionId);
    if (!transaction) throw new Error("Transaction not found");

    if (!["cashfree", "razorpay"].includes(transaction.gateway)) {
      throw new Error("Refunds are only supported for online payment gateways");
    }

    if (transaction.status !== "captured" && transaction.status !== "partially_refunded") {
      throw new Error("Cannot refund a transaction that was not captured");
    }

    const refundAmount = amount || transaction.amount - (transaction.refundAmount || 0);
    if (refundAmount <= 0) {
      throw new Error("Invalid refund amount.");
    }

    try {
      let refund: any;
      let refundId = `rfnd_${Date.now()}`;

      if (transaction.gateway === "cashfree") {
        const orderIdForRefund = transaction.gatewayOrderId || transaction.transactionId;
        refund = await CashfreeService.initiateRefund(orderIdForRefund, refundAmount, reason);
        refundId = refund.cf_refund_id || refund.refund_id || refundId;
      } else {
        refund = await RazorpayService.initiateRefund(transaction.transactionId, refundAmount);
        refundId = refund.id || refundId;
      }

      const newTotalRefunded = (transaction.refundAmount || 0) + refundAmount;
      const isPartial = newTotalRefunded < transaction.amount;

      transaction.refundStatus = "processed";
      transaction.refundAmount = newTotalRefunded;
      transaction.status = isPartial ? "partially_refunded" : "refunded";
      transaction.gatewayResponse = { ...(transaction.gatewayResponse || {}), lastRefund: refund };

      transaction.refundDetails.push({
        refundId,
        amount: refundAmount,
        reason: reason || "Customer requested refund",
      });

      await transaction.save();
      return transaction;
    } catch (error: any) {
      transaction.refundStatus = "failed";
      await transaction.save();
      throw new Error(`Refund failed: ${error.message}`);
    }
  }
}
