import { NextResponse } from "next/server";
import { PaymentService } from "@/services/finance/PaymentService";
import { InvoiceService } from "@/services/finance/InvoiceService";
import { InventoryService } from "@/services/inventory/InventoryService";
import { ShadowfaxService } from "@/services/delivery/ShadowfaxService";
import { Order } from "@/models/Order";
import { Invoice } from "@/models/Invoice";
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

    if (!transaction || transaction.customer.toString() !== user.id) {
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

    if (transaction.order) {
      const existingOrder = await Order.findById(transaction.order).lean();
      if (existingOrder) {
        const invoice = await Invoice.findOne({ order: existingOrder._id }).select("_id").lean();
        return NextResponse.json({
          success: true,
          orderId: existingOrder._id,
          orderNumber: existingOrder.orderNumber,
          invoiceId: invoice?._id,
        });
      }
    }

    // 2. Otherwise create the Order document in DB now that payment is captured
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
    const resolvedMethod =
      paymentMethod ||
      (typeof transaction.gatewayResponse?.paymentMethod === "string"
        ? transaction.gatewayResponse.paymentMethod
        : "upi");
    if (resolvedMethod === "complimentary") {
      return NextResponse.json({ error: "Use admin checkout to place a complimentary order." }, { status: 400 });
    }

    const order = await Order.create({
      orderNumber,
      customer: user.id,
      kitchen: transaction.kitchen,
      kitchenName: orderData.kitchenName,
      deliveryAddress: orderData.deliveryAddress,
      deliveryDistance: orderData.deliveryDistance,
      specialInstructions: orderData.specialInstructions,
      items: orderData.items,
      subtotal: orderData.subtotal,
      deliveryFee: orderData.deliveryFee,
      tax: orderData.tax,
      discount: orderData.discount,
      grandTotal: transaction.amount,
      couponCode: orderData.couponCode,
      estimatedDeliveryTime: orderData.estimatedDeliveryTime,
      paymentMethod: resolvedMethod,
      paymentStatus: "completed",
      orderStatus: "placed",
      timeline: [{ status: "placed", time: new Date() }],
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

    await ShadowfaxService.dispatchAutomatically(order._id.toString());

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
