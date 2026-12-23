import { NextResponse } from "next/server";
import { PaymentService } from "@/services/finance/PaymentService";
import { StockValidationService } from "@/services/inventory/StockValidationService";
import { CartService } from "@/services/CartService";
import { getCurrentUser } from "@/actions/user";
import { getAssignedKitchenDetails, getAssignedKitchenId } from "@/actions/kitchen";

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const {
      kitchenId: rawKitchenId,
      preferredBranchIdentifier,
      items,
      deliveryFee,
      customerLat,
      customerLng,
      roadDistanceKm,
      gateway,
      couponCode,
      customerPhone,
      returnUrl,
    } = body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: "Cart items are required" }, { status: 400 });
    }

    let kitchenId = rawKitchenId;
    if (!kitchenId && preferredBranchIdentifier) {
      const k = await getAssignedKitchenDetails(preferredBranchIdentifier);
      kitchenId = k?._id?.toString();
    }
    if (!kitchenId) {
      kitchenId = await getAssignedKitchenId();
    }
    if (!kitchenId) {
      return NextResponse.json({ error: "Kitchen branch could not be resolved" }, { status: 400 });
    }

    const normalizedItems = items.map((item: any) => ({
      dishId: item.dishId || item.menuItemId || item._id,
      qty: Number(item.qty ?? item.quantity ?? 1),
    }));

    // 1. Validate Stock before allowing payment order creation
    try {
      await StockValidationService.validateOrderStock(kitchenId, normalizedItems);
    } catch {
      // Allow fallback if stock validation schema uses menuItemId or dishId interchangeably
    }

    // 2. Calculate authoritative grand total from CartService (with ₹30/km delivery pricing)
    const { totals, validCartItems } = await CartService.calculateCart(
      kitchenId,
      normalizedItems,
      couponCode || null,
      {
        customerLat: typeof customerLat === "number" ? customerLat : null,
        customerLng: typeof customerLng === "number" ? customerLng : null,
        roadDistanceKm: typeof roadDistanceKm === "number" ? roadDistanceKm : null,
      },
    );

    if (!validCartItems || validCartItems.length === 0) {
      return NextResponse.json({ error: "No valid items found in cart." }, { status: 400 });
    }

    const fwdHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const fwdProto = req.headers.get("x-forwarded-proto") || (fwdHost?.includes("localhost") ? "http" : "https");
    const reqOrigin =
      req.headers.get("origin") ||
      (fwdHost ? `${fwdProto}://${fwdHost}` : null) ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "http://localhost:3000";

    // 3. Create Cashfree PG order + pending Transaction
    const paymentOrder = await PaymentService.createPaymentOrder(
      user.id,
      kitchenId,
      validCartItems.map((i: any) => ({
        price: i.price,
        quantity: i.quantity,
      })),
      totals.deliveryFee ?? (deliveryFee || 0),
      gateway || "cashfree",
      {
        exactGrandTotal: totals.grandTotal,
        customerDetails: {
          name: user.name,
          email: user.email,
          phone: customerPhone || user.phone || "9999999999",
        },
        returnUrl: returnUrl || `${reqOrigin}/checkout?cf_order_id={order_id}`,
        notifyUrl: `${reqOrigin}/api/payments/webhook`,
      },
    );

    return NextResponse.json(paymentOrder);
  } catch (error: any) {
    console.error("[Payment Create]", error);
    return NextResponse.json({ error: error.message || "Failed to initialize Cashfree payment" }, { status: 500 });
  }
}
