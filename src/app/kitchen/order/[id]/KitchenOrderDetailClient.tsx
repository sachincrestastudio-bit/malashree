"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Bike,
  CheckCircle2,
  Flame,
  Loader2,
  Printer,
  ShieldCheck,
  KeyRound,
} from "lucide-react";
import { updateKitchenOrderStatus } from "@/actions/kitchen/orders";
import { PickupOtpModal, type PickupOtpOrderContext } from "@/components/kitchen/PickupOtpModal";

interface KitchenOrderDetailClientProps {
  order: {
    id: string;
    orderNumber: string;
    orderStatus: string;
    customerName: string;
    customerPhone?: string;
    createdAt: string;
    specialInstructions?: string;
    items: Array<{
      name: string;
      quantity: number;
      specialInstructions?: string;
    }>;
    hasPickupOtp: boolean;
    pickupOtpVerified: boolean;
    pickupOtpVerifiedAt?: string | null;
    pickupOtpAttempts?: number;
    collectedByDriverName?: string | null;
    collectedByDriverPhone?: string | null;
    assignedDriverName?: string | null;
    assignedDriverPhone?: string | null;
  };
}

export function KitchenOrderDetailClient({ order }: KitchenOrderDetailClientProps) {
  const router = useRouter();
  const [status, setStatus] = useState(order.orderStatus);
  const [updating, setUpdating] = useState(false);
  const [otpModalOrder, setOtpModalOrder] = useState<PickupOtpOrderContext | null>(null);

  const handleStatusChange = async (nextStatus: string) => {
    setUpdating(true);
    const res = await updateKitchenOrderStatus(order.id, nextStatus);
    setUpdating(false);

    if (res?.error) {
      alert(res.error);
      return;
    }

    setStatus(nextStatus);
    router.refresh();
  };

  const itemCount = order.items.reduce((sum, item) => sum + (item.quantity || 1), 0);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <Link
        href="/kitchen/orders"
        className="text-lime-deep hover:text-ink flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest w-fit"
      >
        <ArrowLeft className="size-4" /> Back to Queue
      </Link>

      <div className="bg-white rounded-3xl border border-ink/10 overflow-hidden shadow-sm">
        <div className="p-6 border-b border-ink/10 flex flex-wrap justify-between items-start gap-4 bg-cream/40">
          <div>
            <h2 className="font-display text-4xl text-ink mb-2">#{order.orderNumber}</h2>
            <div className="flex flex-wrap gap-2 text-xs font-mono font-bold">
              <span className="bg-white text-ink border border-ink/10 px-3 py-1 rounded-full">
                {order.customerName}
              </span>
              <span className="bg-lime/20 text-emerald border border-lime/40 px-3 py-1 rounded-full uppercase">
                {status.replace(/_/g, " ")}
              </span>
              {order.pickupOtpVerified ? (
                <span className="bg-emerald-100 text-[#064e3b] border border-emerald-300 px-3 py-1 rounded-full flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5" />
                  Pickup OTP Verified
                  {order.collectedByDriverName ? ` · ${order.collectedByDriverName}` : ""}
                </span>
              ) : status === "ready" ? (
                <span className="bg-amber-50 text-amber-900 border border-amber-300 px-3 py-1 rounded-full flex items-center gap-1.5">
                  <KeyRound className="size-3.5" />
                  Awaiting Driver OTP
                </span>
              ) : null}
            </div>
          </div>
          <div className="text-right text-xs font-mono">
            <p className="text-olive mb-1">Placed At</p>
            <p className="text-ink font-bold">{order.createdAt}</p>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <h3 className="font-display text-2xl text-ink pb-2 border-b border-ink/10">
            Order Items Ticket
          </h3>
          <div className="space-y-3">
            {order.items.map((item, i) => (
              <div
                key={i}
                className="flex justify-between items-center bg-cream/30 p-4 rounded-2xl border border-ink/10"
              >
                <div className="flex items-center gap-4">
                  <div className="size-9 rounded-xl bg-ink text-lime flex items-center justify-center font-mono font-bold text-sm">
                    {item.quantity}×
                  </div>
                  <div>
                    <p className="font-display text-lg text-ink font-bold">{item.name}</p>
                    {item.specialInstructions && (
                      <p className="text-xs text-olive font-mono mt-0.5">
                        Note: {item.specialInstructions}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {order.specialInstructions && (
            <div className="bg-amber-500/10 border border-amber-300 p-4 rounded-2xl">
              <h4 className="text-amber-900 font-mono font-bold text-xs uppercase tracking-wider mb-1">
                Special Instructions
              </h4>
              <p className="text-amber-950 text-sm italic font-light">{order.specialInstructions}</p>
            </div>
          )}

          <div className="pt-4 border-t border-ink/10 flex flex-wrap gap-3">
            {(status === "placed" || status === "accepted") && (
              <button
                onClick={() => handleStatusChange("preparing")}
                disabled={updating}
                className="flex-1 h-12 bg-[#064e3b] text-[#d4af37] font-mono text-xs font-bold uppercase tracking-widest rounded-xl hover:bg-[#0a5c46] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {updating ? <Loader2 className="size-4 animate-spin" /> : <Flame className="size-4" />}
                Start Preparing
              </button>
            )}

            {status === "preparing" && (
              <button
                onClick={() => handleStatusChange("ready")}
                disabled={updating}
                className="flex-1 h-12 bg-emerald-700 text-white font-mono text-xs font-bold uppercase tracking-widest rounded-xl hover:bg-emerald-800 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {updating ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                Mark Ready for Pickup
              </button>
            )}

            {status === "ready" && (
              <button
                onClick={() =>
                  setOtpModalOrder({
                    orderId: order.id,
                    orderNumber: order.orderNumber,
                    customerName: order.customerName,
                    itemCount,
                    assignedDriverName: order.assignedDriverName,
                    assignedDriverPhone: order.assignedDriverPhone,
                    pickupOtpAttempts: order.pickupOtpAttempts,
                  })
                }
                className="flex-1 h-12 bg-purple-700 text-white font-mono text-xs font-bold uppercase tracking-widest rounded-xl hover:bg-purple-800 transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                <ShieldCheck className="size-4" />
                Verify Driver OTP & Hand Over
              </button>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="px-6 h-12 bg-white border border-ink/20 text-ink font-mono text-xs font-bold uppercase tracking-widest rounded-xl hover:border-ink transition flex items-center gap-2 cursor-pointer"
            >
              <Printer className="size-4" /> Print KOT
            </button>
          </div>
        </div>
      </div>

      <PickupOtpModal
        order={otpModalOrder}
        onClose={() => setOtpModalOrder(null)}
        onVerified={() => {
          setOtpModalOrder(null);
          setStatus("out_for_delivery");
          router.refresh();
        }}
      />
    </div>
  );
}
