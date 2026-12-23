export const DEFAULT_DELIVERY_RATE_PER_KM = 30;

export function calculateDistanceDeliveryFee(
  distanceKm?: number | null,
  ratePerKm: number = DEFAULT_DELIVERY_RATE_PER_KM,
  fallbackFlatFee: number = DEFAULT_DELIVERY_RATE_PER_KM,
): number {
  const safeRate = Number.isFinite(ratePerKm) && ratePerKm >= 0 ? ratePerKm : DEFAULT_DELIVERY_RATE_PER_KM;
  if (typeof distanceKm === "number" && Number.isFinite(distanceKm) && distanceKm >= 0) {
    if (distanceKm === 0) return 0;
    return Math.max(1, Math.round(distanceKm * safeRate));
  }
  return Math.max(0, Math.round(fallbackFlatFee));
}

export class PricingService {
  /**
   * Calculates all cart totals based on item prices, discount, GST rate, and ₹30/km delivery pricing.
   */
  static calculateTotals(
    items: { price: number; quantity: number }[],
    discountPercentage: number = 0,
    taxPercentage: number = 5,
    packagingCharge: number = 15,
    platformFee: number = 5,
    defaultDeliveryFee: number = DEFAULT_DELIVERY_RATE_PER_KM,
    _freeDeliveryThreshold: number = 0,
    distanceKm?: number | null,
    deliveryFeePerKm: number = DEFAULT_DELIVERY_RATE_PER_KM,
  ) {
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);

    const discount = Math.round(subtotal * discountPercentage);
    const subtotalAfterDiscount = Math.max(0, subtotal - discount);

    // GST calculated dynamically from admin settings
    const tax = subtotal > 0 ? parseFloat(((subtotalAfterDiscount * taxPercentage) / 100).toFixed(2)) : 0;

    // Distance-based delivery fee (₹30 per km by default)
    const deliveryFee =
      subtotal > 0
        ? calculateDistanceDeliveryFee(distanceKm, deliveryFeePerKm, defaultDeliveryFee)
        : 0;
    const packaging = subtotal > 0 ? packagingCharge : 0;
    const platform = subtotal > 0 ? platformFee : 0;

    const grandTotal = subtotal > 0
      ? parseFloat((subtotalAfterDiscount + packaging + platform + deliveryFee + tax).toFixed(2))
      : 0;

    return {
      subtotal,
      discount,
      tax,
      taxPercentage,
      packagingCharge: packaging,
      platformFee: platform,
      deliveryFee,
      deliveryRatePerKm: deliveryFeePerKm,
      distanceKm: typeof distanceKm === "number" && Number.isFinite(distanceKm) ? distanceKm : null,
      grandTotal,
    };
  }
}
