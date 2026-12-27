"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShoppingBag,
  Bike,
  ExternalLink,
  Loader2,
  Compass,
  RefreshCw,
  UserPlus,
  X,
} from "lucide-react";
import { dispatchOrderToPidgeAction, syncPidgeOrderAction } from "@/actions/delivery/pidge";
import { manageShadowfaxAction } from "@/actions/delivery/shadowfax";
import {
  assignDriverToOrderAction,
  createDriverAccountAction,
} from "@/actions/adminOrders";

interface OrderItem {
  id: string;
  orderNumber: string;
  customerName: string;
  kitchenName: string;
  grandTotal: number;
  paymentWaived: boolean;
  orderStatus: string;
  createdAt: string;
  shadowfax?: {
    orderId?: string;
    status: string;
    trackingUrl?: string;
    error?: string;
    awaitingVerification: boolean;
  };
  pidgeOrderId?: string;
  pidgeTrackingUrl?: string;
  pidgeStatus?: string;
  pidgeDispatchError?: string;
  driverId?: string;
  driverName?: string;
}

interface DriverOption {
  id: string;
  name: string;
  email: string;
  phone: string;
}

const dispatchButton = "px-3 py-1.5 bg-ink text-lime text-[9px] font-mono uppercase tracking-widest hover:bg-emerald hover:text-white transition inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer";

