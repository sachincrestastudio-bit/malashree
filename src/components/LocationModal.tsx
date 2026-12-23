"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import {
  MapPin,
  LocateFixed,
  X,
  CheckCircle2,
  RefreshCw,
  AlertTriangle,
  Sparkles,
  Search,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { requestGPSLocation } from "@/services/client/LocationService";
import {
  calculateGoogleRoute,
  fetchGooglePlaceSuggestions,
  getGooglePlaceDetails,
  loadGoogleMapsSdk,
  reverseGeocodeWithGoogle,
  type PlaceSuggestion,
} from "@/lib/googleMaps";
import { searchLocalPuneSuggestions } from "@/lib/geocoding";
import {
  findNearestKitchenAndAssign,
  matchAddressToKitchen,
  resolveAreaLabelFromGps,
} from "@/actions/kitchen";
import { syncCartWithServer } from "@/actions/cart";

interface LocationModalProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export function LocationModal({ isOpen: externalIsOpen, onClose: externalOnClose }: LocationModalProps) {
  const router = useRouter();
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen = externalIsOpen !== undefined ? externalIsOpen : internalIsOpen;
  const onClose = externalOnClose || (() => setInternalIsOpen(false));

  const resolveLocation = useStore((s) => s.resolveLocation);
  const userLocation = useStore((s) => s.userLocation);
  const setUserLocation = useStore((s) => s.setUserLocation);
  const profile = useStore((s) => s.profile);
  const updateProfile = useStore((s) => s.updateProfile);

  const [detecting, setDetecting] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Preload Google Maps SDK when modal opens
  useEffect(() => {
    if (isOpen) loadGoogleMapsSdk().catch(() => {});
  }, [isOpen]);

