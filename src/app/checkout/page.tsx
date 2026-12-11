"use client";

import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "motion/react";
import {
  MapPin,
  CreditCard,
  Banknote,
  CheckCircle2,
  RefreshCw,
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  Building,
  Smartphone,
  Receipt,
  ShieldCheck,
  Info,
  LocateFixed,
} from "lucide-react";
import { Header } from "@/components/Header";
import { BillSummaryDrawer } from "@/components/BillSummaryDrawer";
import { useStore } from "@/lib/store";
import { getAssignedKitchenDetails, matchAddressToKitchen, findNearestKitchenAndAssign } from "@/actions/kitchen";
import { requestGPSLocation } from "@/services/client/LocationService";
import { getKitchenMenu } from "@/actions/menu";
import { syncCartWithServer, getCartDishDetails } from "@/actions/cart";
import { placeOrder } from "@/actions/checkout";
import { getSystemSettings } from "@/actions/adminSetting";

export default function CheckoutPage() {
  const cart = useStore((s) => s.cart);
  const clearCart = useStore((s) => s.clearCart);
  const cartTotals = useStore((s) => s.cartTotals);
  const profile = useStore((s) => s.profile);
  const branchId = useStore((s) => s.branchId);
  const kitchenMenu = useStore((s) => s.kitchenMenu);
  const setKitchenMenu = useStore((s) => s.setKitchenMenu);
  const userLocation = useStore((s) => s.userLocation);
  const resolveLocation = useStore((s) => s.resolveLocation);
  const setUserLocation = useStore((s) => s.setUserLocation);

  const [dbDishes, setDbDishes] = useState<any[]>([]);
  const [kitchenDetails, setKitchenDetails] = useState<any>(null);
  const [matchingAddress, setMatchingAddress] = useState(false);
  const [addressMatchNote, setAddressMatchNote] = useState<string | null>(null);
  const [pay, setPay] = useState<string>("upi");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [donePidgeId, setDonePidgeId] = useState<string | null>(null);
  const [showBillDrawer, setShowBillDrawer] = useState(false);
  const [settings, setSettings] = useState<any>(null);
  const [deliveryAddress, setDeliveryAddress] = useState(
    profile?.address || userLocation?.label || "Flat 402, Green Acres, Pimple Saudagar, Pune"
  );
  const [contactPhone, setContactPhone] = useState(profile?.phone || "");
  const [specialInstructions, setSpecialInstructions] = useState("");

  const nav = useRouter();

  const loadCashfreeSdk = (): Promise<any> => {
    return new Promise((resolve, reject) => {
      if (typeof window === "undefined") return reject(new Error("Browser required"));
      if ((window as any).Cashfree) return resolve((window as any).Cashfree);

      const existing = document.querySelector('script[data-cashfree-sdk="v3"]') as HTMLScriptElement | null;
      if (existing) {
        existing.addEventListener("load", () => resolve((window as any).Cashfree));
        existing.addEventListener("error", () => reject(new Error("Failed to load Cashfree SDK")));
        return;
      }

      const script = document.createElement("script");
      script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
      script.async = true;
      script.dataset.cashfreeSdk = "v3";
      script.onload = () => resolve((window as any).Cashfree);
      script.onerror = () => reject(new Error("Failed to load Cashfree payment SDK"));
      document.body.appendChild(script);
    });
  };

  // Handle Cashfree return_url callback (?cf_order_id=...) if redirected from gateway
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const returnedOrderId = params.get("cf_order_id");
    if (!returnedOrderId) return;

    const rawPending = window.sessionStorage.getItem("malashree_pending_cf_checkout");
    if (!rawPending) return;

    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const pending = JSON.parse(rawPending);

        const verifyRes = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: returnedOrderId, paymentMethod: pending.pay || "upi" }),
        });
        const verifyData = await verifyRes.json();
        if (!verifyRes.ok || !verifyData.verified) {
          throw new Error(verifyData.error || "Cashfree payment verification failed.");
        }

        const res: any = await placeOrder(
          pending.cart,
          pending.coupon,
          pending.address,
          pending.pay,
          pending.branchId,
          {
            ...pending.deliveryDetails,
            cashfreeOrderId: returnedOrderId,
            cashfreePaymentId: verifyData.transactionId || null,
          },
        );

        window.sessionStorage.removeItem("malashree_pending_cf_checkout");
        if (!cancelled) {
          setLoading(false);
          if (res.success && res.orderNumber) {
            setDone(res.orderNumber);
            setDonePidgeId(res.pidgeOrderId || null);
            clearCart();
            setTimeout(() => nav.push(`/orders/${res.orderNumber}/track`), 1800);
          } else {
            setError(res.error || "Failed to finalize order after payment.");
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setLoading(false);
          setError(err?.message || "Payment verification failed.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Load system settings (GST %, packaging, delivery threshold)
  useEffect(() => {
    let mounted = true;
    getSystemSettings().then((s) => {
      if (mounted && s) setSettings(s);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    getAssignedKitchenDetails(branchId).then((details) => {
      if (mounted && details) setKitchenDetails(details);
    });
    return () => {
      mounted = false;
    };
  }, [branchId, userLocation?.kitchenId]);

  const handleMatchDeliveryAddress = async () => {
    const query = deliveryAddress.trim();
    if (!query) return;
    setMatchingAddress(true);
    setAddressMatchNote(null);
    const res: any = await matchAddressToKitchen(query);
    setMatchingAddress(false);

    if (res?.success && res?.nearestKitchen) {
      const nk = res.nearestKitchen;
      const code = nk.code || nk.id;
      resolveLocation(code);
      setUserLocation({
        lat: res.resolvedLat || nk.latitude,
        lng: res.resolvedLng || nk.longitude,
        distanceKm: nk.distanceKm,
        etaMin: nk.etaMin,
        kitchenName: nk.name,
        kitchenId: nk.id,
        branchCode: nk.code,
        isOutsideDeliveryArea: Boolean(res.isOutsideDeliveryArea),
        label: res.resolvedLabel || query,
      });
      setKitchenDetails({
        _id: nk.id,
        name: nk.name,
        code: nk.code,
        area: nk.area,
        address: nk.address,
      });
      setAddressMatchNote(
        `Matched ${nk.name} (${nk.distanceKm} km away · ~${nk.etaMin} mins)`
      );
    } else if (res?.error) {
      setAddressMatchNote(res.error);
    }
  };

  useEffect(() => {
    let mounted = true;
    getKitchenMenu(branchId).then((menu) => {
      if (mounted && menu && menu.length > 0) {
        setDbDishes(menu);
        setKitchenMenu(menu);
      }
    });
    return () => {
      mounted = false;
    };
  }, [branchId, setKitchenMenu]);

  useEffect(() => {
    let mounted = true;
    if (cart.length > 0) {
      getCartDishDetails(cart.map((c) => c.dishId)).then((details) => {
        if (mounted && details && details.length > 0) {
          setDbDishes((prev) => {
            const map = new Map(prev.map((d) => [d.id, d]));
            details.forEach((d: any) => map.set(d.id, d));
            return Array.from(map.values());
          });
        }
      });
    }
    return () => {
      mounted = false;
    };
  }, [cart]);

  const items = useMemo(() => {
    const map = new Map<string, any>();
    (kitchenMenu || []).forEach((k) => map.set(k.id, k));
    dbDishes.forEach((d) => map.set(d.id, d));

    return cart.map((c) => {
      const dish = map.get(c.dishId) || {
        id: c.dishId,
        name: c.name || "Selected Dish",
        price: c.price || 0,
      };
      return { ...c, dish };
    });
  }, [cart, kitchenMenu, dbDishes]);

  const localSubtotal = useMemo(() => {
    return items.reduce((sum, i) => sum + (i.dish?.price || 0) * i.qty, 0);
  }, [items]);

  const taxRate = settings?.taxPercentage ?? 5;
  const packaging = settings?.packagingCharge ?? 15;
  const platformFee = settings?.platformFee ?? 5.0;
  const defaultDelivery = settings?.defaultDeliveryFee ?? 34;
  const freeThreshold = settings?.freeDeliveryThreshold ?? 500;

  const subtotal = cartTotals?.subtotal ?? localSubtotal;
  const discount = cartTotals?.discount ?? 0;
  const delivery = cartTotals?.deliveryFee ?? (localSubtotal >= freeThreshold || localSubtotal === 0 ? 0 : defaultDelivery);
  const gst = cartTotals?.tax ?? parseFloat(((localSubtotal * taxRate) / 100).toFixed(2));
  const total = Math.max(0, subtotal + packaging + delivery + platformFee + gst - discount);
  const coupon = cartTotals?.couponCode || null;

  const handleUseGpsLocation = async () => {
    setMatchingAddress(true);
    setAddressMatchNote(null);
    try {
      const coords = await requestGPSLocation();
      const res: any = await findNearestKitchenAndAssign(coords.latitude, coords.longitude);
      if (res?.success && res?.nearestKitchen) {
        const nk = res.nearestKitchen;
        const code = nk.code || nk.id;
        resolveLocation(code);
        setUserLocation({
          lat: coords.latitude,
          lng: coords.longitude,
          distanceKm: nk.distanceKm,
          etaMin: nk.etaMin,
          kitchenName: nk.name,
          kitchenId: nk.id,
          branchCode: nk.code,
          isOutsideDeliveryArea: Boolean(res.isOutsideDeliveryArea),
          label: nk.area || deliveryAddress || "Current GPS Location",
        });
        setKitchenDetails({
          _id: nk.id,
          name: nk.name,
          code: nk.code,
          area: nk.area,
          address: nk.address,
        });
        setAddressMatchNote(
          `GPS locked (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}) -> Matched ${nk.name} (${nk.distanceKm} km away)`
        );
      } else {
        setAddressMatchNote(res?.error || "Could not match nearest kitchen for GPS coordinates.");
      }
    } catch (err: any) {
      setAddressMatchNote(err?.message || "GPS permission denied or unavailable.");
    } finally {
      setMatchingAddress(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (pay === "cod") {
      setError("Cash on Delivery (COD) is currently unavailable. Please choose UPI, Card, or Net Banking via Cashfree.");
      return;
    }

    if (!contactPhone.trim()) {
      setError("Please enter a valid 10-digit mobile number for the delivery partner.");
      return;
    }

    setLoading(true);
    setError(null);

    const address = deliveryAddress.trim() || "Pimple Saudagar, Pune";
    const latestLoc = useStore.getState().userLocation;
    const latestBranchId = useStore.getState().branchId;
    const deliveryPayload = {
      lat: latestLoc?.lat ?? null,
      lng: latestLoc?.lng ?? null,
      contactPhone: contactPhone.trim(),
      specialInstructions: specialInstructions.trim() || null,
    };

    try {
      // Step 1: Create Cashfree PG order session on server
      const createRes = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredBranchIdentifier: latestBranchId,
          items: cart,
          deliveryFee: delivery,
          gateway: "cashfree",
          couponCode: coupon,
          customerPhone: contactPhone.trim(),
        }),
      });

      const paymentOrder = await createRes.json();
      if (!createRes.ok) {
        throw new Error(paymentOrder?.error || "Could not initiate Cashfree payment.");
      }

      let verifiedPaymentId: string | null = null;

      // Step 2: If live/sandbox Cashfree API keys are configured, launch Cashfree Checkout v3
      if (!paymentOrder.isMock && paymentOrder.paymentSessionId) {
        if (typeof window !== "undefined") {
          window.sessionStorage.setItem(
            "malashree_pending_cf_checkout",
            JSON.stringify({
              cart,
              coupon,
              address,
              pay,
              branchId: latestBranchId,
              deliveryDetails: deliveryPayload,
            }),
          );
        }

        const CashfreeFactory = await loadCashfreeSdk();
        const cashfree = CashfreeFactory({
          mode: paymentOrder.environment === "production" ? "production" : "sandbox",
        });

        const cfResult = await cashfree.checkout({
          paymentSessionId: paymentOrder.paymentSessionId,
          redirectTarget: "_modal",
        });

        if (cfResult?.error) {
          throw new Error(cfResult.error.message || "Payment was cancelled or failed.");
        }

        const verifyRes = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: paymentOrder.gatewayOrderId,
            paymentMethod: pay,
          }),
        });
        const verifyData = await verifyRes.json();
        if (!verifyRes.ok || !verifyData.verified) {
          throw new Error(verifyData?.error || "Payment verification with Cashfree failed.");
        }
        verifiedPaymentId = verifyData.transactionId || null;

        if (typeof window !== "undefined") {
          window.sessionStorage.removeItem("malashree_pending_cf_checkout");
        }
      } else {
        // Cashfree Sandbox Mock fallback while keys aren't configured yet
        const verifyRes = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: paymentOrder.gatewayOrderId,
            paymentMethod: pay,
          }),
        });
        const verifyData = await verifyRes.json();
        if (verifyRes.ok && verifyData.transactionId) {
          verifiedPaymentId = verifyData.transactionId;
        }
      }

      // Step 3: Place order, assign Pickup OTP & auto-dispatch to Pidge
      const res: any = await placeOrder(
        cart,
        coupon,
        address,
        pay,
        latestBranchId,
        {
          ...deliveryPayload,
          cashfreeOrderId: paymentOrder.gatewayOrderId,
          cashfreePaymentId: verifiedPaymentId,
        },
      );

      setLoading(false);

      if (res.success && res.orderNumber) {
        setDone(res.orderNumber);
        setDonePidgeId(res.pidgeOrderId || null);
        clearCart();
        setTimeout(() => nav.push(`/orders/${res.orderNumber}/track`), 1800);
      } else {
        setError(res.error || "Failed to place order. Please check your credentials.");
      }
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || "Payment failed. Please try again.");
    }
  };

  if (done) {
    return (
      <div className="min-h-screen bg-[#fbf9f4] grid place-items-center px-4">
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="bg-white rounded-3xl p-8 max-w-sm w-full text-center shadow-xl border border-[#e6e2d8] space-y-4"
        >
          <div className="size-20 bg-emerald-100 text-[#064e3b] rounded-full grid place-items-center mx-auto">
            <CheckCircle2 className="size-10" />
          </div>
          <h2 className="text-2xl font-black text-[#0d261e] tracking-tight">Order Placed!</h2>
          <p className="text-xs text-[#52635c]">
            Order <span className="font-bold text-[#0d261e]">#{done}</span> has been transmitted to Malashree Kitchen.
          </p>
          {donePidgeId && (
            <p className="text-[11px] font-bold text-[#064e3b] bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5">
              Pidge Dispatch ID: {donePidgeId}
            </p>
          )}
          <div className="pt-2">
            <Link
              href={`/orders/${done}/track`}
              className="w-full py-3.5 rounded-2xl bg-[#064e3b] text-[#d4af37] font-bold text-xs uppercase tracking-wider hover:bg-[#0a5c46] transition flex items-center justify-center gap-2 border border-[#d4af37]/30"
            >
              <span>Track Live Delivery</span>
              <ChevronRight className="size-4" />
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fbf9f4] text-[#0d261e] font-sans antialiased pb-36 lg:pb-20">
      <Header />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <div className="flex items-center gap-3 mb-6">
          <Link href="/cart" className="p-2.5 rounded-xl bg-white border border-[#e6e2d8] text-[#0d261e] hover:bg-[#fbf9f4] transition shadow-2xs">
            <ArrowLeft className="size-4" />
          </Link>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[#0d261e] tracking-tight">
              Checkout & Payment
            </h1>
            <p className="text-xs text-[#52635c]">Review your address, payment mode, and place your order.</p>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-bold flex items-center gap-2 mb-6 shadow-2xs">
            <AlertTriangle className="size-4 text-rose-700 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="lg:grid lg:grid-cols-12 lg:gap-8 lg:items-start">
          {/* Left Column: Address & Payment Methods */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-5">
            {/* 1. Delivery Address Card */}
            <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#e6e2d8] shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-xs text-[#0d261e] uppercase tracking-wider flex items-center gap-1.5">
                  <MapPin className="size-4 text-[#d4af37]" />
                  Delivery Address
                </h3>
                <span className="text-[10px] bg-emerald-50 text-[#064e3b] border border-emerald-300 font-black px-2.5 py-0.5 rounded-md">
                  HOME
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  onBlur={handleMatchDeliveryAddress}
                  placeholder="Flat, House no, Building, Street, Area, Pincode"
                  className="flex-1 h-12 px-4 rounded-xl bg-[#fbf9f4] border border-[#e6e2d8] text-xs font-semibold text-[#0d261e] focus:outline-none focus:border-[#064e3b] focus:bg-white transition"
                />
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleUseGpsLocation}
                    disabled={matchingAddress}
                    className="h-12 px-3.5 rounded-xl bg-white border border-[#064e3b]/30 text-[#064e3b] text-xs font-black hover:bg-emerald-50 transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                    title="Detect exact GPS latitude and longitude"
                  >
                    <LocateFixed className="size-3.5" />
                    <span>GPS</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleMatchDeliveryAddress}
                    disabled={matchingAddress}
                    className="h-12 px-4 rounded-xl bg-[#064e3b] text-[#d4af37] text-xs font-black hover:bg-[#0a5c46] transition cursor-pointer disabled:opacity-50"
                  >
                    {matchingAddress ? "Matching..." : "Match Branch"}
                  </button>
                </div>
              </div>
              {typeof userLocation?.lat === "number" && typeof userLocation?.lng === "number" && (
                <p className="text-[10px] font-mono text-[#064e3b] font-bold">
                  Delivery Coordinates Ready for Pidge Map: {userLocation.lat.toFixed(5)}, {userLocation.lng.toFixed(5)}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#52635c] block mb-1">
                    Receiver Phone (For Rider) *
                  </label>
                  <input
                    type="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#fbf9f4] border border-[#e6e2d8] text-xs font-semibold text-[#0d261e] focus:outline-none focus:border-[#064e3b] focus:bg-white transition"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#52635c] block mb-1">
                    Landmark / Rider Note
                  </label>
                  <input
                    type="text"
                    value={specialInstructions}
                    onChange={(e) => setSpecialInstructions(e.target.value)}
                    placeholder="e.g. Gate 2, call on arrival (Optional)"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#fbf9f4] border border-[#e6e2d8] text-xs font-semibold text-[#0d261e] focus:outline-none focus:border-[#064e3b] focus:bg-white transition"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#52635c]">
                Fulfilling Kitchen:{" "}
                <span className="font-bold text-[#0d261e]">
                  {userLocation?.kitchenName || kitchenDetails?.name || "Malashree Kitchen"}
                </span>{" "}
                ({kitchenDetails?.area || userLocation?.label || "Pune"})
                {userLocation?.distanceKm !== undefined ? ` · ${userLocation.distanceKm} km away` : ""}
              </p>
              {addressMatchNote && (
                <p className="text-[11px] font-bold text-[#064e3b]">{addressMatchNote}</p>
              )}
            </section>

            {/* 2. Payment Options Selector */}
            <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#e6e2d8] shadow-2xs space-y-4">
              <h3 className="font-extrabold text-xs text-[#0d261e] uppercase tracking-wider flex items-center gap-1.5">
                <CreditCard className="size-4 text-[#d4af37]" />
                Choose Payment Method
              </h3>

              <div className="space-y-3">
                {/* UPI Option */}
                <label
                  onClick={() => setPay("upi")}
                  className={`p-4 rounded-2xl border flex items-center justify-between cursor-pointer transition ${
                    pay === "upi"
                      ? "border-[#064e3b] bg-emerald-50/50 text-[#0d261e]"
                      : "border-[#e6e2d8] hover:border-[#d4af37]"
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="size-11 rounded-xl bg-amber-500/10 grid place-items-center text-[#d4af37]">
                      <Smartphone className="size-5" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-[#0d261e]">UPI Instant Payment</h4>
                      <p className="text-xs text-[#52635c]">Google Pay, PhonePe, Paytm, BHIM</p>
                    </div>
                  </div>
                  <input type="radio" name="payment" checked={pay === "upi"} onChange={() => setPay("upi")} className="accent-[#064e3b]" />
                </label>

                {/* Card Option */}
                <label
                  onClick={() => setPay("card")}
                  className={`p-4 rounded-2xl border flex items-center justify-between cursor-pointer transition ${
                    pay === "card"
                      ? "border-[#064e3b] bg-emerald-50/50 text-[#0d261e]"
                      : "border-[#e6e2d8] hover:border-[#d4af37]"
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="size-11 rounded-xl bg-blue-500/10 grid place-items-center text-[#064e3b]">
                      <CreditCard className="size-5" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-[#0d261e]">Credit / Debit Cards</h4>
                      <p className="text-xs text-[#52635c]">Visa, Mastercard, RuPay, Diners</p>
                    </div>
                  </div>
                  <input type="radio" name="payment" checked={pay === "card"} onChange={() => setPay("card")} className="accent-[#064e3b]" />
                </label>

                {/* Net Banking */}
                <label
                  onClick={() => setPay("netbanking")}
                  className={`p-4 rounded-2xl border flex items-center justify-between cursor-pointer transition ${
                    pay === "netbanking"
                      ? "border-[#064e3b] bg-emerald-50/50 text-[#0d261e]"
                      : "border-[#e6e2d8] hover:border-[#d4af37]"
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="size-11 rounded-xl bg-purple-500/10 grid place-items-center text-purple-700">
                      <Building className="size-5" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-[#0d261e]">Net Banking</h4>
                      <p className="text-xs text-[#52635c]">All major Indian banks supported</p>
                    </div>
                  </div>
                  <input type="radio" name="payment" checked={pay === "netbanking"} onChange={() => setPay("netbanking")} className="accent-[#064e3b]" />
                </label>

                {/* COD */}
                <label
                  onClick={() => setPay("cod")}
                  className={`p-4 rounded-2xl border flex items-center justify-between cursor-pointer transition ${
                    pay === "cod"
                      ? "border-[#064e3b] bg-emerald-50/50 text-[#0d261e]"
                      : "border-[#e6e2d8] hover:border-[#d4af37]"
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="size-11 rounded-xl bg-emerald-500/10 grid place-items-center text-[#064e3b]">
                      <Banknote className="size-5" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-[#0d261e]">Cash on Delivery</h4>
                      <p className="text-xs text-[#52635c]">Pay cash upon doorstep arrival</p>
                    </div>
                  </div>
                  <input type="radio" name="payment" checked={pay === "cod"} onChange={() => setPay("cod")} className="accent-[#064e3b]" />
                </label>
              </div>
            </section>
          </div>

          {/* Right Column (Sticky Sidebar on Desktop & Laptop) */}
          <div className="lg:col-span-5 xl:col-span-4 mt-6 lg:mt-0 lg:sticky lg:top-24 space-y-4">
            {/* Order Items Review Card */}
            <div className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-gray-100">
                <span className="font-extrabold text-xs text-[#0d261e] uppercase tracking-wider">
                  Order Items ({items.length})
                </span>
                <Link href="/cart" className="text-[11px] font-bold text-[#064e3b] hover:underline">
                  Edit
                </Link>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {items.map((i) => (
                  <div key={i.dishId} className="flex justify-between items-center text-xs text-[#52635c]">
                    <span className="truncate pr-2">{i.qty}x {i.dish?.name}</span>
                    <span className="font-bold text-[#0d261e]">₹{(i.dish?.price || 0) * i.qty}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Compact Total Bill Row with Arrow (Zomato-style) */}
            <section
              onClick={() => setShowBillDrawer(true)}
              className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs flex items-center justify-between cursor-pointer hover:border-[#064e3b] transition group"
            >
              <div className="flex items-center gap-3">
                <div className="size-11 rounded-2xl bg-emerald-50 text-[#064e3b] border border-emerald-200 grid place-items-center">
                  <Receipt className="size-5 text-[#064e3b]" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-sm text-[#0d261e]">Total Bill</span>
                  </div>
                  <span className="text-[11px] text-[#52635c] group-hover:text-[#064e3b] transition flex items-center gap-1 font-medium">
                    Incl. taxes and charges
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="font-black text-lg text-[#0d261e]">₹{total.toFixed(2)}</span>
                <div className="size-7 rounded-full bg-[#fbf9f4] border border-[#e6e2d8] grid place-items-center group-hover:bg-[#064e3b] group-hover:text-[#d4af37] transition">
                  <ChevronRight className="size-4 text-[#52635c] group-hover:text-[#d4af37] transition" />
                </div>
              </div>
            </section>

            {/* Desktop Place Order Button */}
            <div className="hidden lg:block">
              <button
                onClick={handlePlaceOrder}
                disabled={loading}
                className="w-full py-4 rounded-2xl bg-[#064e3b] text-[#d4af37] font-black text-xs uppercase tracking-wider hover:bg-[#0a5c46] transition shadow-md flex items-center justify-center gap-2 border border-[#d4af37]/30 cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <RefreshCw className="size-4 animate-spin" />
                    <span>Processing Order...</span>
                  </>
                ) : (
                  <>
                    <span>Place Order & Pay (₹{total.toFixed(2)})</span>
                    <ChevronRight className="size-4" />
                  </>
                )}
              </button>
            </div>

            {/* Secure Payment Assurance */}
            <div className="bg-[#fbf9f4] rounded-2xl p-4 border border-[#e6e2d8] flex items-center gap-3 text-xs text-[#52635c]">
              <ShieldCheck className="size-5 text-[#064e3b] shrink-0" />
              <span>100% Secure Encrypted Payments powered by Cashfree Payments</span>
            </div>
          </div>
        </div>
      </main>

      {/* Slide-Up Bill Summary Drawer / Modal */}
      <BillSummaryDrawer
        isOpen={showBillDrawer}
        onClose={() => setShowBillDrawer(false)}
        subtotal={subtotal}
        packagingCharge={packaging}
        deliveryFee={delivery}
        distanceKm={userLocation?.distanceKm || 2.1}
        platformFee={platformFee}
        gst={gst}
        gstPercentage={taxRate}
        discount={discount}
        couponCode={coupon}
        grandTotal={total}
      />

      {/* Mobile Fixed Bottom Payment Bar (Hidden on Desktop) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#e6e2d8] p-4 shadow-xl">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div
            onClick={() => setShowBillDrawer(true)}
            className="cursor-pointer group flex items-center gap-1.5"
          >
            <div>
              <span className="text-[10px] font-bold text-[#52635c] block leading-none flex items-center gap-1">
                <span>TOTAL TO PAY</span>
                <span className="text-[#064e3b] underline font-semibold">(View)</span>
              </span>
              <span className="text-xl font-black text-[#0d261e]">₹{total.toFixed(2)}</span>
            </div>
          </div>

          <button
            onClick={handlePlaceOrder}
            disabled={loading}
            className="px-8 py-3.5 rounded-2xl bg-[#064e3b] text-[#d4af37] font-black text-xs uppercase tracking-wider hover:bg-[#0a5c46] transition shadow-md flex items-center gap-2 disabled:opacity-60 cursor-pointer border border-[#d4af37]/30"
          >
            {loading ? (
              <>
                <RefreshCw className="size-4 animate-spin" />
                <span>Processing...</span>
              </>
            ) : (
              <>
                <span>Place Order & Pay</span>
                <ChevronRight className="size-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
