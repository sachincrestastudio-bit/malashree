"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { getBranch, findDish } from "@/lib/data";
import {
  MapPin,
  ShoppingBag,
  User,
  ChevronDown,
  Search,
  UtensilsCrossed,
  Store,
  Clock,
  Sparkles,
} from "lucide-react";
import { useMemo, useEffect, useState } from "react";
import { requestGPSLocation } from "@/services/client/LocationService";
import { reverseGeocodeWithGoogle } from "@/lib/googleMaps";
import {
  findNearestKitchenAndAssign,
  getAssignedKitchenDetails,
  matchAddressToKitchen,
  resolveAreaLabelFromGps,
} from "@/actions/kitchen";
import { LocationModal } from "@/components/LocationModal";

export function Header() {
  const router = useRouter();
  const branchId = useStore((s) => s.branchId);
  const resolveLocation = useStore((s) => s.resolveLocation);
  const userLocation = useStore((s) => s.userLocation);
  const setUserLocation = useStore((s) => s.setUserLocation);
  const locationResolved = useStore((s) => s.locationResolved);
  const cart = useStore((s) => s.cart);
  const profile = useStore((s) => s.profile);
  const branch = getBranch(branchId);
  const path = usePathname();

  const kitchenMenu = useStore((s) => s.kitchenMenu) || [];
  const cartTotals = useStore((s) => s.cartTotals);

  const [showLocationModal, setShowLocationModal] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  useEffect(() => {
    setPendingPath(null);
  }, [path]);

  // Auto-detect nearest branch on initial load if not yet resolved
  useEffect(() => {
    if (path !== "/checkout" && !locationResolved && typeof window !== "undefined") {
      let active = true;
      const applyMatch = (res: any, lat: number, lng: number, labelFallback?: string) => {
        if (!active || !res?.success || !res?.nearestKitchen) return;
        const nk = res.nearestKitchen;
        const targetCode = nk.code || nk.id;
        const prevBranch = useStore.getState().branchId;
        resolveLocation(targetCode);
        setUserLocation({
          lat,
          lng,
          distanceKm: nk.distanceKm,
          etaMin: nk.etaMin,
          kitchenName: nk.name,
          kitchenId: nk.id,
          branchCode: nk.code,
          isOutsideDeliveryArea: Boolean(res.isOutsideDeliveryArea),
          label: labelFallback || nk.area || "Pune",
        });
        if (prevBranch !== targetCode) {
          router.refresh();
        }
      };

      requestGPSLocation()
        .then(async (coords) => {
          if (!active) return;
          const [res, googleLabel] = await Promise.all([
            findNearestKitchenAndAssign(coords.latitude, coords.longitude),
            reverseGeocodeWithGoogle(coords.latitude, coords.longitude),
          ]);
          const areaLabel =
            googleLabel || (await resolveAreaLabelFromGps(coords.latitude, coords.longitude));
          applyMatch(res, coords.latitude, coords.longitude, areaLabel || res?.nearestKitchen?.area);
        })
        .catch(async () => {
          if (!active) return;
          // If GPS denied, try matching user's saved profile address before defaulting to Pimple Saudagar
          const savedAddr = useStore.getState().profile?.address;
          if (savedAddr && savedAddr.trim()) {
            const addrRes: any = await matchAddressToKitchen(savedAddr);
            if (addrRes?.success && addrRes?.nearestKitchen) {
              applyMatch(
                addrRes,
                addrRes.resolvedLat || addrRes.nearestKitchen.latitude,
                addrRes.resolvedLng || addrRes.nearestKitchen.longitude,
                addrRes.resolvedLabel || savedAddr
              );
              return;
            }
          }
          const fallbackRes = await findNearestKitchenAndAssign(18.5989, 73.7978);
          applyMatch(fallbackRes, 18.5989, 73.7978, fallbackRes?.nearestKitchen?.area);
        });
      return () => {
        active = false;
      };
    }
  }, [path, locationResolved, resolveLocation, setUserLocation, router]);

  // Ensure cached browser branchId/kitchenName is still open; auto-switch if temporarily closed
  useEffect(() => {
    if (!locationResolved || typeof window === "undefined") return;
    let active = true;
    getAssignedKitchenDetails(branchId).then((details: any) => {
      if (!active || !details?.code) return;
      const curLoc = useStore.getState().userLocation;
      if (details.code !== branchId || (curLoc?.kitchenName && curLoc.kitchenName !== details.name)) {
        resolveLocation(details.code);
        if (curLoc) {
          setUserLocation({
            ...curLoc,
            kitchenName: details.name,
            kitchenId: details._id,
            branchCode: details.code,
          });
        }
        router.refresh();
      }
    });
    return () => {
      active = false;
    };
  }, [locationResolved, branchId, resolveLocation, setUserLocation, router]);

  const cartCount = useMemo(() => cart.reduce((n, c) => n + c.qty, 0), [cart]);

  const cartTotal = useMemo(() => {
    if (cartCount === 0) return 0;
    if (cartTotals?.grandTotal) return cartTotals.grandTotal;
    return cart.reduce((total, c) => {
      const dish =
        (kitchenMenu || []).find((d) => d.id === c.dishId) ||
        branch.menu.find((d) => d.id === c.dishId) ||
        findDish(c.dishId);
      return total + (dish?.price || 0) * c.qty;
    }, 0);
  }, [cart, cartCount, kitchenMenu, branch.menu, cartTotals]);

  const userInitials = useMemo(() => {
    if (!profile?.name) return "";
    return profile.name
      .trim()
      .split(/\s+/)
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  }, [profile]);

  const navLinks = [
    { href: "/", label: "Home" },
    { href: "/menu", label: "Menu" },
    { href: "/cart", label: "Cart" },
    { href: "/profile", label: "Profile" },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 bg-[#fbf9f4]/95 backdrop-blur-md border-b border-[#e6e2d8] shadow-2xs">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-3 sm:gap-4 lg:gap-8">
          {/* Left: Brand Logo & Desktop Location */}
          <div className="flex items-center gap-4 sm:gap-6 min-w-0">
            <Link href="/" className="shrink-0 flex flex-col leading-none group">
              <span className="text-2xl sm:text-3xl font-black italic tracking-tighter text-[#064e3b] group-hover:text-[#0a5c46] transition">
                Malashree
              </span>
              <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-[0.25em] text-[#d4af37] -mt-0.5">
                Pure Veg
              </span>
            </Link>

            {/* Desktop / Tablet Auto Delivery Location Badge */}
            <button
              onClick={() => setShowLocationModal(true)}
              className="press-scale hidden sm:flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white border border-[#e6e2d8] hover:border-[#d4af37] text-xs font-semibold text-[#0d261e] min-w-0 shadow-2xs group cursor-pointer text-left"
            >
              <MapPin className="size-4 text-[#d4af37] shrink-0 group-hover:scale-110 transition" />
              <div className="flex flex-col text-left leading-tight min-w-0">
                <span className="font-extrabold text-[11px] text-[#0d261e] flex items-center gap-1 truncate">
                  <span className="truncate">{userLocation?.label || profile?.address || "Pune"}</span>
                  <ChevronDown className="size-3 shrink-0 text-[#52635c] group-hover:text-[#064e3b] transition" />
                </span>
                <span className="text-[10px] text-[#52635c] truncate max-w-[160px] md:max-w-[200px]">
                  {userLocation?.kitchenName
                    ? `${userLocation.kitchenName} (${userLocation.distanceKm || 1.2} km)`
                    : "Auto-routing nearest branch..."}
                </span>
              </div>
            </button>
          </div>

          {/* Center: Desktop Navigation Links + Search Bar */}
          <div className="hidden lg:flex items-center gap-6 flex-1 max-w-2xl justify-center">
            {/* Navigation Links */}
            <nav className="flex items-center gap-1 bg-white/70 p-1 rounded-2xl border border-[#e6e2d8]">
              {navLinks.map((link) => {
                const currentPath = pendingPath ?? path;
                const active = currentPath === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    prefetch={true}
                    onClick={() => {
                      if (link.href !== path) setPendingPath(link.href);
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all duration-150 ${
                      active
                        ? "bg-[#064e3b] text-[#d4af37] shadow-xs"
                        : "text-[#52635c] hover:text-[#0d261e] hover:bg-gray-50"
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>

            {/* Search Bar Link */}
            <div className="flex-1 max-w-sm">
              <Link
                href="/menu"
                className="flex items-center gap-3 px-4 h-10 rounded-xl bg-white border border-[#e6e2d8] text-[#52635c] text-xs hover:border-[#d4af37] transition shadow-2xs w-full"
              >
                <Search className="size-4 text-[#d4af37]" />
                <span className="truncate">Search dishes, thalis, biryani...</span>
              </Link>
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Pure Veg Badge */}
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-300 text-[11px] font-bold text-[#064e3b]">
              <div className="size-3 rounded-sm border border-[#064e3b] grid place-items-center">
                <div className="size-1.5 rounded-full bg-[#064e3b]" />
              </div>
              <span>100% Pure Veg</span>
            </div>

            {/* Branch Admin / Admin Link */}
            {profile?.role === "kitchen_manager" && (
              <Link
                href="/kitchen/dashboard"
                className="hidden md:flex items-center gap-1.5 px-3 h-10 rounded-xl bg-[#064e3b] text-[#d4af37] text-xs font-black uppercase tracking-wider border border-[#d4af37]/40 hover:bg-[#0a5c46] transition shadow-2xs"
                title="Open Branch Admin Dashboard"
              >
                <Store className="size-3.5" />
                <span>Branch Admin</span>
              </Link>
            )}
            {profile?.role === "admin" && (
              <Link
                href="/admin/dashboard"
                className="hidden md:flex items-center gap-1.5 px-3 h-10 rounded-xl bg-[#064e3b] text-[#d4af37] text-xs font-black uppercase tracking-wider border border-[#d4af37]/40 hover:bg-[#0a5c46] transition shadow-2xs"
                title="Open Super Admin Portal"
              >
                <Sparkles className="size-3.5" />
                <span>Admin</span>
              </Link>
            )}

            {/* Cart Button */}
            <Link
              href="/cart"
              className="press-scale flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 h-10 rounded-xl bg-[#064e3b] text-[#d4af37] hover:bg-[#0a5c46] text-xs font-bold shadow-xs border border-[#d4af37]/30"
            >
              <ShoppingBag className="size-4" />
              {cartCount > 0 ? (
                <>
                  <span className="text-white font-extrabold">₹{cartTotal.toFixed(2)}</span>
                  <span
                    key={cartCount}
                    className="animate-badge-pop size-4.5 rounded-full bg-[#d4af37] text-[#064e3b] text-[10px] font-black grid place-items-center"
                  >
                    {cartCount}
                  </span>
                </>
              ) : (
                <span className="text-white font-bold">Cart</span>
              )}
            </Link>

            {/* Profile / Account Button */}
            <Link
              href="/profile"
              className="size-10 rounded-xl bg-white hover:bg-gray-50 border border-[#e6e2d8] transition grid place-items-center text-xs font-bold text-[#064e3b] shadow-2xs"
              title="Profile"
            >
              {userInitials ? (
                <span className="text-[#064e3b] font-black">{userInitials}</span>
              ) : (
                <User className="size-4.5 text-[#52635c]" />
              )}
            </Link>
          </div>
        </div>

        {/* Mobile Delivery Location Bar */}
        <div className="sm:hidden px-4 pb-2.5">
          <button
            onClick={() => setShowLocationModal(true)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-[#e6e2d8] active:border-[#d4af37] transition shadow-2xs cursor-pointer text-left"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <MapPin className="size-4 text-[#d4af37] shrink-0" />
              <div className="flex flex-col text-left leading-tight min-w-0">
                <span className="font-extrabold text-[11px] text-[#0d261e] truncate">
                  {userLocation?.label || profile?.address || "Pune"}
                </span>
                <span className="text-[10px] text-[#52635c] truncate">
                  {userLocation?.kitchenName
                    ? `${userLocation.kitchenName} (${userLocation.distanceKm || 1.2} km)`
                    : "Tap to set delivery location"}
                </span>
              </div>
            </div>
            <ChevronDown className="size-4 text-[#52635c] shrink-0" />
          </button>
        </div>
      </header>

      {/* Location Detection Modal */}
      <LocationModal
        isOpen={showLocationModal}
        onClose={() => setShowLocationModal(false)}
      />
    </>
  );
}
