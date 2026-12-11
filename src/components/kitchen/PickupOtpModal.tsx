"use client";

import { useState, useRef, useEffect } from "react";
import { ShieldCheck, X, Loader2, RefreshCw, Bike, User, Phone, AlertTriangle, CheckCircle2 } from "lucide-react";
import { verifyDriverPickupOtp, regenerateOrderPickupOtp } from "@/actions/kitchen/orders";

export interface PickupOtpOrderContext {
  orderId: string;
  orderNumber: string;
  customerName?: string;
  itemCount?: number;
  assignedDriverName?: string | null;
  assignedDriverPhone?: string | null;
  pickupOtpAttempts?: number;
}

interface PickupOtpModalProps {
  order: PickupOtpOrderContext | null;
  onClose: () => void;
  onVerified: (result: { orderId: string; collectedByDriverName?: string | null }) => void;
}

export function PickupOtpModal({ order, onClose, onVerified }: PickupOtpModalProps) {
  const [digits, setDigits] = useState<string[]>(["", "", "", ""]);
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (order) {
      setDigits(["", "", "", ""]);
      setDriverName(order.assignedDriverName || "");
      setDriverPhone(order.assignedDriverPhone || "");
      setError(null);
      setInfo(null);
      setLocked((order.pickupOtpAttempts || 0) >= 5);
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 60);
    }
  }, [order]);

  if (!order) return null;

  const otpValue = digits.join("");

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    setError(null);

    if (cleaned.length > 1) {
      const next = ["", "", "", ""];
      cleaned
        .slice(0, 4)
        .split("")
        .forEach((ch, idx) => {
          next[idx] = ch;
        });
      setDigits(next);
      const focusIdx = Math.min(cleaned.length, 3);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);

    if (cleaned && index < 3) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = "";
      setDigits(next);
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 3) {
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === "Enter" && otpValue.length === 4 && !submitting) {
      handleVerify();
    }
  };

  const handleVerify = async () => {
    if (otpValue.length !== 4) {
      setError("Enter all 4 digits of the driver's Pickup OTP.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setInfo(null);

    const res: any = await verifyDriverPickupOtp(
      order.orderId,
      otpValue,
      driverName.trim() || undefined,
      driverPhone.trim() || undefined,
    );

    setSubmitting(false);

    if (!res?.success) {
      setError(res?.error || "OTP verification failed.");
      if (res?.locked) {
        setLocked(true);
      }
      setDigits(["", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 50);
      return;
    }

    onVerified({
      orderId: order.orderId,
      collectedByDriverName: res.collectedByDriverName || driverName.trim() || null,
    });
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    setError(null);
    setInfo(null);

    const res = await regenerateOrderPickupOtp(order.orderId);
    setRegenerating(false);

    if (!res?.success) {
      setError(res?.error || "Could not regenerate OTP.");
      return;
    }

    setLocked(false);
    setDigits(["", "", "", ""]);
    setInfo(res.message || "Fresh 4-digit Pickup OTP generated for the driver.");
    setTimeout(() => inputRefs.current[0]?.focus(), 50);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-md rounded-3xl border border-[#e6e2d8] shadow-2xl overflow-hidden animate-page-enter">
        {/* Header */}
        <div className="bg-[#064e3b] text-white px-5 py-4 flex items-center justify-between border-b border-[#d4af37]/30">
          <div className="flex items-center gap-2.5">
            <div className="size-9 rounded-xl bg-[#d4af37] text-[#064e3b] grid place-items-center shrink-0">
              <ShieldCheck className="size-5" />
            </div>
            <div>
              <p className="text-[10px] font-mono uppercase tracking-widest text-[#d4af37] font-bold">
                Driver Handover Gate
              </p>
              <h3 className="text-base font-black leading-tight">
                Verify Pickup OTP · #{order.orderNumber}
              </h3>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            aria-label="Close modal"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="bg-[#fbf9f4] rounded-2xl p-3.5 border border-[#e6e2d8] flex items-center justify-between text-xs">
            <div>
              <p className="text-[#52635c] font-semibold">Order for {order.customerName || "Customer"}</p>
              {typeof order.itemCount === "number" && (
                <p className="text-[11px] font-bold text-[#0d261e] mt-0.5">
                  {order.itemCount} item{order.itemCount === 1 ? "" : "s"} packed & ready
                </p>
              )}
            </div>
            <div className="text-right">
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-[#064e3b] border border-emerald-200 text-[10px] font-black uppercase">
                OTP Required
              </span>
            </div>
          </div>

          {/* OTP Entry */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold text-[#0d261e] text-center">
              Ask the collecting driver for their 4-digit Pickup OTP
            </label>
            <div className="flex items-center justify-center gap-3 pt-1">
              {digits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    inputRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  disabled={locked || submitting}
                  value={digit}
                  onChange={(e) => handleDigitChange(idx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  className="w-14 h-14 text-center text-2xl font-black font-mono rounded-2xl border-2 border-[#e6e2d8] bg-[#fbf9f4] text-[#0d261e] focus:border-[#064e3b] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#064e3b]/15 transition disabled:opacity-50"
                  aria-label={`OTP digit ${idx + 1}`}
                />
              ))}
            </div>
          </div>

          {/* Optional Driver Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#52635c] flex items-center gap-1 mb-1">
                <User className="size-3" /> Collecting Driver Name
              </label>
              <input
                type="text"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="e.g. Ramesh (Optional)"
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-[#e6e2d8] bg-[#fbf9f4] focus:bg-white focus:border-[#064e3b] focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#52635c] flex items-center gap-1 mb-1">
                <Phone className="size-3" /> Driver Phone
              </label>
              <input
                type="tel"
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                placeholder="98XXXXXXXX (Optional)"
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-[#e6e2d8] bg-[#fbf9f4] focus:bg-white focus:border-[#064e3b] focus:outline-none"
              />
            </div>
          </div>

          {/* Alerts */}
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2">
              <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[#064e3b] text-xs font-bold flex items-start gap-2">
              <CheckCircle2 className="size-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{info}</span>
            </div>
          )}

          {/* Actions */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleVerify}
              disabled={submitting || locked || otpValue.length !== 4}
              className="w-full py-3 rounded-2xl bg-[#064e3b] hover:bg-[#0a5c46] text-[#d4af37] font-extrabold text-sm transition flex items-center justify-center gap-2 shadow-sm disabled:opacity-45 cursor-pointer border border-[#d4af37]/30"
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Bike className="size-4" />
              )}
              <span>Verify OTP & Hand to Rider</span>
            </button>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={regenerating}
                className="text-[11px] font-bold text-[#064e3b] hover:text-[#d4af37] flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`size-3 ${regenerating ? "animate-spin" : ""}`} />
                <span>{locked ? "Unlock & Regenerate OTP" : "Driver needs new OTP? Regenerate"}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="text-[11px] font-bold text-[#52635c] hover:text-[#0d261e] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
