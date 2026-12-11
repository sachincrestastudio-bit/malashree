"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Search,
  Plus,
  Minus,
  Star,
  Clock,
  ArrowRight,
  X,
  MapPin,
  UtensilsCrossed,
} from "lucide-react";
import { Header } from "@/components/Header";
import { useStore } from "@/lib/store";
import { getKitchenMenu, searchKitchenMenu } from "@/actions/menu";
import { syncCartWithServer } from "@/actions/cart";

export interface MenuItemData {
  id: string;
  name: string;
  desc?: string;
  price: number;
  category: string;
  tag?: string;
  rating?: number;
  veg?: boolean;
  time?: string;
  image?: string;
}

interface MenuClientProps {
  initialDishes: MenuItemData[];
  initialKitchenName?: string;
  initialKitchenArea?: string;
}

export default function MenuClient({
  initialDishes,
  initialKitchenName = "Malashree Pure Veg",
  initialKitchenArea = "Pune",
}: MenuClientProps) {
  const branchId = useStore((s) => s.branchId);
  const cart = useStore((s) => s.cart);
  const addToCart = useStore((s) => s.addToCart);
  const removeFromCart = useStore((s) => s.removeFromCart);
  const setQty = useStore((s) => s.setQty);
  const userLocation = useStore((s) => s.userLocation);
  const setCartTotals = useStore((s) => s.setCartTotals);

  const [dbDishes, setDbDishes] = useState<MenuItemData[]>(initialDishes);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [visibleDishLimit, setVisibleDishLimit] = useState(32);
  const initialBranchRef = useRef(branchId);

  // Only re-fetch from server when the user actually switches branch (or if SSR passed empty dishes)
  useEffect(() => {
    if (initialDishes.length > 0 && branchId === initialBranchRef.current) {
      return;
    }
    initialBranchRef.current = branchId;

    let mounted = true;
    const loadDishes = async () => {
      setLoading(true);
      try {
        const data = await getKitchenMenu(branchId);
        if (mounted && data && data.length > 0) {
          setDbDishes(data);
        }
      } catch (err) {
        console.error("Menu fetch notice:", err);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    loadDishes();
    return () => {
      mounted = false;
    };
  }, [branchId, initialDishes.length]);

  // Sync cart totals with server
  useEffect(() => {
    let mounted = true;
    const fetchTotals = async () => {
      if (cart.length > 0) {
        try {
          const res = await syncCartWithServer(cart);
          if (mounted && res && res.totals) {
            setCartTotals(res.totals);
          }
        } catch (e) {
          console.error("Cart sync notice:", e);
        }
      }
    };
    const timer = setTimeout(fetchTotals, 300);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [cart, setCartTotals]);

  // Categories list
  const categories = useMemo(() => {
    const set = new Set<string>();
    dbDishes.forEach((d) => {
      if (d.category) set.add(d.category);
    });
    return ["All", ...Array.from(set)];
  }, [dbDishes]);

  // Filtered dishes
  const filteredDishes = useMemo(() => {
    return dbDishes.filter((d) => {
      const matchCat =
        selectedCategory === "All" ||
        d.category.toLowerCase().trim() === selectedCategory.toLowerCase().trim();
      const matchSearch =
        !search.trim() ||
        d.name.toLowerCase().includes(search.toLowerCase()) ||
        (d.desc && d.desc.toLowerCase().includes(search.toLowerCase())) ||
        d.category.toLowerCase().includes(search.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [dbDishes, selectedCategory, search]);

  // Group dishes by category if "All" is selected (capped initially on "All" for fast mobile paint)
  const dishesToGroup = useMemo(() => {
    if (selectedCategory !== "All" || search.trim()) {
      return filteredDishes;
    }
    return filteredDishes.slice(0, visibleDishLimit);
  }, [filteredDishes, selectedCategory, search, visibleDishLimit]);

  const displayedGroups = useMemo(() => {
    if (selectedCategory !== "All") {
      return [{ categoryName: selectedCategory, items: dishesToGroup }];
    }

    const groups: { categoryName: string; items: MenuItemData[] }[] = [];
    const categoryMap = new Map<string, MenuItemData[]>();

    for (const d of dishesToGroup) {
      const cat = d.category || "Main Course";
      if (!categoryMap.has(cat)) {
        categoryMap.set(cat, []);
      }
      categoryMap.get(cat)!.push(d);
    }

    for (const [categoryName, items] of categoryMap.entries()) {
      groups.push({ categoryName, items });
    }

    return groups;
  }, [dishesToGroup, selectedCategory]);

  const hiddenDishCount = Math.max(0, filteredDishes.length - dishesToGroup.length);

  const cartCount = cart.reduce((sum, i) => sum + i.qty, 0);
  const cartTotal = cart.reduce((sum, i) => {
    const dish = dbDishes.find((d) => d.id === i.dishId);
    return sum + (dish?.price || 0) * i.qty;
  }, 0);

  return (
    <div className="min-h-screen bg-[#fbf9f4] text-[#0d261e] font-sans antialiased pb-32">
      <Header />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6 animate-page-enter">
        {/* Restaurant Cover & Info Masthead */}
        <section className="bg-white rounded-3xl p-6 border border-[#e6e2d8] shadow-2xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-start sm:items-center gap-4">
              <img
                src="https://images.unsplash.com/photo-1567337710282-00832b415979?auto=format&fit=crop&w=600&q=80"
                alt="Malashree Pure Veg"
                className="size-20 sm:size-24 rounded-2xl object-cover shadow-2xs shrink-0"
              />
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-black text-[#0d261e] tracking-tight">
                    Malashree Pure Veg
                  </h1>
                  <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 text-[#064e3b] border border-emerald-300 font-extrabold text-xs">
                    100% Pure Veg
                  </span>
                </div>
                <p className="text-xs text-[#52635c] mt-1 font-medium">
                  Authentic Royal Thalis, Chole Bhature, Biryani, Curries & Desserts
                </p>
                <p className="text-xs text-[#52635c] mt-0.5 flex items-center gap-1">
                  <MapPin className="size-3.5 text-[#d4af37]" />
                  <span>Auto-routed from closest kitchen: <b>{userLocation?.kitchenName || initialKitchenName}</b> ({userLocation?.label || initialKitchenArea})</span>
                </p>

                <div className="flex flex-wrap items-center gap-4 mt-3 text-xs text-[#52635c] font-medium">
                  <span className="px-2 py-0.5 rounded-md bg-[#064e3b] text-[#d4af37] font-black flex items-center gap-1">
                    4.8 <Star className="size-3 fill-[#d4af37]" />
                  </span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Clock className="size-3.5 text-[#52635c]" />
                    {userLocation?.etaMin || 22} mins delivery
                  </span>
                  <span>•</span>
                  <span className="text-[#064e3b] font-bold">
                    60% OFF up to ₹120 (Code: ROYAL60)
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Search Input */}
          <div className="mt-5 pt-4 border-t border-[#e6e2d8]">
            <div className="relative">
              <Search className="absolute left-4 top-3.5 size-4 text-[#d4af37]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search across all pure veg dishes (e.g. thali, chole bhature, biryani, paneer, naan)..."
                className="w-full h-11 pl-11 pr-4 bg-[#fbf9f4] rounded-xl border border-[#e6e2d8] text-xs text-[#0d261e] placeholder:text-[#52635c] focus:outline-none focus:border-[#064e3b] focus:bg-white transition"
              />
              {search && (
                <button onClick={() => setSearch("")} className="absolute right-3.5 top-3.5 text-gray-400">
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Mobile Horizontal Category Bar (hidden on lg+) */}
        <section className="lg:hidden sticky top-16 z-30 bg-[#fbf9f4]/95 backdrop-blur-md py-2 -mx-4 px-4 sm:-mx-6 sm:px-6">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {categories.map((cat) => {
              const count =
                cat === "All"
                  ? dbDishes.length
                  : dbDishes.filter((d) => d.category.toLowerCase().trim() === cat.toLowerCase().trim()).length;
              const isSelected = selectedCategory === cat;

              return (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`press-scale px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap cursor-pointer flex items-center gap-1.5 shadow-2xs ${
                    isSelected
                      ? "bg-[#064e3b] text-[#d4af37] shadow-xs border border-[#d4af37]/30"
                      : "bg-white text-[#52635c] border border-[#e6e2d8] hover:border-[#d4af37]"
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                      isSelected ? "bg-[#d4af37] text-[#064e3b]" : "bg-gray-100 text-[#52635c]"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Main Content: 2-Column Grid on Laptop/Desktop */}
        <div className="lg:grid lg:grid-cols-12 lg:gap-8 lg:items-start">
          {/* Left Sticky Sidebar: Category List (Desktop/Laptop) */}
          <aside className="hidden lg:block lg:col-span-3 lg:sticky lg:top-24 space-y-3">
            <div className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs space-y-2">
              <h3 className="font-extrabold text-xs text-[#0d261e] uppercase tracking-wider px-3 pb-2 border-b border-gray-100 flex items-center gap-2">
                <UtensilsCrossed className="size-4 text-[#064e3b]" />
                Menu Categories
              </h3>

              <div className="space-y-1 pt-1">
                {categories.map((cat) => {
                  const count =
                    cat === "All"
                      ? dbDishes.length
                      : dbDishes.filter((d) => d.category.toLowerCase().trim() === cat.toLowerCase().trim()).length;
                  const isSelected = selectedCategory === cat;

                  return (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`w-full px-3.5 py-2.5 rounded-2xl text-xs font-bold transition flex items-center justify-between cursor-pointer ${
                        isSelected
                          ? "bg-[#064e3b] text-[#d4af37] shadow-xs font-extrabold"
                          : "text-[#52635c] hover:bg-gray-50 hover:text-[#0d261e]"
                      }`}
                    >
                      <span className="truncate">{cat}</span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                          isSelected ? "bg-[#d4af37] text-[#064e3b]" : "bg-gray-100 text-[#52635c]"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Auto Dispatch Kitchen Info */}
            <div className="bg-white rounded-3xl p-5 border border-[#e6e2d8] shadow-2xs space-y-2.5">
              <h4 className="font-bold text-xs text-[#0d261e] uppercase tracking-wider flex items-center gap-1.5">
                <MapPin className="size-3.5 text-[#d4af37]" />
                Hyperlocal Dispatch
              </h4>
              <p className="text-xs font-semibold text-[#0d261e]">
                {userLocation?.kitchenName || initialKitchenName}
              </p>
              <p className="text-[11px] text-[#52635c]">
                Automatically routed based on your location for fastest delivery.
              </p>
            </div>
          </aside>

          {/* Right Main Column: Dish Cards Feed */}
          <section className="lg:col-span-9 space-y-8">
            {displayedGroups.map((group) => (
              <div key={group.categoryName} className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-[#e6e2d8]">
                  <h3 className="text-base sm:text-lg font-black text-[#0d261e] tracking-tight flex items-center gap-2">
                    <span>{group.categoryName}</span>
                    <span className="text-xs font-bold text-[#52635c] bg-gray-100 px-2 py-0.5 rounded-full">
                      {group.items.length}
                    </span>
                  </h3>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
                  {group.items.map((dish) => {
                    const inCart = cart.find((c) => c.dishId === dish.id);
                    const qty = inCart?.qty || 0;

                    return (
                      <div
                        key={dish.id}
                        className="dish-card-opt hover-lift bg-white rounded-2xl sm:rounded-3xl p-2.5 sm:p-4 border border-[#e6e2d8] shadow-2xs flex flex-col justify-between hover:border-[#d4af37] group hover:shadow-md"
                      >
                        {/* Photo Container */}
                        <div className="relative w-full aspect-4/3 rounded-xl sm:rounded-2xl overflow-hidden bg-gray-100 mb-2 sm:mb-3">
                          <img
                            src={dish.image}
                            alt={dish.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                            loading="lazy"
                            decoding="async"
                          />

                          {/* Pure Veg Badge Overlay */}
                          <div className="absolute top-2 left-2 bg-white/90 backdrop-blur-xs p-1 rounded-md shadow-xs flex items-center justify-center">
                            <div className="size-3 rounded-xs border border-[#064e3b] grid place-items-center">
                              <div className="size-1.5 rounded-full bg-[#064e3b]" />
                            </div>
                          </div>

                          {/* Rating Badge Overlay */}
                          <div className="absolute top-2 right-2 bg-white/95 backdrop-blur-xs px-1.5 py-0.5 rounded-md shadow-xs flex items-center gap-0.5">
                            <span className="text-[10px] sm:text-xs font-black text-[#0d261e]">
                              {dish.rating || 4.8}
                            </span>
                            <Star className="size-2.5 sm:size-3 fill-[#d4af37] text-[#d4af37]" />
                          </div>

                          {/* Overlapping ADD / Counter Button */}
                          <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-[86%] max-w-28 sm:max-w-32 z-10">
                            {qty === 0 ? (
                              <button
                                onClick={() =>
                                  addToCart(dish.id, {
                                    name: dish.name,
                                    price: dish.price,
                                    image: dish.image,
                                    veg: dish.veg,
                                  })
                                }
                                className="press-scale w-full h-7 sm:h-8.5 bg-white border border-[#064e3b] text-[#064e3b] rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wider shadow-md hover:bg-[#064e3b] hover:text-[#d4af37] flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <span>ADD</span>
                                <Plus className="size-3 stroke-[3]" />
                              </button>
                            ) : (
                              <div className="animate-badge-pop w-full h-7 sm:h-8.5 bg-[#064e3b] text-[#d4af37] rounded-xl flex items-center justify-between px-2 shadow-md">
                                <button
                                  onClick={() => removeFromCart(dish.id)}
                                  className="p-1 hover:bg-black/20 rounded cursor-pointer text-[#d4af37]"
                                >
                                  <Minus className="size-3 stroke-[3]" />
                                </button>
                                <span className="text-xs font-black text-white">{qty}</span>
                                <button
                                  onClick={() => setQty(dish.id, qty + 1)}
                                  className="p-1 hover:bg-black/20 rounded cursor-pointer text-[#d4af37]"
                                >
                                  <Plus className="size-3 stroke-[3]" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Content Under Photo */}
                        <div className="flex-1 flex flex-col justify-between pt-1 sm:pt-2">
                          <div>
                            <h4 className="font-extrabold text-xs sm:text-sm text-[#0d261e] leading-snug line-clamp-2 group-hover:text-[#064e3b] transition min-h-[2rem]">
                              {dish.name}
                            </h4>
                            {dish.desc && (
                              <p className="hidden sm:block text-[11px] text-[#52635c] mt-1 line-clamp-1 leading-relaxed font-normal">
                                {dish.desc}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center justify-between mt-2 pt-1">
                            <span className="font-black text-xs sm:text-sm text-[#064e3b]">
                              ₹{dish.price}
                            </span>
                            <span className="text-[10px] font-semibold text-[#52635c]">
                              {dish.time || "25m"}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {hiddenDishCount > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  onClick={() => setVisibleDishLimit((n) => n + 40)}
                  className="px-6 py-3 rounded-2xl bg-white border border-[#064e3b] text-[#064e3b] font-black text-xs uppercase tracking-wider hover:bg-[#064e3b] hover:text-[#d4af37] transition shadow-2xs cursor-pointer"
                >
                  Load More Dishes ({hiddenDishCount} remaining)
                </button>
                <button
                  onClick={() => setVisibleDishLimit(filteredDishes.length)}
                  className="px-6 py-3 rounded-2xl bg-[#064e3b] text-[#d4af37] font-black text-xs uppercase tracking-wider hover:bg-[#0a5c46] transition shadow-xs border border-[#d4af37]/30 cursor-pointer"
                >
                  Show All {filteredDishes.length} Dishes
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Floating View Cart Bar */}
      {cartCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-lg">
          <Link
            href="/cart"
            className="w-full h-14 bg-[#064e3b] text-white rounded-2xl px-5 flex items-center justify-between shadow-2xl hover:bg-[#0a5c46] transition border border-[#d4af37]/40"
          >
            <div className="flex flex-col">
              <span className="text-xs font-bold uppercase tracking-wider text-[#d4af37]">
                {cartCount} item{cartCount > 1 ? "s" : ""} added
              </span>
              <span className="text-base font-black">₹{cartTotal.toFixed(2)} plus taxes</span>
            </div>
            <div className="flex items-center gap-2 font-black text-xs uppercase tracking-wider text-[#d4af37]">
              <span>View Cart</span>
              <ArrowRight className="size-4" />
            </div>
          </Link>
        </div>
      )}
    </div>
  );
}
