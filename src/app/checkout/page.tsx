"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "motion/react";
import {
  MapPin,
  CreditCard,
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
import { AddressModulesInput } from "@/components/AddressModulesInput";
import { useStore } from "@/lib/store";
import { getAssignedKitchenDetails, findNearestKitchenAndAssign, resolveAreaLabelFromGps, matchAddressToKitchen } from "@/actions/kitchen";
import { requestGPSLocation } from "@/services/client/LocationService";
import {
  calculateGoogleRoute,
  getGooglePlaceDetails,
  reverseGeocodeWithGoogle,
  type PlaceSuggestion,
} from "@/lib/googleMaps";
import { getKitchenMenu } from "@/actions/menu";
import { syncCartWithServer, getCartDishDetails } from "@/actions/cart";
import { placeOrder } from "@/actions/checkout";
import { getSystemSettings } from "@/actions/adminSetting";
import { calculateDistanceDeliveryFee } from "@/services/PricingService";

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
  const [deliveryMode, setDeliveryMode] = useState<"current" | "address">("current");
  const deliveryModeRef = useRef<"current" | "address">("current");
  deliveryModeRef.current = deliveryMode;
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsReady, setGpsReady] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<{
    lat: number;
    lng: number;
    accuracy?: number;
  } | null>(null);
  const [gpsAreaLabel, setGpsAreaLabel] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsNote, setGpsNote] = useState<string | null>(null);
  const [roadDistanceKm, setRoadDistanceKm] = useState<number | null>(null);
  const [addressCoords, setAddressCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [addressAreaLabel, setAddressAreaLabel] = useState<string | null>(null);
  const [addressResolving, setAddressResolving] = useState(false);
  const [addressGeoError, setAddressGeoError] = useState<string | null>(null);
  const addressTouched = useRef(false);
  const phoneTouched = useRef(false);
  const [pay, setPay] = useState<string>("upi");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [showBillDrawer, setShowBillDrawer] = useState(false);
  const [settings, setSettings] = useState<any>(null);
  const [googleAddress, setGoogleAddress] = useState(profile?.googleAddress || "");
  const [exactAddress, setExactAddress] = useState(profile?.exactAddress || profile?.address || "");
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
  const perKmRate = settings?.deliveryFeePerKm ?? 30;
  const effectiveDistanceKm = roadDistanceKm ?? userLocation?.distanceKm ?? 1.0;

  const subtotal = cartTotals?.subtotal ?? localSubtotal;
  const discount = cartTotals?.discount ?? 0;
  const delivery =
    cartTotals?.deliveryFee ??
    (localSubtotal === 0 ? 0 : calculateDistanceDeliveryFee(effectiveDistanceKm, perKmRate, perKmRate));
  const gst = cartTotals?.tax ?? parseFloat(((localSubtotal * taxRate) / 100).toFixed(2));
  const total = Math.max(0, subtotal + packaging + delivery + platformFee + gst - discount);
  const coupon = cartTotals?.couponCode || null;
  const isAdmin = profile?.role === "admin";
  const complimentary = isAdmin && pay === "complimentary";
  const amountDue = complimentary ? 0 : total;

  const applyBranchAndRoute = useCallback(
    async (lat: number, lng: number, label: string) => {
      const res = await findNearestKitchenAndAssign(lat, lng);
      if (!res?.success || !res?.nearestKitchen) {
        return { success: false as const, error: res?.error || "Could not match nearest kitchen." };
      }

      const nk = res.nearestKitchen;
      const code = nk.code || nk.id;
      let finalDistanceKm = nk.distanceKm;
      let finalEtaMin = nk.etaMin;

      if (typeof nk.latitude === "number" && typeof nk.longitude === "number") {
        const route = await calculateGoogleRoute(
          { lat: nk.latitude, lng: nk.longitude },
          { lat, lng }
        );
        if (route) {
          finalDistanceKm = route.distanceKm;
          finalEtaMin = Math.max(18, route.durationMin + 15);
        }
      }

      setRoadDistanceKm(finalDistanceKm);
      resolveLocation(code);
      setUserLocation({
        lat,
        lng,
        distanceKm: finalDistanceKm,
        etaMin: finalEtaMin,
        kitchenName: nk.name,
        kitchenId: nk.id,
        branchCode: nk.code,
        isOutsideDeliveryArea: Boolean(res.isOutsideDeliveryArea),
        label,
      });
      setKitchenDetails({
        _id: nk.id,
        name: nk.name,
        code: nk.code,
        area: nk.area,
        address: nk.address,
        location:
          typeof nk.latitude === "number" && typeof nk.longitude === "number"
            ? { coordinates: [nk.longitude, nk.latitude] }
            : undefined,
      });

      // Re-sync cart pricing with the route distance
      const currentCart = useStore.getState().cart;
      if (currentCart.length > 0) {
        syncCartWithServer(currentCart, useStore.getState().cartTotals?.couponCode || null, {
          customerLat: lat,
          customerLng: lng,
          roadDistanceKm: finalDistanceKm,
        })
          .then((synced) => {
            if (synced?.totals) useStore.getState().setCartTotals(synced.totals);
          })
          .catch(() => {});
      }

      return {
        success: true as const,
        kitchen: nk,
        finalDistanceKm,
        finalEtaMin,
      };
    },
    [resolveLocation, setUserLocation]
  );

  // Resolve coordinates & branch automatically when user picks or edits an address in "Add Address" mode
  const resolveAddressStringCoordinates = useCallback(
    async (addressText: string, suggestion?: PlaceSuggestion) => {
      const clean = addressText.trim();
      if (!clean) {
        setAddressCoords(null);
        setAddressAreaLabel(null);
        setAddressGeoError(null);
        return null;
      }

      setAddressResolving(true);
      setAddressGeoError(null);
      try {
        let lat: number | null =
          typeof suggestion?.lat === "number" && Number.isFinite(suggestion.lat) ? suggestion.lat : null;
        let lng: number | null =
          typeof suggestion?.lng === "number" && Number.isFinite(suggestion.lng) ? suggestion.lng : null;
        let label = suggestion?.mainText || clean;

        if ((lat === null || lng === null) && suggestion?.placeId) {
          const details = await getGooglePlaceDetails(suggestion.placeId);
          if (details) {
            lat = details.lat;
            lng = details.lng;
            label = details.name || details.formattedAddress || label;
          }
        }

        if (lat === null || lng === null) {
          const matched: any = await matchAddressToKitchen(clean);
          if (matched?.success && typeof matched.resolvedLat === "number" && typeof matched.resolvedLng === "number") {
            lat = matched.resolvedLat;
            lng = matched.resolvedLng;
            label = matched.resolvedLabel || label;
          }
        }

        if (lat === null || lng === null) {
          setAddressCoords(null);
          setAddressGeoError("Please pick a suggestion from the dropdown so we can pinpoint your drop location.");
          return null;
        }

        if (deliveryModeRef.current !== "address") {
          setAddressCoords({ lat, lng });
          setAddressAreaLabel(label);
          return { coords: { lat, lng }, distanceKm: effectiveDistanceKm };
        }

        const applied = await applyBranchAndRoute(lat, lng, label);
        if (!applied.success) {
          setAddressCoords(null);
          setAddressGeoError(applied.error);
          return null;
        }

        const coords = { lat, lng };
        setAddressCoords(coords);
        setAddressAreaLabel(label);
        return { coords, distanceKm: applied.finalDistanceKm };
      } finally {
        setAddressResolving(false);
      }
    },
    [applyBranchAndRoute]
  );

  const handleGoogleAddressModuleChange = (value: string, suggestion?: PlaceSuggestion) => {
    addressTouched.current = true;
    setGoogleAddress(value);
    setError(null);

    if (!value.trim()) {
      setAddressCoords(null);
      setAddressAreaLabel(null);
      setAddressGeoError(null);
      return;
    }

    if (suggestion) {
      void resolveAddressStringCoordinates(value, suggestion);
    } else {
      // User cleared/edited manually — wait for dropdown selection or order submission fallback
      setAddressCoords(null);
      setAddressAreaLabel(null);
      setAddressGeoError(null);
    }
  };

  // Hydrate saved profile address & phone cleanly once AuthSync resolves, without touching GPS coordinates
  useEffect(() => {
    if (!addressTouched.current) {
      if (profile?.googleAddress && !googleAddress.trim()) {
        setGoogleAddress(profile.googleAddress);
      }
      const savedExact = profile?.exactAddress || profile?.address || "";
      if (savedExact && !exactAddress.trim()) {
        setExactAddress(savedExact);
      }
    }
    if (profile?.phone && !phoneTouched.current && !contactPhone.trim()) {
      setContactPhone(profile.phone);
    }
  }, [profile?.address, profile?.exactAddress, profile?.googleAddress, profile?.phone, googleAddress, exactAddress, contactPhone]);

  const handleUseGpsLocation = useCallback(async () => {
    setError(null);
    setGpsLoading(true);
    setGpsReady(false);
    setGpsError(null);
    setGpsNote(null);
    try {
      const coords = await requestGPSLocation();
      setGpsCoords({
        lat: coords.latitude,
        lng: coords.longitude,
        accuracy: coords.accuracy,
      });

      const resolveReverseLabel = () => {
        reverseGeocodeWithGoogle(coords.latitude, coords.longitude)
          .then((googleLabel) => googleLabel || resolveAreaLabelFromGps(coords.latitude, coords.longitude))
          .then((areaLabel) => {
            if (areaLabel) {
              setGpsAreaLabel(areaLabel);
              const cur = useStore.getState().userLocation;
              if (cur && cur.lat === coords.latitude && cur.lng === coords.longitude) {
                setUserLocation({ ...cur, label: areaLabel });
              }
            }
          })
          .catch(() => {});
      };

      if (deliveryModeRef.current !== "current") {
        // User already switched to Add Address while GPS was resolving; cache GPS fix without overriding branch/fee
        setGpsReady(true);
        resolveReverseLabel();
        return;
      }

      const applied = await applyBranchAndRoute(
        coords.latitude,
        coords.longitude,
        "Current GPS Location"
      );

      if (applied.success) {
        const nk = applied.kitchen;
        setGpsReady(true);
        const accLabel = coords.accuracy ? ` (±${coords.accuracy}m)` : "";
        setGpsNote(
          `GPS locked${accLabel}: ${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)} · Matched branch: ${nk.name}`,
        );

        // Background Google Maps reverse geocode (server fallback if unavailable) for display label only
        resolveReverseLabel();
      } else {
        setGpsError(applied.error);
        setGpsNote(applied.error);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "GPS permission denied or unavailable.";
      setGpsError(errMsg);
      setGpsNote(errMsg);
    } finally {
      setGpsLoading(false);
    }
  }, [applyBranchAndRoute, setUserLocation]);

  const handleModeSwitch = (nextMode: "current" | "address") => {
    if (nextMode === deliveryMode) return;
    deliveryModeRef.current = nextMode;
    setDeliveryMode(nextMode);
    setError(null);

    if (nextMode === "current") {
      if (gpsReady && gpsCoords) {
        void applyBranchAndRoute(
          gpsCoords.lat,
          gpsCoords.lng,
          gpsAreaLabel || "Current GPS Location"
        );
      }
    } else {
      if (addressCoords) {
        void applyBranchAndRoute(
          addressCoords.lat,
          addressCoords.lng,
          addressAreaLabel || googleAddress
        );
      } else if (googleAddress.trim()) {
        void resolveAddressStringCoordinates(googleAddress);
      }
    }
  };

  const handlePlaceOrder = async () => {
    if (pay === "complimentary" && !complimentary) {
      setError("Only admins can place complimentary orders.");
      return;
    }

    let activeLat: number | null = null;
    let activeLng: number | null = null;
    let activeDistanceKm = effectiveDistanceKm;
    const exactClean = exactAddress.trim();
    let googleClean = "";
    let combinedAddress = "";

    if (deliveryMode === "current") {
      if (
        !gpsReady ||
        !gpsCoords ||
        !Number.isFinite(gpsCoords.lat) ||
        !Number.isFinite(gpsCoords.lng)
      ) {
        setError(
          "Click Use my current location to pin your delivery location, or choose Add Address.",
        );
        return;
      }

      activeLat = gpsCoords.lat;
      activeLng = gpsCoords.lng;
      const gpsLabel = (gpsAreaLabel || userLocation?.label || "Current GPS Location").trim();
      googleClean = gpsLabel;
      combinedAddress = [exactClean, gpsLabel].filter(Boolean).join(", ");
    } else {
      googleClean = googleAddress.trim();
      if (!googleClean && !exactClean) {
        setError("Please select an address from Google suggestions or enter your flat/building details.");
        return;
      }

      let resolved = addressCoords;
      if (!resolved && googleClean) {
        const res = await resolveAddressStringCoordinates(googleClean);
        if (res) {
          resolved = res.coords;
          activeDistanceKm = res.distanceKm;
        }
      }

      if (!resolved || !Number.isFinite(resolved.lat) || !Number.isFinite(resolved.lng)) {
        setError(
          "Please select a location from the Google Address suggestion dropdown so we can match the nearest kitchen and calculate delivery.",
        );
        return;
      }

      activeLat = resolved.lat;
      activeLng = resolved.lng;
      combinedAddress = [exactClean, googleClean].filter(Boolean).join(", ");
    }

    if (!contactPhone.trim()) {
      setError("Please enter a valid 10-digit mobile number for the delivery partner.");
      return;
    }

    setLoading(true);
    setError(null);

    const address = combinedAddress;
    const latestBranchId = useStore.getState().branchId;
    const deliveryPayload = {
      lat: activeLat,
      lng: activeLng,
      roadDistanceKm: activeDistanceKm,
      exactAddress: exactClean || null,
      googleAddress: googleClean || null,
      contactPhone: contactPhone.trim(),
      specialInstructions: specialInstructions.trim() || null,
    };

    try {
      let cashfreeOrderId: string | null = null;
      let verifiedPaymentId: string | null = null;
      if (!complimentary) {
        // Step 1: Create Cashfree PG order session on server
        const createRes = await fetch("/api/payments/create-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            preferredBranchIdentifier: latestBranchId,
            items: cart,
            deliveryFee: delivery,
            customerLat: activeLat,
            customerLng: activeLng,
            roadDistanceKm: activeDistanceKm,
            gateway: "cashfree",
            couponCode: coupon,
            customerPhone: contactPhone.trim(),
          }),
        });

        const paymentOrder = await createRes.json();
        if (!createRes.ok) {
          throw new Error(paymentOrder?.error || "Could not initiate Cashfree payment.");
        }

        cashfreeOrderId = paymentOrder.gatewayOrderId;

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
      }

      // Step 3: Place the order and request delivery
      const res: any = await placeOrder(
        cart,
        coupon,
        address,
        pay,
        latestBranchId,
        {
          ...deliveryPayload,
          cashfreeOrderId,
          cashfreePaymentId: verifiedPaymentId,
        },
      );

      setLoading(false);

      if (res.success && res.orderNumber) {
        setDone(res.orderNumber);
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
            {/* 1. Delivery Location Toggle (Current Location vs Add Address) */}
            <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#e6e2d8] shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="font-extrabold text-xs text-[#0d261e] uppercase tracking-wider flex items-center gap-1.5">
                  <MapPin className="size-4 text-[#d4af37]" />
                  Delivery Location
                </h3>

                {/* Mode Toggle: Current Location vs Add Address */}
                <div className="inline-grid grid-cols-2 p-1 rounded-2xl bg-[#fbf9f4] border border-[#e6e2d8] w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => handleModeSwitch("current")}
                    className={`px-4 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      deliveryMode === "current"
                        ? "bg-[#064e3b] text-[#d4af37] shadow-xs"
                        : "text-[#52635c] hover:text-[#0d261e]"
                    }`}
                  >
                    <LocateFixed className="size-3.5 shrink-0" />
                    <span>Current Location</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeSwitch("address")}
                    className={`px-4 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      deliveryMode === "address"
                        ? "bg-[#064e3b] text-[#d4af37] shadow-xs"
                        : "text-[#52635c] hover:text-[#0d261e]"
                    }`}
                  >
                    <MapPin className="size-3.5 shrink-0" />
                    <span>Add Address</span>
                  </button>
                </div>
              </div>

              {deliveryMode === "current" ? (
                <div className="space-y-3.5">
                  <button
                    type="button"
                    onClick={handleUseGpsLocation}
                    disabled={gpsLoading}
                    className="px-4 py-2.5 rounded-xl bg-[#064e3b] text-white text-xs font-bold hover:bg-[#0a5c46] transition cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-wait"
                  >
                    <LocateFixed className="size-4 shrink-0" />
                    <span>Use my current location</span>
                  </button>
                  {/* Live GPS Status */}
                  {gpsLoading && (
                    <div role="status" className="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200 flex items-center gap-2.5 text-xs font-bold text-[#0d261e]">
                      <RefreshCw className="size-4 animate-spin text-[#064e3b] shrink-0" />
                      <span>Capturing your current GPS location & matching nearest branch...</span>
                    </div>
                  )}

                  {!gpsLoading && gpsError && (
                    <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs text-rose-800 font-bold">
                      <AlertTriangle className="size-4 text-rose-700 shrink-0" />
                      <span>{gpsError}</span>
                    </div>
                  )}

                  {gpsReady && gpsCoords && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="space-y-0.5">
                        <div className="font-black text-[#064e3b] flex items-center gap-1.5">
                          <CheckCircle2 className="size-3.5 shrink-0" />
                          <span>
                            Current Location Locked{gpsCoords.accuracy ? ` (±${gpsCoords.accuracy}m)` : ""}
                            {gpsAreaLabel ? ` · ${gpsAreaLabel}` : ""}
                          </span>
                        </div>
                        <p className="font-mono text-[10px] text-[#52635c]">
                          GPS Drop Pin: {gpsCoords.lat.toFixed(6)}, {gpsCoords.lng.toFixed(6)}
                        </p>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-[#52635c] block mb-1">
                      Flat / House No. / Building / Landmark (Optional)
                    </label>
                    <input
                      type="text"
                      value={exactAddress}
                      onChange={(e) => {
                        addressTouched.current = true;
                        setExactAddress(e.target.value);
                      }}
                      placeholder="e.g. Flat 402, B-Wing, Near Main Gate (Optional)"
                      className="w-full h-12 sm:h-11 px-3.5 rounded-xl bg-[#fbf9f4] border border-[#e6e2d8] text-base sm:text-xs font-semibold text-[#0d261e] focus:outline-none focus:border-[#064e3b] focus:bg-white transition"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Add Address: Google Place suggestion (sets drop coordinates) + optional Exact Address */}
                  <AddressModulesInput
                    googleAddress={googleAddress}
                    exactAddress={exactAddress}
                    exactRequired={false}
                    onGoogleAddressChange={handleGoogleAddressModuleChange}
                    onExactAddressChange={(val) => {
                      addressTouched.current = true;
                      setExactAddress(val);
                    }}
                  />

                  {addressResolving && (
                    <div className="p-3 rounded-2xl bg-amber-50/80 border border-amber-200 flex items-center gap-2 text-xs font-bold text-[#0d261e]">
                      <RefreshCw className="size-4 animate-spin text-[#064e3b] shrink-0" />
                      <span>Resolving selected address coordinates & delivery fee...</span>
                    </div>
                  )}

                  {!addressResolving && addressGeoError && (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs font-bold text-amber-900">
                      <AlertTriangle className="size-4 text-amber-700 shrink-0" />
                      <span>{addressGeoError}</span>
                    </div>
                  )}

                  {!addressResolving && addressCoords && (
                    <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="space-y-0.5">
                        <div className="font-black text-[#064e3b] flex items-center gap-1.5">
                          <CheckCircle2 className="size-3.5 shrink-0" />
                          <span>
                            Address Pin Matched{addressAreaLabel ? ` · ${addressAreaLabel}` : ""}
                          </span>
                        </div>
                        <p className="font-mono text-[10px] text-[#52635c]">
                          Drop Coordinates: {addressCoords.lat.toFixed(6)}, {addressCoords.lng.toFixed(6)}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#52635c] block mb-1">
                    Receiver Phone (For Rider) *
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={contactPhone}
                    onChange={(e) => {
                      phoneTouched.current = true;
                      setContactPhone(e.target.value);
                    }}
                    placeholder="10-digit mobile number"
                    className="w-full h-12 sm:h-11 px-3.5 rounded-xl bg-[#fbf9f4] border border-[#e6e2d8] text-base sm:text-xs font-semibold text-[#0d261e] focus:outline-none focus:border-[#064e3b] focus:bg-white transition"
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
                    className="w-full h-12 sm:h-11 px-3.5 rounded-xl bg-[#fbf9f4] border border-[#e6e2d8] text-base sm:text-xs font-semibold text-[#0d261e] focus:outline-none focus:border-[#064e3b] focus:bg-white transition"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#52635c]">
                Auto-Matched Fulfilling Kitchen:{" "}
                <span className="font-bold text-[#0d261e]">
                  {userLocation?.kitchenName || kitchenDetails?.name || "Malashree Kitchen"}
                </span>{" "}
                ({kitchenDetails?.area || userLocation?.label || "Pune"})
                {userLocation?.distanceKm !== undefined ? ` · ${userLocation.distanceKm} km away` : ""}
              </p>
              {deliveryMode === "current" && gpsNote && !gpsReady && !gpsError && (
                <p className="text-[11px] font-bold text-[#52635c]">{gpsNote}</p>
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
                {isAdmin && (
                  <label className={`p-4 rounded-2xl border flex items-center justify-between cursor-pointer transition ${
                    complimentary
                      ? "border-[#064e3b] bg-emerald-50/50 text-[#0d261e]"
                      : "border-[#e6e2d8] hover:border-[#d4af37]"
                  }`}>
                    <div className="flex items-center gap-3.5">
                      <div className="size-11 rounded-xl bg-emerald-500/10 grid place-items-center text-[#064e3b]">
                        <ShieldCheck className="size-5" />
                      </div>
                      <div>
                        <h4 className="font-extrabold text-sm text-[#0d261e]">Complimentary order</h4>
                        <p className="text-xs text-[#52635c]">Waive payment and request delivery</p>
                      </div>
                    </div>
                    <input type="radio" name="payment" checked={complimentary} onChange={() => setPay("complimentary")} className="accent-[#064e3b]" />
                  </label>
                )}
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
                    <span className="font-extrabold text-sm text-[#0d261e]">{complimentary ? "Amount due" : "Total Bill"}</span>
                  </div>
                  <span className="text-[11px] text-[#52635c] group-hover:text-[#064e3b] transition flex items-center gap-1 font-medium">
                    {complimentary ? "Payment waived" : "Incl. taxes and charges"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="font-black text-lg text-[#0d261e]">₹{amountDue.toFixed(2)}</span>
                <div className="size-7 rounded-full bg-[#fbf9f4] border border-[#e6e2d8] grid place-items-center group-hover:bg-[#064e3b] group-hover:text-[#d4af37] transition">
                  <ChevronRight className="size-4 text-[#52635c] group-hover:text-[#d4af37] transition" />
                </div>
              </div>
            </section>

            {/* Desktop Place Order Button */}
            <div className="hidden lg:block">
              <button
                onClick={handlePlaceOrder}
                disabled={loading || (deliveryMode === "current" ? !gpsReady : addressResolving)}
                className="w-full py-4 rounded-2xl bg-[#064e3b] text-[#d4af37] font-black text-xs uppercase tracking-wider hover:bg-[#0a5c46] transition shadow-md flex items-center justify-center gap-2 border border-[#d4af37]/30 cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <RefreshCw className="size-4 animate-spin" />
                    <span>Processing Order...</span>
                  </>
                ) : (
                  <>
                    <span>{complimentary ? "Place complimentary order" : `Place Order & Pay (₹${total.toFixed(2)})`}</span>
                    <ChevronRight className="size-4" />
                  </>
                )}
              </button>
            </div>

            {/* Secure Payment Assurance */}
            {!complimentary && (
              <div className="bg-[#fbf9f4] rounded-2xl p-4 border border-[#e6e2d8] flex items-center gap-3 text-xs text-[#52635c]">
                <ShieldCheck className="size-5 text-[#064e3b] shrink-0" />
                <span>100% Secure Encrypted Payments powered by Cashfree Payments</span>
              </div>
            )}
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
        distanceKm={effectiveDistanceKm}
        ratePerKm={perKmRate}
        platformFee={platformFee}
        gst={gst}
        gstPercentage={taxRate}
        discount={discount}
        couponCode={coupon}
        grandTotal={total}
        complimentary={complimentary}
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
              <span className="text-xl font-black text-[#0d261e]">₹{amountDue.toFixed(2)}</span>
            </div>
          </div>

          <button
            onClick={handlePlaceOrder}
            disabled={loading || (deliveryMode === "current" ? !gpsReady : addressResolving)}
            className="px-8 py-3.5 rounded-2xl bg-[#064e3b] text-[#d4af37] font-black text-xs uppercase tracking-wider hover:bg-[#0a5c46] transition shadow-md flex items-center gap-2 disabled:opacity-60 cursor-pointer border border-[#d4af37]/30"
          >
            {loading ? (
              <>
                <RefreshCw className="size-4 animate-spin" />
                <span>Processing...</span>
              </>
            ) : (
              <>
                <span>{complimentary ? "Place complimentary order" : "Place Order & Pay"}</span>
                <ChevronRight className="size-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
