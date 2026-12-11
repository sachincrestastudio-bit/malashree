"use client";

import { useState } from "react";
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
} from "lucide-react";
import { useStore } from "@/lib/store";
import { requestGPSLocation } from "@/services/client/LocationService";
import { findNearestKitchenAndAssign, resolveAreaLabelFromGps } from "@/actions/kitchen";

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
  const [statusMsg, setStatusMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const applyResolvedBranch = (
    res: any,
    lat: number,
    lng: number,
    displayLabel: string
  ) => {
    const nk = res.nearestKitchen;
    const branchCode = nk.code || nk.id;

    resolveLocation(branchCode);
    setUserLocation({
      lat,
      lng,
      distanceKm: nk.distanceKm,
      etaMin: nk.etaMin,
      kitchenName: nk.name,
      kitchenId: nk.id,
      branchCode: nk.code,
      isOutsideDeliveryArea: Boolean(res.isOutsideDeliveryArea),
      label: displayLabel,
    });

    if (profile) {
      updateProfile({ address: displayLabel, branchId: branchCode });
    }

    router.refresh();
  };

  // Auto-detect GPS location
  const handleGPSDetect = async () => {
    setDetecting(true);
    setStatusMsg(null);

    try {
      const coords = await requestGPSLocation();
      const res: any = await findNearestKitchenAndAssign(coords.latitude, coords.longitude);

      if (res.success && res.nearestKitchen) {
        const nk = res.nearestKitchen;
        const areaName = (await resolveAreaLabelFromGps(coords.latitude, coords.longitude)) || nk.area || "Current GPS Location";
        applyResolvedBranch(res, coords.latitude, coords.longitude, areaName);

        const accNote = coords.accuracy ? ` · ±${coords.accuracy}m` : "";
        setStatusMsg({
          type: "success",
          text: res.isOutsideDeliveryArea
            ? `Closest branch: ${nk.name} (${nk.distanceKm} km away${accNote} — outside ${nk.deliveryRadiusKm} km radius)`
            : `Matched nearest branch: ${nk.name} (${nk.distanceKm} km away · ~${nk.etaMin} mins${accNote})`,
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
                    Closest Malashree branch is matched by distance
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
              Note: Orders are prepared at our active kitchen closest to your location.
            </p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
