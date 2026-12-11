import { NextResponse } from "next/server";
import { PaymentService } from "@/services/finance/PaymentService";
import { InvoiceService } from "@/services/finance/InvoiceService";
import { InventoryService } from "@/services/inventory/InventoryService";
import { PickupOtpService } from "@/services/delivery/PickupOtpService";
import { PidgeService } from "@/services/delivery/PidgeService";
import { SystemSetting } from "@/models/SystemSetting";
import { Order } from "@/models/Order";
import { getCurrentUser } from "@/actions/user";

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const {
      orderId,
      cfOrderId,
      paymentMethod,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      orderData,
    } = body;

    const gatewayOrderId = orderId || cfOrderId || razorpay_order_id;
    if (!gatewayOrderId) {
      return NextResponse.json({ error: "Missing Cashfree orderId" }, { status: 400 });
    }

    // 1. Verify payment via Cashfree PG API (or legacy Razorpay signature)
    const transaction = await PaymentService.verifyOnlinePayment(
      gatewayOrderId,
      razorpay_payment_id,
      razorpay_signature,
    );

    if (!transaction) {
      return NextResponse.json({ error: "Transaction record not found" }, { status: 404 });
    }

    // If only verification was requested (order placed via CheckoutService), return verified metadata
    if (!orderData) {
      return NextResponse.json({
        success: true,
        verified: true,
        gatewayOrderId: transaction.gatewayOrderId,
        transactionId: transaction.transactionId,
        status: transaction.status,
      });
    }

    // 2. Otherwise create the Order document in DB now that payment is captured
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
    const resolvedMethod =
      paymentMethod ||
      (typeof transaction.gatewayResponse?.paymentMethod === "string"
        ? transaction.gatewayResponse.paymentMethod
        : "upi");

    const order = await Order.create({
      ...orderData,
      orderNumber,
      customer: user.id,
      paymentMethod: resolvedMethod,
      paymentStatus: "completed",
      orderStatus: "placed",
      pickupOtp: PickupOtpService.generateCode(),
      pickupOtpGeneratedAt: new Date(),
      pickupOtpVerified: false,
      pickupOtpAttempts: 0,
    });

    transaction.order = order._id;
    await transaction.save();

    await InventoryService.reserveStock(order);

    const invoice = await InvoiceService.generateInvoice(
      order,
      transaction,
      orderData.taxDetails,
      orderData.deliveryFee || 0,
    );

    try {
      const settings = (await SystemSetting.findOne().lean()) as any;
      if (!settings || settings.pidgeIntegrationActive !== false) {
        await PidgeService.dispatchOrderToPidge(order._id.toString());
      }
    } catch (pidgeErr) {
      console.error("[Payment Verify -> Pidge Dispatch Notice]", pidgeErr);
    }

    return NextResponse.json({
      success: true,
      orderId: order._id,
      orderNumber: order.orderNumber,
      invoiceId: invoice._id,
    });
  } catch (error: any) {
    console.error("[Payment Verify]", error);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