  // Live Location Suggestion Dropdown (0ms local matches + parallel Google Places)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setLoadingSuggestions(false);
      return;
    }

    const instantHits = searchLocalPuneSuggestions(q);
    setSuggestions(instantHits);

    const controller = new AbortController();
    let active = true;
    setLoadingSuggestions(true);
    const timer = setTimeout(async () => {
      try {
        const [apiRes, googleHits] = await Promise.all([
          fetch(`/api/places/suggest?q=${encodeURIComponent(q)}`, {
            signal: controller.signal,
          })
            .then((r) => (r.ok ? r.json() : { suggestions: [] }))
            .catch(() => ({ suggestions: [] })),
          fetchGooglePlaceSuggestions(q).catch(() => [] as PlaceSuggestion[]),
        ]);
        if (!active) return;

        const apiHits: PlaceSuggestion[] = Array.isArray(apiRes?.suggestions)
          ? apiRes.suggestions
          : [];
        const merged: PlaceSuggestion[] = [];
        for (const candidate of [...googleHits, ...apiHits, ...instantHits]) {
          if (merged.length >= 6) break;
          if (
            !merged.some(
              (m) =>
                m.description.toLowerCase() === candidate.description.toLowerCase() ||
                (m.mainText.toLowerCase() === candidate.mainText.toLowerCase() &&
                  m.secondaryText.toLowerCase() === candidate.secondaryText.toLowerCase())
            )
          ) {
            merged.push(candidate);
          }
        }
        setSuggestions(merged);
      } finally {
        if (active) setLoadingSuggestions(false);
      }
    }, 140);

    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const applyResolvedBranch = async (
    res: any,
    lat: number,
    lng: number,
    displayLabel: string
  ) => {
    const nk = res.nearestKitchen;
    const branchCode = nk.code || nk.id;

    // Refine road distance via Google Directions API when kitchen coords exist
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

    resolveLocation(branchCode);
    setUserLocation({
      lat,
      lng,
      distanceKm: finalDistanceKm,
      etaMin: finalEtaMin,
      kitchenName: nk.name,
      kitchenId: nk.id,
      branchCode: nk.code,
      isOutsideDeliveryArea: Boolean(res.isOutsideDeliveryArea),
      label: displayLabel,
    });

    if (profile) {
      updateProfile({ address: displayLabel, branchId: branchCode });
    }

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

    router.refresh();
    return { finalDistanceKm, finalEtaMin };
  };

  // Select from Google Places Suggestion Dropdown
  const handleSelectSuggestion = async (item: PlaceSuggestion) => {
    setDetecting(true);
    setStatusMsg(null);
    setSuggestions([]);
    setSearchQuery(item.description);

    try {
      const details = await getGooglePlaceDetails(item.placeId);
      if (details) {
        const res: any = await findNearestKitchenAndAssign(details.lat, details.lng);
        if (res?.success && res?.nearestKitchen) {
          const nk = res.nearestKitchen;
          const label = item.mainText || details.name || nk.area;
          const { finalDistanceKm, finalEtaMin } = await applyResolvedBranch(
            res,
            details.lat,
            details.lng,
            label
          );
          setStatusMsg({
            type: "success",
            text: `Matched: ${nk.name} (${finalDistanceKm} km · ~${finalEtaMin} mins · ₹30/km delivery)`,
          });
          setTimeout(() => onClose(), 1100);
          return;
        }
      }

      // Text fallback if Place Details failed
      const fallback: any = await matchAddressToKitchen(item.description);
      if (fallback?.success && fallback?.nearestKitchen) {
        const nk = fallback.nearestKitchen;
        const lat = fallback.resolvedLat ?? nk.latitude;
        const lng = fallback.resolvedLng ?? nk.longitude;
        await applyResolvedBranch(fallback, lat, lng, item.mainText);
        setStatusMsg({
          type: "success",
          text: `Matched: ${nk.name} (${nk.distanceKm} km away)`,
        });
        setTimeout(() => onClose(), 1100);
      } else {
        setStatusMsg({
          type: "error",
          text: fallback?.error || "Could not resolve selected location.",
        });
      }
    } catch (err: any) {
      setStatusMsg({
        type: "error",
        text: err?.message || "Failed to set selected place.",
      });
    } finally {
      setDetecting(false);
    }
  };

  // Manual search submit fallback if user presses Enter without clicking suggestion
  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    if (suggestions.length > 0) {
      await handleSelectSuggestion(suggestions[0]);
      return;
    }

    setDetecting(true);
    setStatusMsg(null);
    const res: any = await matchAddressToKitchen(q);
    if (res?.success && res?.nearestKitchen) {
      const nk = res.nearestKitchen;
      await applyResolvedBranch(
        res,
        res.resolvedLat ?? nk.latitude,
        res.resolvedLng ?? nk.longitude,
        res.resolvedLabel || q
      );
      setStatusMsg({
        type: "success",
        text: `Matched: ${nk.name} (${nk.distanceKm} km away)`,
      });
      setTimeout(() => onClose(), 1100);
    } else {
      setStatusMsg({
        type: "error",
        text: res?.error || "No matching location found.",
      });
    }
    setDetecting(false);
  };

  // Auto-detect GPS / Google Geolocation
  const handleGPSDetect = async () => {
    setDetecting(true);
    setStatusMsg(null);

    try {
      const coords = await requestGPSLocation();
      const res: any = await findNearestKitchenAndAssign(coords.latitude, coords.longitude);

      if (res.success && res.nearestKitchen) {
        const nk = res.nearestKitchen;
        const areaName =
          (await reverseGeocodeWithGoogle(coords.latitude, coords.longitude)) ||
          (await resolveAreaLabelFromGps(coords.latitude, coords.longitude)) ||
          nk.area ||
          "Current GPS Location";
        const { finalDistanceKm, finalEtaMin } = await applyResolvedBranch(
          res,
          coords.latitude,
          coords.longitude,
          areaName
        );

        const accNote = coords.accuracy ? ` · ±${coords.accuracy}m` : "";
        setStatusMsg({
          type: "success",
          text: res.isOutsideDeliveryArea
            ? `Closest branch: ${nk.name} (${finalDistanceKm} km away${accNote} — outside ${nk.deliveryRadiusKm} km radius)`
            : `Matched nearest branch: ${nk.name} (${finalDistanceKm} km · ~${finalEtaMin} mins${accNote})`,
        });

        setTimeout(() => {
          onClose();
        }, 1200);
      } else {
        setStatusMsg({
          type: "error",
          text: res.error || "Failed to locate nearest kitchen.",
        });
      }
    } catch (err: any) {
      console.error("GPS detection error:", err);
      setStatusMsg({
        type: "error",
        text: err.message || "GPS location permission denied.",
      });
    } finally {
      setDetecting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />

          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="relative z-50 w-full max-w-md bg-white rounded-3xl p-6 sm:p-7 shadow-2xl border border-[#e6e2d8] space-y-4 max-h-[90vh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-emerald-50 text-[#064e3b] grid place-items-center">
                  <MapPin className="size-4.5 text-[#064e3b]" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-[#0d261e] tracking-tight">
                    Set Delivery Location
                  </h3>
                  <span className="text-[10px] text-[#52635c]">
                    Google Places Search & High-Accuracy GPS · ₹30/km delivery
                  </span>
                </div>
              </div>

              <button
                onClick={onClose}
                className="size-8 rounded-full bg-gray-100 hover:bg-gray-200 text-[#0d261e] grid place-items-center cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Status Alert */}
            {statusMsg && (
              <div
                className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 shadow-2xs ${
                  statusMsg.type === "success"
                    ? "bg-emerald-50 text-emerald-900 border-emerald-300"
                    : "bg-rose-50 text-rose-900 border-rose-300"
                }`}
              >
                {statusMsg.type === "success" ? (
                  <CheckCircle2 className="size-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle className="size-4 text-rose-700 shrink-0" />
                )}
                <span>{statusMsg.text}</span>
              </div>
            )}

            {/* Google Location Suggestion Search Dropdown */}
            <form onSubmit={handleManualSearch} className="relative space-y-2">
              <label className="block text-[10px] font-black uppercase tracking-wider text-[#52635c]">
                Search Area, Society, or Street
              </label>
              <div className="relative">
                <Search className="size-4 text-[#d4af37] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Type area, building or landmark in Pune..."
                  className="w-full h-12 pl-10 pr-10 rounded-2xl bg-[#fbf9f4] border border-[#e6e2d8] focus:border-[#064e3b] focus:bg-white outline-none text-sm sm:text-xs font-semibold text-[#0d261e] transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setSuggestions([]);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#0d261e] cursor-pointer"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>

              {(loadingSuggestions || suggestions.length > 0) && (
                <div className="rounded-2xl border border-[#e6e2d8] bg-white shadow-lg overflow-hidden divide-y divide-gray-100 max-h-60 overflow-y-auto">
                  {suggestions.length === 0 && loadingSuggestions ? (
                    <div className="p-3 text-xs text-[#52635c] flex items-center gap-2">
                      <RefreshCw className="size-3.5 animate-spin text-[#064e3b]" />
                      <span>Searching suggestions...</span>
                    </div>
                  ) : (
                    suggestions.map((item) => (
                      <button
                        key={`${item.placeId}-${item.description}`}
                        type="button"
                        onClick={() => void handleSelectSuggestion(item)}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-emerald-50/70 transition flex items-start gap-2.5 cursor-pointer"
                      >
                        <MapPin className="size-4 text-[#064e3b] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0d261e] truncate">
                            {item.mainText}
                          </div>
                          {item.secondaryText && (
                            <div className="text-[11px] text-[#52635c] truncate">
                              {item.secondaryText}
                            </div>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </form>

            {/* Auto GPS Detection Button */}
            <button
              type="button"
              onClick={handleGPSDetect}
              disabled={detecting}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#064e3b] text-[#d4af37] font-black text-xs uppercase tracking-wider hover:bg-[#0a5c46] transition shadow-sm flex items-center justify-center gap-2 border border-[#d4af37]/30 cursor-pointer disabled:opacity-50"
            >
              {detecting ? (
                <>
                  <RefreshCw className="size-4 animate-spin" />
                  <span>Detecting Current Location...</span>
                </>
              ) : (
                <>
                  <LocateFixed className="size-4 text-[#d4af37]" />
                  <span>Detect My Current Location</span>
                </>
              )}
            </button>

            {/* Current Assigned Kitchen Notice */}
            {userLocation?.kitchenName && (
              <div className="bg-[#fbf9f4] rounded-2xl p-3.5 border border-[#e6e2d8] space-y-1">
                <div className="text-[10px] font-black uppercase text-[#064e3b] tracking-wider flex items-center gap-1">
                  <Sparkles className="size-3 text-[#d4af37]" />
                  <span>Matched Fulfilling Kitchen</span>
                </div>
                <div className="text-xs font-bold text-[#0d261e]">
                  {userLocation.kitchenName}
                </div>
                <div className="text-[11px] text-[#52635c]">
                  Location: <b>{userLocation.label || "Pune"}</b> · Distance:{" "}
                  <b>{userLocation.distanceKm ?? 1.0} km</b> · ETA:{" "}
                  <b>{userLocation.etaMin ?? 22} mins</b>
                </div>
                {userLocation.isOutsideDeliveryArea && (
                  <p className="text-[10px] font-bold text-amber-700 pt-0.5">
                    Note: Selected location is beyond this branch&apos;s standard delivery radius.
                  </p>
                )}
              </div>
            )}

            <p className="text-[11px] text-[#52635c] text-center pt-1">
              Note: Delivery fee is calculated at ₹30/km from your matched kitchen branch.
            </p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
