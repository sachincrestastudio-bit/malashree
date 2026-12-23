"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import {
  fetchGooglePlaceSuggestions,
  loadGoogleMapsSdk,
  type PlaceSuggestion,
} from "@/lib/googleMaps";
import { searchLocalPuneSuggestions } from "@/lib/geocoding";

interface AddressModulesInputProps {
  googleAddress: string;
  exactAddress: string;
  onGoogleAddressChange: (value: string, suggestion?: PlaceSuggestion) => void;
  onExactAddressChange: (value: string) => void;
  optionalPinAction?: React.ReactNode;
  exactRequired?: boolean;
}

/**
 * Dual-module address entry:
 * 1) Google Address module powered by fast suggestion autocomplete dropdown.
 * 2) Exact Address module saved verbatim locally/on order without any Google processing.
 */
export function AddressModulesInput({
  googleAddress,
  exactAddress,
  onGoogleAddressChange,
  onExactAddressChange,
  optionalPinAction,
  exactRequired = true,
}: AddressModulesInputProps) {
  const [query, setQuery] = useState(googleAddress);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const isFocusedRef = useRef(false);

  // Preload Google Maps SDK quietly so there is zero cold-start delay when typing
  useEffect(() => {
    loadGoogleMapsSdk().catch(() => {});
  }, []);

  // Only sync external profile hydration into input when user isn't actively typing
  useEffect(() => {
    if (!isFocusedRef.current && googleAddress !== query) {
      setQuery(googleAddress);
    }
  }, [googleAddress]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!dropdownOpen || trimmed.length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    // Immediate strict local matches (only if they match user's actual words)
    const instantHits = searchLocalPuneSuggestions(trimmed);
    setSuggestions(instantHits);

    const controller = new AbortController();
    let active = true;
    setLoading(true);

    const timer = setTimeout(async () => {
      try {
        const [apiRes, googleHits] = await Promise.all([
          fetch(`/api/places/suggest?q=${encodeURIComponent(trimmed)}`, {
            signal: controller.signal,
          })
            .then((r) => (r.ok ? r.json() : { suggestions: [] }))
            .catch(() => ({ suggestions: [] })),
          fetchGooglePlaceSuggestions(trimmed).catch(() => [] as PlaceSuggestion[]),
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
        if (active) setLoading(false);
      }
    }, 140);

    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, dropdownOpen]);

  const handleSelectSuggestion = (item: PlaceSuggestion) => {
    setDropdownOpen(false);
    setSuggestions([]);
    setQuery(item.description);
    onGoogleAddressChange(item.description, item);
  };

  return (
    <div className="space-y-4">
      {/* Module 1: Google Address Suggestion Selector */}
      <div className="p-4 rounded-2xl bg-[#fbf9f4] border border-[#e6e2d8] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-black uppercase tracking-wider text-[#0d261e] flex items-center gap-1.5">
            <Search className="size-3.5 text-[#064e3b]" />
            <span>1. Google Address (Select from Suggestion)</span>
          </label>
          <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-50 text-[#064e3b] border border-emerald-200">
            GOOGLE PLACES
          </span>
        </div>

        <div className="relative">
          <Search className="size-4 text-[#d4af37] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onFocus={() => {
              isFocusedRef.current = true;
              setDropdownOpen(true);
            }}
            onBlur={() => {
              isFocusedRef.current = false;
              setTimeout(() => setDropdownOpen(false), 180);
            }}
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              setDropdownOpen(true);
              if (!val.trim()) {
                onGoogleAddressChange("");
              }
            }}
            placeholder="Search area, society, road or landmark & choose from dropdown..."
            className="w-full h-12 sm:h-11 pl-10 pr-10 rounded-xl bg-white border border-[#e6e2d8] text-base sm:text-xs font-semibold text-[#0d261e] focus:outline-none focus:border-[#064e3b] transition"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSuggestions([]);
                setDropdownOpen(false);
                onGoogleAddressChange("");
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#0d261e] cursor-pointer"
              aria-label="Clear Google address suggestion"
            >
              <X className="size-4" />
            </button>
          )}

          {dropdownOpen && query.trim().length >= 2 && (loading || suggestions.length > 0) && (
            <div className="absolute left-0 right-0 z-30 mt-1.5 rounded-2xl border border-[#e6e2d8] bg-white shadow-xl overflow-hidden divide-y divide-gray-100 max-h-60 overflow-y-auto">
              {suggestions.length === 0 && loading ? (
                <div className="p-3 text-xs text-[#52635c] flex items-center gap-2">
                  <RefreshCw className="size-3.5 animate-spin text-[#064e3b]" />
                  <span>Loading suggestions...</span>
                </div>
              ) : (
                suggestions.map((item) => (
                  <button
                    key={`${item.placeId}-${item.description}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(item);
                    }}
                    onClick={() => handleSelectSuggestion(item)}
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
        </div>

        {googleAddress && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-emerald-200 text-[11px]">
            <span className="font-semibold text-[#064e3b] truncate">
              Selected: <b className="text-[#0d261e]">{googleAddress}</b>
            </span>
            {optionalPinAction}
          </div>
        )}
      </div>

      {/* Module 2: Exact Address (Direct Save — Never Sent to or Processed by Google) */}
      <div className="p-4 rounded-2xl bg-[#fbf9f4] border border-[#e6e2d8] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-black uppercase tracking-wider text-[#0d261e] flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-[#d4af37]" />
            <span>
              2. Exact Address (Your Words Only){exactRequired ? " *" : " (Optional)"}
            </span>
          </label>
          <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-50 text-[#0d261e] border border-[#d4af37]/50">
            SAVED AS-IS · NO GOOGLE
          </span>
        </div>

        <textarea
          rows={3}
          value={exactAddress}
          onChange={(e) => onExactAddressChange(e.target.value)}
          placeholder="Type exact Flat / House No., Wing, Floor, Building Name, Gali, or Landmark exactly as you want it saved..."
          className="w-full min-h-[116px] sm:min-h-[80px] px-4 py-3 rounded-xl bg-white border border-[#e6e2d8] text-base sm:text-xs font-semibold text-[#0d261e] leading-relaxed focus:outline-none focus:border-[#064e3b] transition resize-none"
        />

        <p className="text-[11px] text-[#52635c]">
          Saved exactly as you type it — this field is never sent to or altered by Google Maps API.
        </p>
      </div>
    </div>
  );
}
