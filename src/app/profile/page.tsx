"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  User,
  ShoppingBag,
  Heart,
  MapPin,
  LogOut,
  Clock,
  CheckCircle2,
  Package,
  Truck,
  AlertTriangle,
  RefreshCw,
  ArrowRight,
  Phone,
  Mail,
  ChevronRight,
  FileText,
  Store,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Header } from "@/components/Header";
import { AddressModulesInput } from "@/components/AddressModulesInput";
import { useStore } from "@/lib/store";
import { logoutUser } from "@/actions/auth";
import { getUserOrders, saveUserAddressAction } from "@/actions/user";
import { cancelCustomerOrderAction } from "@/actions/checkout";
import { findDish } from "@/lib/data";

export default function ProfilePage() {
  const profile = useStore((s) => s.profile);
  const setProfile = useStore((s) => s.setProfile);
  const updateProfile = useStore((s) => s.updateProfile);
  const favorites = useStore((s) => s.favorites);
  const [activeTab, setActiveTab] = useState<"orders" | "addresses" | "favorites">("orders");
  const [orders, setOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [cancellingOrderNum, setCancellingOrderNum] = useState<string | null>(null);
  const [addrGoogle, setAddrGoogle] = useState(profile?.googleAddress || "");
  const [addrExact, setAddrExact] = useState(profile?.exactAddress || profile?.address || "");
  const [savingAddress, setSavingAddress] = useState(false);
  const [addrNotice, setAddrNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const favDishes = favorites.map((id) => findDish(id)).filter(Boolean);

  useEffect(() => {
    if (profile?.googleAddress && !addrGoogle) setAddrGoogle(profile.googleAddress);
    const savedExact = profile?.exactAddress || profile?.address || "";
    if (savedExact && !addrExact) setAddrExact(savedExact);
  }, [profile?.googleAddress, profile?.exactAddress, profile?.address, addrGoogle, addrExact]);

  useEffect(() => {
    let mounted = true;
    const fetchOrders = async () => {
      setLoadingOrders(true);
      try {
        const data = await getUserOrders();
        if (mounted && data) {
          setOrders(data);
        }
      } catch (err) {
        console.error("Failed to load user orders:", err);
      } finally {
        if (mounted) setLoadingOrders(false);
      }
    };
    fetchOrders();
    return () => {
      mounted = false;
    };
  }, []);

  const handleLogout = async () => {
    await logoutUser();
    setProfile(null);
    window.location.href = "/";
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrNotice(null);
    if (!addrExact.trim()) {
      setAddrNotice({ type: "error", text: "Please enter your exact address before saving." });
      return;
    }

    setSavingAddress(true);
    const res: any = await saveUserAddressAction({
      googleAddress: addrGoogle.trim(),
      exactAddress: addrExact.trim(),
    });
    setSavingAddress(false);

    if (!res?.success) {
      setAddrNotice({ type: "error", text: res?.error || "Failed to save address." });
      return;
    }

    updateProfile({
      address: res.address,
      exactAddress: res.exactAddress,
      googleAddress: res.googleAddress,
    });
    setAddrNotice({ type: "success", text: "Address saved cleanly!" });
  };

  const handleQuickCancelOrder = async (orderNumber: string) => {
    setCancellingOrderNum(orderNumber);
    const res: any = await cancelCustomerOrderAction(orderNumber);
    setCancellingOrderNum(null);
    if (!res?.success) {
      alert(res?.error || "Failed to cancel order.");
      return;
    }
    setOrders((prev) =>
      prev.map((o) =>
        o.orderNumber === orderNumber || o.id === orderNumber
          ? { ...o, status: "cancelled", orderStatus: "cancelled" }
          : o
      )
    );
  };

  const statusBadges: Record<string, { label: string; color: string; icon: any }> = {
    placed: { label: "Order Placed", color: "bg-blue-50 text-blue-700 border-blue-200", icon: Clock },
    preparing: { label: "Kitchen Preparing", color: "bg-amber-50 text-[#064e3b] border-amber-200", icon: RefreshCw },
    ready: { label: "Ready for Pickup", color: "bg-indigo-50 text-indigo-700 border-indigo-200", icon: Package },
    out_for_delivery: { label: "Out for Delivery", color: "bg-purple-50 text-purple-700 border-purple-200", icon: Truck },
    delivered: { label: "Delivered", color: "bg-emerald-50 text-[#064e3b] border-emerald-300", icon: CheckCircle2 },
    cancelled: { label: "Cancelled", color: "bg-rose-50 text-rose-700 border-rose-200", icon: AlertTriangle },
  };

  const userInitials = profile?.name
    ? profile.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "JD";

  return (
    <div className="min-h-screen bg-[#fbf9f4] text-[#0d261e] font-sans antialiased pb-32">
      <Header />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-4 space-y-4 animate-page-enter">
        {/* Profile Masthead Card */}
        <section className="bg-white rounded-3xl p-5 sm:p-6 border border-[#e6e2d8] shadow-2xs overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
              <div className="size-14 sm:size-16 shrink-0 rounded-2xl bg-[#064e3b] text-[#d4af37] font-black text-lg sm:text-xl grid place-items-center shadow-xs border border-[#d4af37]/30">
                {userInitials}
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-lg sm:text-xl font-black text-[#0d261e] tracking-tight leading-tight truncate">
                  {profile?.name || "Guest Foodie"}
                </h1>
                <p className="text-xs text-[#52635c] mt-0.5 flex items-center gap-1 truncate">
                  <Phone className="size-3 text-[#d4af37] shrink-0" />
                  <span className="truncate">{profile?.phone ? `+91 ${profile.phone}` : "+91 98765 43210"}</span>
                </p>
                {profile?.email && !profile.email.endsWith("@customer.malashree.in") && (
                  <p className="text-xs text-[#52635c] flex items-center gap-1 mt-0.5 truncate">
                    <Mail className="size-3 text-[#d4af37] shrink-0" />
                    <span className="truncate">{profile.email}</span>
                  </p>
                )}
              </div>
            </div>

            {profile ? (
              <button
                onClick={handleLogout}
                className="w-full sm:w-auto shrink-0 px-4 py-2.5 sm:py-2 rounded-xl bg-[#fbf9f4] hover:bg-rose-50 hover:text-rose-600 transition text-xs font-bold text-[#52635c] flex items-center justify-center gap-1.5 cursor-pointer border border-[#e6e2d8]"
                title="Log Out"
              >
                <LogOut className="size-3.5 shrink-0" />
                <span>Log Out</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                <Link
                  href="/login"
                  className="flex-1 sm:flex-none text-center px-4 py-2 rounded-xl bg-white hover:bg-gray-50 text-[#0d261e] font-bold text-xs transition border border-[#e6e2d8]"
                >
                  Log In
                </Link>
                <Link
                  href="/register"
                  className="flex-1 sm:flex-none text-center px-4 py-2 rounded-xl bg-[#064e3b] text-[#d4af37] font-bold text-xs hover:bg-[#0a5c46] transition shadow-xs border border-[#d4af37]/30"
                >
                  Sign Up
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* Branch Head Admin Portal Quick Card */}
        {profile?.role === "kitchen_manager" && (
          <section className="bg-gradient-to-r from-[#064e3b] to-[#0a5c46] rounded-3xl p-5 text-white border border-[#d4af37]/40 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="size-11 rounded-2xl bg-[#d4af37] text-[#064e3b] grid place-items-center shrink-0">
                <Store className="size-6 text-[#064e3b]" />
              </div>
              <div>
                <span className="text-[10px] font-mono tracking-widest uppercase text-[#d4af37] font-bold block">
                  Branch Head Account
                </span>
                <h3 className="text-base font-black text-white tracking-tight">
                  Branch Admin Dashboard
                </h3>
                <p className="text-xs text-emerald-100/80">
                  Manage your branch's live order queue, pricing, menu, and inventory.
                </p>
              </div>
            </div>

            <Link
              href="/kitchen/dashboard"
              className="px-5 py-2.5 rounded-2xl bg-[#d4af37] text-[#064e3b] font-black text-xs uppercase tracking-wider hover:bg-white transition flex items-center justify-center gap-2 shadow-xs shrink-0 self-start sm:self-auto"
            >
              <span>Open Branch Admin</span>
              <ArrowRight className="size-4" />
            </Link>
          </section>
        )}

        {/* Super Admin Quick Card */}
        {profile?.role === "admin" && (
          <section className="bg-gradient-to-r from-[#064e3b] to-[#0a5c46] rounded-3xl p-5 text-white border border-[#d4af37]/40 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="size-11 rounded-2xl bg-[#d4af37] text-[#064e3b] grid place-items-center shrink-0">
                <Sparkles className="size-6 text-[#064e3b]" />
              </div>
              <div>
                <span className="text-[10px] font-mono tracking-widest uppercase text-[#d4af37] font-bold block">
                  Super Admin Account
                </span>
                <h3 className="text-base font-black text-white tracking-tight">
                  Super Admin Control Center
                </h3>
                <p className="text-xs text-emerald-100/80">
                  Full control over network branches, master menu, analytics, and settings.
                </p>
              </div>
            </div>

            <Link
              href="/admin/dashboard"
              className="px-5 py-2.5 rounded-2xl bg-[#d4af37] text-[#064e3b] font-black text-xs uppercase tracking-wider hover:bg-white transition flex items-center justify-center gap-2 shadow-xs shrink-0 self-start sm:self-auto"
            >
              <span>Open Admin Center</span>
              <ArrowRight className="size-4" />
            </Link>
          </section>
        )}

        {/* Tab Navigation */}
        <nav className="flex items-center bg-white rounded-2xl p-1 border border-[#e6e2d8] shadow-2xs">
          <button
            onClick={() => setActiveTab("orders")}
            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === "orders" ? "bg-[#064e3b] text-[#d4af37] shadow-xs" : "text-[#52635c] hover:text-[#0d261e]"
            }`}
          >
            Past Orders ({orders.length})
          </button>
          <button
            onClick={() => setActiveTab("favorites")}
            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === "favorites" ? "bg-[#064e3b] text-[#d4af37] shadow-xs" : "text-[#52635c] hover:text-[#0d261e]"
            }`}
          >
            Favorites ({favDishes.length})
          </button>
          <button
            onClick={() => setActiveTab("addresses")}
            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === "addresses" ? "bg-[#064e3b] text-[#d4af37] shadow-xs" : "text-[#52635c] hover:text-[#0d261e]"
            }`}
          >
            Saved Addresses
          </button>
        </nav>

        {/* TAB 1: Past Orders List */}
        {activeTab === "orders" && (
          <div className="space-y-3">
            {loadingOrders ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-[#e6e2d8] shadow-2xs space-y-3">
                <RefreshCw className="size-8 animate-spin mx-auto text-[#064e3b]" />
                <p className="text-xs font-bold text-[#52635c]">Loading your orders...</p>
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-[#e6e2d8] shadow-2xs space-y-3">
                <div className="size-20 rounded-full bg-[#fbf9f4] grid place-items-center mx-auto text-3xl">
                  🛍️
                </div>
                <h3 className="font-extrabold text-base text-[#0d261e]">No past orders yet</h3>
                <p className="text-xs text-[#52635c] max-w-xs mx-auto">
                  When you place orders, they will appear here with live tracking & receipts.
                </p>
                <Link
                  href="/menu"
                  className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-[#064e3b] text-[#d4af37] font-bold text-xs hover:bg-[#0a5c46] transition shadow-xs mt-2 border border-[#d4af37]/30"
                >
                  <span>Order Now</span>
                </Link>
              </div>
            ) : (
              orders.map((order: any) => {
                const badge = statusBadges[order.status] || statusBadges.placed;
                const Icon = badge.icon;

                return (
                  <div
                    key={order._id || order.id || order.orderNumber}
                    className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs space-y-3 hover:border-[#d4af37] transition"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-extrabold text-sm text-[#0d261e]">
                            Malashree Pure Veg
                          </h4>
                          <span className="text-xs text-[#52635c] font-bold">
                            #{order.orderNumber}
                          </span>
                        </div>
                        <p className="text-xs text-[#52635c] mt-0.5">
                          {order.createdAt ? new Date(order.createdAt).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          }) : "Recent Order"}
                        </p>
                      </div>

                      <div className={`px-2.5 py-1 rounded-lg text-[10px] font-black border flex items-center gap-1 ${badge.color}`}>
                        <Icon className="size-3 shrink-0" />
                        <span>{badge.label}</span>
                      </div>
                    </div>

                    {/* Order Items */}
                    <div className="space-y-1 text-xs text-[#0d261e] pt-2 border-t border-gray-100">
                      {order.items?.map((item: any, i: number) => (
                        <div key={i} className="flex items-center justify-between">
                          <span className="truncate">
                            {item.quantity}x {item.name || item.dish?.name || "Dish Item"}
                          </span>
                          <span className="font-bold text-[#0d261e]">₹{item.price * item.quantity}</span>
                        </div>
                      ))}
                    </div>

                    {/* Assigned Rider & Contact Number */}
                    {(order.riderName || order.riderPhone || order.pidgeCarrierName || order.pidgeOrderId) &&
                      order.status !== "cancelled" && (
                        <div className="px-3.5 py-2.5 rounded-2xl bg-[#fbf9f4] border border-[#e6e2d8] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <Truck className="size-4 text-[#064e3b] shrink-0" />
                            <div className="min-w-0">
                              <span className="font-extrabold text-[#0d261e] truncate block">
                                {order.riderName ||
                                  (order.pidgeCarrierName
                                    ? `${order.pidgeCarrierName} Partner`
                                    : "Pidge Delivery Partner")}
                              </span>
                              <span className="text-[11px] text-[#52635c] block">
                                {order.riderPhone
                                  ? `Phone: ${order.riderPhone}`
                                  : order.pidgeStatus
                                    ? `Pidge Status: ${order.pidgeStatus} · Rider contact updating...`
                                    : "Rider details updating..."}
                              </span>
                            </div>
                          </div>

                          {order.riderPhone && (
                            <a
                              href={`tel:${order.riderPhone}`}
                              className="px-3 py-1.5 rounded-xl bg-[#064e3b] text-[#d4af37] font-bold text-[11px] inline-flex items-center gap-1 hover:bg-[#0a5c46] transition"
                            >
                              <Phone className="size-3" />
                              <span>Call {order.riderPhone}</span>
                            </a>
                          )}
                        </div>
                      )}

                    {/* Bottom Action Bar */}
                    <div className="pt-3 border-t border-gray-100 flex items-center justify-between">
                      <div className="text-xs">
                        <span className="text-[#52635c]">Total Paid: </span>
                        <span className="font-black text-sm text-[#064e3b]">₹{order.totalAmount}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {order.status !== "delivered" && order.status !== "cancelled" && (
                          <button
                            type="button"
                            disabled={cancellingOrderNum === order.orderNumber}
                            onClick={() => handleQuickCancelOrder(order.orderNumber || order.id)}
                            className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
                          >
                            {cancellingOrderNum === order.orderNumber ? (
                              <RefreshCw className="size-3 animate-spin" />
                            ) : (
                              <XCircle className="size-3" />
                            )}
                            <span>Cancel</span>
                          </button>
                        )}
                        <Link
                          href={`/orders/${order.orderNumber || order.id}/track`}
                          className="px-3.5 py-1.5 rounded-xl bg-[#064e3b] text-[#d4af37] font-bold text-xs hover:bg-[#0a5c46] transition flex items-center gap-1 shadow-2xs border border-[#d4af37]/30"
                        >
                          <span>Track Live</span>
                          <ArrowRight className="size-3" />
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 2: Favorites */}
        {activeTab === "favorites" && (
          <div className="space-y-3">
            {favDishes.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-[#e6e2d8] shadow-2xs space-y-3">
                <div className="size-20 rounded-full bg-[#fbf9f4] grid place-items-center mx-auto text-3xl">
                  ❤️
                </div>
                <h3 className="font-extrabold text-base text-[#0d261e]">No favorite dishes yet</h3>
                <p className="text-xs text-[#52635c] max-w-xs mx-auto">
                  Bookmark dishes in the menu to quickly order them here anytime.
                </p>
                <Link
                  href="/menu"
                  className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-[#064e3b] text-[#d4af37] font-bold text-xs hover:bg-[#0a5c46] transition shadow-xs mt-2 border border-[#d4af37]/30"
                >
                  <span>Browse Menu</span>
                </Link>
              </div>
            ) : (
              favDishes.filter(Boolean).map((dish) => (
                <div
                  key={dish?.id || Math.random().toString()}
                  className="bg-white rounded-3xl p-4 border border-[#e6e2d8] shadow-2xs flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <img src={dish?.image || ""} alt={dish?.name || "Dish"} className="size-14 rounded-2xl object-cover" />
                    <div>
                      <h4 className="font-extrabold text-sm text-[#0d261e]">{dish?.name}</h4>
                      <p className="font-bold text-xs text-[#064e3b] mt-0.5">₹{dish?.price}</p>
                    </div>
                  </div>

                  <Link
                    href="/menu"
                    className="px-4 py-2 rounded-xl bg-[#064e3b] text-[#d4af37] font-bold text-xs hover:bg-[#0a5c46] transition shadow-xs border border-[#d4af37]/30"
                  >
                    Order
                  </Link>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: Saved Addresses */}
        {activeTab === "addresses" && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase text-[#52635c] flex items-center gap-1">
                  <MapPin className="size-4 text-[#d4af37]" /> Primary Delivery Address
                </span>
                <span className="text-[10px] bg-emerald-50 text-[#064e3b] border border-emerald-300 font-black px-2 py-0.5 rounded-md">
                  DEFAULT
                </span>
              </div>
              {profile?.exactAddress ? (
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-[#0d261e]">{profile.exactAddress}</p>
                  {profile.googleAddress && (
                    <p className="text-xs font-semibold text-[#064e3b]">
                      Google Area: {profile.googleAddress}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm font-extrabold text-[#0d261e]">
                  {profile?.address || "No saved address yet"}
                </p>
              )}
              <p className="text-xs text-[#52635c]">Phone: +91 {profile?.phone || "9876543210"}</p>
            </div>

            {profile && (
              <form
                onSubmit={handleSaveAddress}
                className="bg-white rounded-3xl p-5 sm:p-6 border border-[#e6e2d8] shadow-2xs space-y-4"
              >
                <div>
                  <h3 className="text-sm font-black text-[#0d261e]">Add / Update Delivery Address</h3>
                  <p className="text-[11px] text-[#52635c]">
                    Select your Google area suggestion and enter your exact doorstep location separately.
                  </p>
                </div>

                {addrNotice && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-bold ${
                      addrNotice.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-[#064e3b]"
                        : "bg-rose-50 border-rose-200 text-rose-800"
                    }`}
                  >
                    {addrNotice.text}
                  </div>
                )}

                <AddressModulesInput
                  googleAddress={addrGoogle}
                  exactAddress={addrExact}
                  onGoogleAddressChange={(val) => setAddrGoogle(val)}
                  onExactAddressChange={(val) => setAddrExact(val)}
                />

                <button
                  type="submit"
                  disabled={savingAddress}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#064e3b] text-[#d4af37] font-black text-xs uppercase tracking-wider hover:bg-[#0a5c46] transition shadow-xs border border-[#d4af37]/30 cursor-pointer disabled:opacity-50"
                >
                  {savingAddress ? "Saving..." : "Save Address"}
                </button>
              </form>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
