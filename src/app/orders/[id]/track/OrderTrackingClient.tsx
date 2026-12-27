"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  Store,
  Package,
  Bike,
  RefreshCw,
  ExternalLink,
  Compass,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import { Header } from "@/components/Header";
import { DeliveryMap } from "@/components/DeliveryMap";
import { getOrderTrackingData } from "@/actions/delivery/orders";
import { cancelCustomerOrderAction } from "@/actions/checkout";

interface OrderTrackingClientProps {
  initialData: any;
  orderId: string;
}

const STATUS_STEPS = [
  { key: "placed", label: "Order Placed", icon: Package },
  { key: "preparing", label: "Preparing in Kitchen", icon: Clock },
  { key: "ready", label: "Ready for Pickup", icon: Store },
  { key: "out_for_delivery", label: "Out for Delivery", icon: Bike },
  { key: "delivered", label: "Delivered", icon: CheckCircle2 },
];

function extractKitchenLatLng(kitchen: any): { lat: number; lng: number } {
  const coords = kitchen?.location?.coordinates;
  if (Array.isArray(coords) && coords.length >= 2) {
    const c0 = Number(coords[0]);
    const c1 = Number(coords[1]);
    if (!Number.isNaN(c0) && !Number.isNaN(c1)) {
      if (c0 < 50 && c1 > 60) return { lat: c0, lng: c1 };
      return { lat: c1, lng: c0 };
    }
  }
  return { lat: 18.5989, lng: 73.7978 };
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export default function OrderTrackingClient({ initialData, orderId }: OrderTrackingClientProps) {
  const [data, setData] = useState(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [roadMetrics, setRoadMetrics] = useState<{ distanceKm: number; durationMin: number } | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelNotice, setCancelNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const order = data?.order || {};
  const driverProfile = data?.driverProfile;
  const pidgeDriverLocation = data?.pidgeDriverLocation;

  // Poll for live status & Pidge tracking updates
  useEffect(() => {
    let mounted = true;
    const interval = setInterval(async () => {
      setRefreshing(true);
      const updated = await getOrderTrackingData(orderId);
      if (mounted && updated) {
        setData(updated);
      }
      if (mounted) setRefreshing(false);
    }, 6000);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [orderId]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    const updated = await getOrderTrackingData(orderId, true);
    if (updated) setData(updated);
    setRefreshing(false);
  };

  const handleCancelOrder = async () => {
    setCancelling(true);
    setCancelNotice(null);
    const res: any = await cancelCustomerOrderAction(order.orderNumber || order._id || orderId);
    setCancelling(false);
    setConfirmCancel(false);

    if (!res?.success) {
      setCancelNotice({
        type: "error",
        text: res?.error || "Could not cancel order.",
      });
      return;
    }

    setCancelNotice({
      type: "success",
      text: res.pidgeOrderId
        ? res.pidgeCancelled
          ? `Order #${res.orderNumber} and Pidge delivery (${res.pidgeOrderId}) cancelled.`
          : `Order #${res.orderNumber} cancelled locally (Pidge note: ${res.pidgeCancelMessage || "check Pidge"}).`
        : `Order #${res.orderNumber} cancelled.`,
    });

    const updated = await getOrderTrackingData(orderId);
    if (updated) setData(updated);
  };

  const currentStepIndex = Math.max(
    0,
    STATUS_STEPS.findIndex((s) => s.key === (order.orderStatus || order.status))
  );

  const pidgeCarrier = order.pidgeCarrierName || null;
  const pidgeRiderName =
    order.collectedByDriverName ||
    order.pidgeRiderName ||
    driverProfile?.name ||
    (pidgeCarrier ? `${pidgeCarrier} Delivery Partner` : "Pidge Logistics Partner");
  const pidgeRiderPhone = order.collectedByDriverPhone || order.pidgeRiderPhone || driverProfile?.phone || null;
  const rawPidgeTrackingUrl: string | null = order.pidgeTrackingUrl || null;
  const pidgeTrackingUrl = rawPidgeTrackingUrl
    ? rawPidgeTrackingUrl.includes("?track_code=")
      ? rawPidgeTrackingUrl.replace("?track_code=", "?t=")
      : rawPidgeTrackingUrl
    : order.pidgeTrackCode
      ? `https://tracking.pidge.in/?t=${encodeURIComponent(order.pidgeTrackCode)}`
      : order.pidgeOrderId
        ? `https://tracking.pidge.in/?id=${encodeURIComponent(order.pidgeOrderId)}`
        : null;

  const { kitchenCoords, customerCoords, driverCoords, distanceKm } = useMemo(() => {
    const k = extractKitchenLatLng(order.kitchen);
    const hasCustomerLat = typeof order.deliveryAddress?.latitude === "number";
    const hasCustomerLng = typeof order.deliveryAddress?.longitude === "number";
    const c = {
      lat: hasCustomerLat ? order.deliveryAddress.latitude : k.lat + 0.008,
      lng: hasCustomerLng ? order.deliveryAddress.longitude : k.lng + 0.008,
    };

    const isActiveForRiderPin =
      order.orderStatus !== "cancelled" && order.orderStatus !== "delivered";
    let d: { lat: number; lng: number } | undefined;
    if (isActiveForRiderPin) {
      if (pidgeDriverLocation?.lat && pidgeDriverLocation?.lng) {
        d = { lat: pidgeDriverLocation.lat, lng: pidgeDriverLocation.lng };
      } else if (driverProfile?.location?.lat && driverProfile?.location?.lng) {
        d = { lat: driverProfile.location.lat, lng: driverProfile.location.lng };
      }
    }

    const dist = haversineKm(k.lat, k.lng, c.lat, c.lng);
    return {
      kitchenCoords: k,
      customerCoords: c,
      driverCoords: d,
      distanceKm: parseFloat(dist.toFixed(2)),
    };
  }, [order, driverProfile, pidgeDriverLocation]);

  const fullAddressDisplay =
    order.deliveryAddress?.fullAddress ||
    [
      order.deliveryAddress?.street,
      order.deliveryAddress?.city,
      order.deliveryAddress?.zipCode,
    ]
      .filter(Boolean)
      .join(", ");

  return (
    <div className="min-h-screen bg-[#fbf9f4] text-[#0d261e] font-sans antialiased pb-32">
      <Header />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-4 space-y-4 animate-page-enter">
        {/* Top Navigation */}
        <div className="flex items-center justify-between">
          <Link
            href="/profile"
            className="flex items-center gap-2 text-xs font-bold text-[#0d261e] bg-white px-3.5 py-2 rounded-xl border border-[#e6e2d8] shadow-2xs hover:bg-gray-50 transition"
          >
            <ArrowLeft className="size-4 text-[#064e3b]" />
            <span>Back to Orders</span>
          </Link>

          <button
            type="button"
            onClick={handleManualRefresh}
            className="flex items-center gap-2 text-xs font-bold text-[#52635c] hover:text-[#0d261e] bg-white px-3 py-1.5 rounded-xl border border-[#e6e2d8] cursor-pointer"
          >
            <RefreshCw className={`size-3.5 text-[#064e3b] ${refreshing ? "animate-spin" : ""}`} />
            <span>Order #{order.orderNumber}</span>
          </button>
        </div>

        {/* Live Arrival ETA Hero Banner */}
        <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#e6e2d8] shadow-2xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-extrabold text-[#064e3b] uppercase tracking-wider block">
                {order.orderStatus === "cancelled"
                  ? "Order Cancelled"
                  : order.orderStatus === "delivered"
                  ? "Order Delivered"
                  : "Estimated Delivery Time"}
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-[#0d261e] tracking-tight mt-0.5">
                {order.orderStatus === "cancelled"
                  ? "Order Cancelled"
                  : order.orderStatus === "delivered"
                  ? "Arrived at Doorstep"
                  : order.orderStatus === "out_for_delivery"
                  ? "Arriving in 15-20 mins"
                  : "Arriving in 25-30 mins"}
              </h2>
              {order.kitchenName && (
                <p className="text-xs text-[#52635c] mt-1 font-medium">
                  Prepared at <span className="font-bold text-[#0d261e]">{order.kitchenName}</span>
                  {" · "}
                  <span className="font-semibold text-[#064e3b]">{distanceKm} km route</span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
              {order.orderStatus === "cancelled" ? (
                <span className="px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-300 font-extrabold text-xs flex items-center gap-1.5">
                  <XCircle className="size-3.5" />
                  Cancelled
                </span>
              ) : (
                <>
                  {(order.shadowfax || order.pidgeOrderId) && (
                    <span className="px-3 py-1 rounded-full bg-emerald-50 text-[#064e3b] border border-emerald-300 font-extrabold text-xs flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-[#064e3b]" />
                      {order.shadowfax
                        ? `Shadowfax · ${order.shadowfax.status.replaceAll("_", " ").toLowerCase()}`
                        : `Pidge · ${order.pidgeStatus || "dispatch active"}`}
                    </span>
                  )}
                  {order.shadowfax?.trackingUrl && (
                    <a href={order.shadowfax.trackingUrl} target="_blank" rel="noopener noreferrer"
                      className="px-3 py-1 rounded-full border border-emerald-300 text-[#064e3b] font-bold text-xs inline-flex items-center gap-1.5">
                      Track with Shadowfax <ExternalLink className="size-3.5" />
                    </a>
                  )}

                  {order.orderStatus !== "delivered" && !confirmCancel && (
                    <button
                      type="button"
                      onClick={() => setConfirmCancel(true)}
                      className="px-3.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold text-xs flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <XCircle className="size-3.5" />
                      <span>Cancel Order</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {confirmCancel && order.orderStatus !== "cancelled" && order.orderStatus !== "delivered" && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold text-rose-900">
                <AlertTriangle className="size-4 text-rose-600 shrink-0" />
                <span>
                  Cancel Order #{order.orderNumber}
                  {order.pidgeOrderId ? ` and Pidge task (${order.pidgeOrderId})` : ""}?
                </span>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => setConfirmCancel(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-xs font-bold text-[#52635c] hover:text-[#0d261e] cursor-pointer"
                >
                  Keep Order
                </button>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancelOrder}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {cancelling ? <RefreshCw className="size-3.5 animate-spin" /> : <XCircle className="size-3.5" />}
                  <span>{cancelling ? "Cancelling..." : "Confirm Cancel"}</span>
                </button>
              </div>
            </div>
          )}

          {cancelNotice && (
            <div
              className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                cancelNotice.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-[#064e3b]"
                  : "bg-rose-50 border-rose-200 text-rose-800"
              }`}
            >
              {cancelNotice.type === "success" ? (
                <CheckCircle2 className="size-4 shrink-0" />
              ) : (
                <AlertTriangle className="size-4 shrink-0" />
              )}
              <span>{cancelNotice.text}</span>
            </div>
          )}

          {/* Visual Order Progress Stepper */}
          <div className="pt-4 border-t border-gray-100">
            <div className="grid grid-cols-5 gap-1 text-center">
              {STATUS_STEPS.map((step, idx) => {
                const isCompleted = idx <= currentStepIndex;
                const isCurrent = idx === currentStepIndex;
                const Icon = step.icon;

                return (
                  <div key={step.key} className="flex flex-col items-center space-y-1.5">
                    <div
                      className={`size-9 rounded-2xl grid place-items-center transition-all duration-300 ${
                        isCurrent
                          ? "bg-[#064e3b] text-[#d4af37] shadow-md ring-4 ring-[#064e3b]/20 scale-105"
                          : isCompleted
                          ? "bg-[#064e3b] text-white"
                          : "bg-gray-100 text-gray-400"
                      }`}
                    >
                      <Icon className="size-4" />
                    </div>
                    <span
                      className={`text-[10px] font-bold leading-tight ${
                        isCurrent ? "text-[#064e3b] font-black" : isCompleted ? "text-[#0d261e]" : "text-gray-400"
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Interactive Live Order Tracking Map */}
        <section className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-xs text-[#0d261e] uppercase tracking-wider flex items-center gap-1.5">
                <Compass className="size-4 text-[#064e3b]" />
                <span>Live Delivery Map</span>
                {order.orderStatus === "cancelled" ? (
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold normal-case tracking-normal">
                    Cancelled
                  </span>
                ) : order.orderStatus === "delivered" ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#064e3b] border border-emerald-200 text-[10px] font-bold normal-case tracking-normal">
                    Delivered
                  </span>
                ) : driverCoords ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#064e3b] border border-emerald-200 text-[10px] font-bold normal-case tracking-normal inline-flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live Rider GPS
                  </span>
                ) : order.pidgeOrderId ? (
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold normal-case tracking-normal">
                    Pidge: {order.pidgeStatus || "PENDING"}
                  </span>
                ) : null}
              </h3>
              <p className="text-[11px] text-[#52635c] mt-0.5">
                Route from <b>{order.kitchenName || "Malashree Kitchen"}</b> to{" "}
                <b>{fullAddressDisplay || "Your Delivery Address"}</b>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {order.pidgeOrderId && (
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={refreshing}
                  className="px-3 py-2 rounded-xl bg-[#fbf9f4] text-[#0d261e] font-bold text-xs hover:bg-emerald-50 transition inline-flex items-center gap-1.5 border border-[#e6e2d8] cursor-pointer disabled:opacity-50"
                  title="Force sync latest Pidge map & rider status"
                >
                  <RefreshCw className={`size-3.5 text-[#064e3b] ${refreshing ? "animate-spin" : ""}`} />
                  <span>Sync Pidge</span>
                </button>
              )}
              {pidgeTrackingUrl && order.orderStatus !== "cancelled" && (
                <a
                  href={pidgeTrackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl bg-[#064e3b] text-[#d4af37] font-bold text-xs hover:bg-[#0a5c46] transition inline-flex items-center gap-1.5 shadow-2xs border border-[#d4af37]/30"
                >
                  <span>Open Pidge</span>
                  <ExternalLink className="size-3.5" />
                </a>
              )}
            </div>
          </div>

          {order.pidgeOrderId && order.orderStatus !== "cancelled" && order.orderStatus !== "delivered" && !driverCoords && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
              <span className="size-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
              <span>
                Pidge Status: <b>{order.pidgeStatus || "PENDING"}</b>
                {pidgeCarrier ? ` (${pidgeCarrier})` : ""} — Live rider GPS pin will move automatically on this map once the driver picks up & transmits location.
              </span>
            </div>
          )}

          <DeliveryMap
            theme="light"
            height="340px"
            kitchenLocation={{
              lat: kitchenCoords.lat,
              lng: kitchenCoords.lng,
              label: order.kitchenName || "Malashree Kitchen",
              sublabel: order.kitchen?.address || "Kitchen Pickup Point",
            }}
            driverLocation={
              driverCoords
                ? {
                    lat: driverCoords.lat,
                    lng: driverCoords.lng,
                    label: pidgeRiderName,
                    sublabel: pidgeRiderPhone
                      ? `Live Pidge Rider · ${pidgeRiderPhone}`
                      : "Live Rider GPS Location",
                  }
                : undefined
            }
            customerLocation={{
              lat: customerCoords.lat,
              lng: customerCoords.lng,
              label: "Your Delivery Location",
              sublabel: fullAddressDisplay || "Customer Destination",
            }}
            onRouteInfo={setRoadMetrics}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#52635c] pt-1">
            <div className="flex flex-wrap items-center gap-3 font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-[#064e3b] border border-[#d4af37]" />
                <span>{order.kitchenName || "Malashree Kitchen"}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-[#d4af37] border border-[#0d261e]" />
                <span>{fullAddressDisplay || "Delivery Address"}</span>
              </span>
              {driverCoords && (
                <span className="inline-flex items-center gap-1.5 text-blue-700 font-bold">
                  <span className="size-2.5 rounded-full bg-blue-600 animate-pulse" />
                  <span>Rider Live GPS</span>
                </span>
              )}
              <a
                href={
                  driverCoords
                    ? `https://www.google.com/maps/dir/?api=1&origin=${driverCoords.lat},${driverCoords.lng}&destination=${customerCoords.lat},${customerCoords.lng}&travelmode=driving`
                    : `https://www.google.com/maps/dir/?api=1&origin=${kitchenCoords.lat},${kitchenCoords.lng}&destination=${customerCoords.lat},${customerCoords.lng}&travelmode=driving`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#064e3b] font-bold underline hover:text-[#0a5c46]"
              >
                <span>Track in Google Maps</span>
                <ExternalLink className="size-3" />
              </a>
            </div>
            <span className="font-bold text-[#064e3b]">
              Google Route: {roadMetrics?.distanceKm ?? distanceKm} km
              {roadMetrics?.durationMin ? ` · ~${roadMetrics.durationMin} min` : ""}
            </span>
          </div>
        </section>

        {/* Pidge Delivery Partner & Contact Details Card */}
        <section className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="size-12 rounded-2xl bg-emerald-50 border border-emerald-200 grid place-items-center shrink-0">
                <Bike className="size-6 text-[#064e3b]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4 className="font-extrabold text-sm text-[#0d261e]">
                    {pidgeRiderName}
                  </h4>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#064e3b] border border-emerald-300 text-[10px] font-bold">
                    {pidgeCarrier
                      ? `${pidgeCarrier} · Pidge`
                      : order.pidgeOrderId
                        ? "Pidge Express"
                        : "Malashree Delivery"}
                  </span>
                  {order.pidgeStatus && (
                    <span className="px-2 py-0.5 rounded-md bg-[#fbf9f4] text-[#0d261e] border border-[#e6e2d8] text-[10px] font-mono font-bold">
                      {order.pidgeStatus}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#52635c] mt-1">
                  {pidgeRiderPhone ? (
                    <span className="font-bold text-[#0d261e] inline-flex items-center gap-1">
                      <Phone className="size-3.5 text-[#064e3b]" />
                      <span>+91 {String(pidgeRiderPhone).replace(/^(\+?91)/, "")}</span>
                    </span>
                  ) : (
                    <span>
                      {order.pidgeOrderId
                        ? `Waiting for ${pidgeCarrier || "Pidge"} to assign individual rider contact number...`
                        : "Rider contact number will appear once driver is assigned"}
                    </span>
                  )}
                  {order.pidgeOrderId && (
                    <span className="text-[11px] font-mono text-[#52635c]">
                      Task ID: {order.pidgeOrderId}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {pidgeRiderPhone && (
              <a
                href={`tel:${pidgeRiderPhone}`}
                className="px-4 py-2.5 rounded-2xl bg-[#064e3b] text-[#d4af37] font-bold text-xs inline-flex items-center gap-2 shadow-xs hover:bg-[#0a5c46] transition shrink-0 border border-[#d4af37]/30"
                title="Call Delivery Rider"
              >
                <Phone className="size-4" />
                <span>Call Rider</span>
              </a>
            )}
          </div>
        </section>

        {/* Order Details Summary */}
        <section className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-xs text-[#0d261e] uppercase tracking-wider">
              Order Summary
            </h3>
            {fullAddressDisplay && (
              <span className="text-[11px] text-[#52635c] flex items-center gap-1 max-w-xs truncate">
                <MapPin className="size-3 text-[#d4af37] shrink-0" />
                {fullAddressDisplay}
              </span>
            )}
          </div>

          <div className="space-y-1.5 text-xs text-[#0d261e] pt-1">
            {order.items?.map((item: any, i: number) => (
              <div key={i} className="flex justify-between items-center py-1 border-b border-gray-50">
                <span>
                  {item.quantity}x {item.dishName || item.name || "Dish Item"}
                </span>
                <span className="font-bold text-[#0d261e]">₹{(item.price || 0) * (item.quantity || 1)}</span>
              </div>
            ))}
          </div>

          <div className="pt-2 flex justify-between items-center text-xs font-bold text-[#0d261e]">
            <span>Total Paid ({order.paymentMethod?.toUpperCase() || "PAID"})</span>
            <span className="text-sm text-[#064e3b] font-black">₹{order.grandTotal || order.totalAmount || 0}</span>
          </div>
        </section>
      </main>
    </div>
  );
}