export default function AdminOrdersClient({
  orders,
  drivers: initialDrivers,
}: {
  orders: OrderItem[];
  drivers: DriverOption[];
}) {
  const router = useRouter();
  const [drivers, setDrivers] = useState<DriverOption[]>(initialDrivers || []);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [syncingPidgeId, setSyncingPidgeId] = useState<string | null>(null);
  const [mapModalOrder, setMapModalOrder] = useState<OrderItem | null>(null);
  const [assigningId, setAssigningId] = useState<string | null>(null);

  // Quick Add Driver Modal
  const [showAddDriver, setShowAddDriver] = useState(false);
  const [newDriver, setNewDriver] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    vehicleNumber: "",
  });
  const [creatingDriver, setCreatingDriver] = useState(false);
  const [driverError, setDriverError] = useState<string | null>(null);

  const handleDispatchPidge = async (id: string) => {
    setDispatchingId(id);
    const res = await dispatchOrderToPidgeAction(id);
    setDispatchingId(null);
    if (res.error) {
      alert(res.error);
    }
    router.refresh();
  };

  const handleShadowfax = async (order: OrderItem, operation: Parameters<typeof manageShadowfaxAction>[1]) => {
    let externalId: string | undefined;
    if (operation === "verify") {
      externalId = window.prompt("Enter the Shadowfax delivery ID for " + order.orderNumber)?.trim();
      if (!externalId) return;
    }
    if (operation === "confirm_missing" &&
      !window.confirm("Confirm that Shadowfax shows no booking for " + order.orderNumber + ".")) return;

    setDispatchingId(order.id);
    const result = await manageShadowfaxAction(order.id, operation, externalId);
    setDispatchingId(null);
    if (result.error) alert(result.error);
    router.refresh();
  };

  const handleSyncPidge = async (id: string) => {
    setSyncingPidgeId(id);
    const res = await syncPidgeOrderAction(id);
    setSyncingPidgeId(null);
    if (res.error) {
      alert(res.error);
    } else {
      router.refresh();
    }
  };

  const handleAssignDriver = async (orderId: string, driverId: string) => {
    if (!driverId) return;
    setAssigningId(orderId);
    const res = await assignDriverToOrderAction(orderId, driverId);
    setAssigningId(null);
    if (res.error) {
      alert(res.error);
      return;
    }
    router.refresh();
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingDriver(true);
    setDriverError(null);
    const res = await createDriverAccountAction(newDriver);
    setCreatingDriver(false);

    if (res.error) {
      setDriverError(res.error);
      return;
    }

    if (res.driver) {
      setDrivers((prev) => [...prev, res.driver!]);
    }
    setNewDriver({ name: "", email: "", phone: "", password: "", vehicleNumber: "" });
    setShowAddDriver(false);
    router.refresh();
  };

  return (
    <div className="space-y-8">
      {/* Masthead */}
      <div className="border-b-2 border-ink pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-4xl text-ink leading-[0.95]">
            Order <span className="italic text-emerald">Dispatch</span>
          </h2>
          <p className="text-sm text-olive-dark mt-2 italic font-light">
            Track Pidge deliveries and manage courier bookings.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddDriver(true)}
          className="px-4 py-2.5 bg-[#064e3b] text-[#d4af37] rounded-xl text-xs font-mono font-bold uppercase tracking-widest hover:bg-[#0a5c46] transition flex items-center gap-2 self-start sm:self-auto cursor-pointer border border-[#d4af37]/30"
        >
          <UserPlus className="size-4" />
          <span>Add Driver Account</span>
        </button>
      </div>

      {/* Table */}
      <div className="bg-white border border-ink/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-ink/10 bg-[#fbf9f4]">
              <tr>
                {[
                  "Order ID",
                  "Customer",
                  "Kitchen",
                  "Total",
                  "Status",
                  "Delivery",
                  "Action",
                ].map((h) => (
                  <th
                    key={h}
                    className="px-5 py-3 text-[9px] font-mono tracking-[0.24em] uppercase text-olive whitespace-nowrap"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/5">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-14 text-center">
                    <ShoppingBag className="h-10 w-10 text-olive/20 mx-auto mb-3" />
                    <p className="font-display italic text-xl text-ink">No orders found.</p>
                  </td>
                </tr>
              ) : (
                orders.map((order) => {
                  const isActiveOrder =
                    order.orderStatus !== "delivered" && order.orderStatus !== "cancelled";
                  const shadowfax = order.shadowfax;
                  const awaitingVerification = shadowfax?.awaitingVerification === true;
                  const shadowfaxAssigned = Boolean(shadowfax?.orderId && shadowfax.status !== "CANCELLED");
                  const canDispatch = isActiveOrder && order.orderStatus !== "out_for_delivery" &&
                    !order.pidgeOrderId && !order.driverId;
                  const canSwitchToPidge = canDispatch && shadowfaxAssigned &&
                    ["ACCEPTED", "ALLOTTED", "ARRIVED"].includes(shadowfax?.status || "");
                  const canUseOtherDelivery = !awaitingVerification && !shadowfaxAssigned;

                  return (
                    <tr key={order.id} className="hover:bg-cream/60 transition-colors">
                      <td className="px-5 py-4 font-mono text-xs text-ink font-bold">
                        {order.orderNumber}
                      </td>
                      <td className="px-5 py-4 text-xs text-olive-dark">{order.customerName}</td>
                      <td className="px-5 py-4 text-xs text-olive-dark font-mono">
                        {order.kitchenName}
                      </td>
                      <td className="px-5 py-4 font-display text-ink font-bold">
                        ₹{order.grandTotal.toFixed(2)}
                        {order.paymentWaived && (
                          <div className="text-[10px] font-sans font-semibold text-olive-dark">Payment waived</div>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <span className="px-2.5 py-1 text-[9px] font-mono tracking-[0.2em] uppercase border border-ink/20 text-ink bg-ink/5 whitespace-nowrap">
                          {order.orderStatus.replace(/_/g, " ")}
                        </span>
                      </td>

                      {/* Assigned Driver / Pidge */}
                      <td className="px-5 py-4">
                        <div className="flex flex-col gap-1.5">
                          {order.pidgeDispatchError && !order.pidgeOrderId && (
                            <p role="status" className="max-w-56 text-xs text-olive-dark">
                              {order.pidgeDispatchError}
                            </p>
                          )}
                          {shadowfax && !order.pidgeOrderId && (
                            <div className="space-y-1 text-xs text-olive-dark max-w-56">
                              <p className="font-semibold text-ink">
                                Shadowfax · {awaitingVerification ? "Booking unconfirmed" : shadowfax.status.replaceAll("_", " ").toLowerCase()}
                              </p>
                              {shadowfax.orderId && <p className="font-mono">{shadowfax.orderId}</p>}
                              {shadowfax.error && <p role="status">{shadowfax.error}</p>}
                              {shadowfax.trackingUrl && shadowfaxAssigned && (
                                <a href={shadowfax.trackingUrl} target="_blank" rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold underline">
                                  Track Shadowfax <ExternalLink className="size-3" />
                                </a>
                              )}
                            </div>
                          )}
                          {order.pidgeTrackingUrl ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setMapModalOrder(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[9px] font-mono tracking-widest uppercase bg-emerald-50 border border-emerald-300 text-[#064e3b] hover:bg-emerald-100 transition cursor-pointer font-bold"
                              >
                                <Compass className="size-3" /> Pidge Map
                              </button>
                              <a
                                href={order.pidgeTrackingUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[9px] font-mono tracking-widest uppercase bg-lime/20 border border-lime/50 text-lime-deep hover:bg-lime/40 transition w-fit"
                                title="Open Pidge Tracking Portal"
                              >
                                <ExternalLink className="size-2.5" />
                              </a>
                            </div>
                          ) : order.pidgeOrderId ? (
                            <div className="flex items-center gap-2">
                              <span className="inline-flex flex-col gap-0.5 text-[10px] font-mono text-olive-dark">
                                <span className="font-bold text-ink">
                                  Pidge: {order.pidgeStatus || "PENDING"}
                                </span>
                                <span className="text-[9px] text-olive/70">{order.pidgeOrderId}</span>
                              </span>
                              <button
                                type="button"
                                disabled={syncingPidgeId === order.id}
                                onClick={() => handleSyncPidge(order.id)}
                                className="p-1.5 rounded-lg border border-ink/15 hover:border-ink text-olive hover:text-ink transition cursor-pointer disabled:opacity-50"
                                title="Sync live Pidge status & map URL"
                              >
                                <RefreshCw className={`size-3 ${syncingPidgeId === order.id ? "animate-spin" : ""}`} />
                              </button>
                            </div>
                          ) : null}

                          {isActiveOrder && !order.pidgeOrderId && canUseOtherDelivery && (
                            <div className="flex items-center gap-1.5">
                              <select
                                value={order.driverId || ""}
                                disabled={assigningId === order.id}
                                onChange={(e) => handleAssignDriver(order.id, e.target.value)}
                                className="px-2 py-1 text-[11px] font-semibold border border-ink/15 rounded-lg bg-[#fbf9f4] text-ink focus:outline-none focus:border-[#064e3b] max-w-[155px]"
                              >
                                <option value="">
                                  {drivers.length > 0 ? "Assign Driver..." : "No Drivers Added"}
                                </option>
                                {drivers.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name} {d.phone ? `(${d.phone})` : ""}
                                  </option>
                                ))}
                              </select>
                              {assigningId === order.id && (
                                <Loader2 className="size-3.5 animate-spin text-[#064e3b]" />
                              )}
                            </div>
                          )}

                          {!isActiveOrder && order.driverName && (
                            <span className="text-[11px] font-semibold text-ink">
                              {order.driverName}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Action */}
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/orders/${order.id}/track`}
                            target="_blank"
                            className="p-1.5 text-olive hover:text-ink transition"
                            title="Open Customer Live GPS Map"
                          >
                            <Compass className="size-4" />
                          </Link>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {shadowfaxAssigned && !order.pidgeOrderId && isActiveOrder && (
                              <button type="button" disabled={dispatchingId === order.id}
                                onClick={() => handleShadowfax(order, "sync")} className={dispatchButton}>
                                <RefreshCw className="size-3" /> Sync Shadowfax
                              </button>
                            )}
                            {canDispatch && canUseOtherDelivery && !shadowfax?.orderId && (
                              <button type="button" disabled={dispatchingId === order.id}
                                onClick={() => handleShadowfax(order, "dispatch")} className={dispatchButton}>
                                {shadowfax?.status === "FAILED" ? "Retry Shadowfax" : "Dispatch Shadowfax"}
                              </button>
                            )}
                            {canDispatch && awaitingVerification && (
                              <>
                                <button type="button" disabled={dispatchingId === order.id}
                                  onClick={() => handleShadowfax(order, "verify")} className={dispatchButton}>
                                  Verify Shadowfax ID
                                </button>
                                <button type="button" disabled={dispatchingId === order.id}
                                  onClick={() => handleShadowfax(order, "confirm_missing")} className={dispatchButton}>
                                  Confirm no booking
                                </button>
                              </>
                            )}
                            {canDispatch && (canUseOtherDelivery || canSwitchToPidge) && (
                              <button type="button" disabled={dispatchingId === order.id}
                                onClick={() => handleDispatchPidge(order.id)} className={dispatchButton}>
                                {dispatchingId === order.id ? <Loader2 className="size-3 animate-spin" /> : <Bike className="size-3" />}
                                {canSwitchToPidge ? "Switch to Pidge" : order.pidgeDispatchError ? "Retry Pidge" : "Dispatch Pidge"}
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Driver Modal */}
      {showAddDriver && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl border border-[#e6e2d8] shadow-2xl overflow-hidden">
            <div className="bg-[#064e3b] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="size-5 text-[#d4af37]" />
                <h3 className="font-black text-base">Create Collecting Driver Account</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddDriver(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleCreateDriver} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="font-bold text-[#0d261e] block mb-1">Full Name *</label>
                <input
                  required
                  type="text"
                  value={newDriver.name}
                  onChange={(e) => setNewDriver((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Suresh Patil"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#e6e2d8] bg-[#fbf9f4] focus:bg-white focus:border-[#064e3b] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[#0d261e] block mb-1">Email *</label>
                  <input
                    required
                    type="email"
                    value={newDriver.email}
                    onChange={(e) => setNewDriver((p) => ({ ...p, email: e.target.value }))}
                    placeholder="driver@malashree.in"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#e6e2d8] bg-[#fbf9f4] focus:bg-white focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#0d261e] block mb-1">Phone</label>
                  <input
                    type="tel"
                    value={newDriver.phone}
                    onChange={(e) => setNewDriver((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="9876543210"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#e6e2d8] bg-[#fbf9f4] focus:bg-white focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[#0d261e] block mb-1">Password *</label>
                  <input
                    required
                    minLength={6}
                    type="password"
                    value={newDriver.password}
                    onChange={(e) => setNewDriver((p) => ({ ...p, password: e.target.value }))}
                    placeholder="Min 6 characters"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#e6e2d8] bg-[#fbf9f4] focus:bg-white focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#0d261e] block mb-1">Vehicle No.</label>
                  <input
                    type="text"
                    value={newDriver.vehicleNumber}
                    onChange={(e) => setNewDriver((p) => ({ ...p, vehicleNumber: e.target.value }))}
                    placeholder="MH12AB1234"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#e6e2d8] bg-[#fbf9f4] focus:bg-white focus:border-[#064e3b] focus:outline-none"
                  />
                </div>
              </div>

              {driverError && (
                <p className="text-rose-700 font-bold bg-rose-50 border border-rose-200 p-2.5 rounded-xl">
                  {driverError}
                </p>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDriver(false)}
                  className="px-4 py-2 rounded-xl border border-[#e6e2d8] font-bold text-[#52635c] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingDriver}
                  className="px-5 py-2 rounded-xl bg-[#064e3b] text-[#d4af37] font-bold hover:bg-[#0a5c46] flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {creatingDriver && <Loader2 className="size-3.5 animate-spin" />}
                  Create Driver
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Embedded Pidge Live Map Modal */}
      {mapModalOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-ink/10 rounded-3xl w-full max-w-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-ink/10 pb-3">
              <div>
                <h3 className="font-display text-xl text-ink flex items-center gap-2">
                  <Compass className="size-5 text-[#064e3b]" />
                  <span>Pidge Live Map — Order #{mapModalOrder.orderNumber}</span>
                </h3>
                <p className="text-xs font-mono text-olive mt-0.5">
                  Pidge ID: {mapModalOrder.pidgeOrderId || "-"} · Status: {mapModalOrder.pidgeStatus || "PENDING"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {mapModalOrder.pidgeTrackingUrl && (
                  <a
                    href={mapModalOrder.pidgeTrackingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-[#064e3b] text-[#d4af37] text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    Open Fullscreen <ExternalLink className="size-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setMapModalOrder(null)}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-olive cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-[#e6e2d8] bg-[#fbf9f4]">
              <iframe
                src={`/orders/${mapModalOrder.id}/track`}
                title={`Live Map #${mapModalOrder.orderNumber}`}
                className="w-full h-[460px] border-0"
                allow="geolocation"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
