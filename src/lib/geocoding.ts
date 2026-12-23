// Shared Pune & PCMC locality, pincode, and coordinate utilities

export const PUNE_LOCALITY_INDEX: Array<{
  keywords: string[];
  lat: number;
  lng: number;
  label: string;
  pincode: string;
}> = [
  { keywords: ["pimple saudagar", "kunal icon", "shivar chowk", "kokane chowk", "411027"], lat: 18.5989, lng: 73.7978, label: "Pimple Saudagar, Pune", pincode: "411027" },
  { keywords: ["pimple gurav", "kate puram", "411061"], lat: 18.5875, lng: 73.8135, label: "Pimple Gurav, Pune", pincode: "411061" },
  { keywords: ["pimple nilakh", "vishal nagar"], lat: 18.5795, lng: 73.7885, label: "Pimple Nilakh, Pune", pincode: "411027" },
  { keywords: ["rahatani", "shivar garden"], lat: 18.6062, lng: 73.7888, label: "Rahatani, Pune", pincode: "411017" },
  { keywords: ["sangvi", "old sangvi", "new sangvi", "pwd ground", "fame tapovan"], lat: 18.5815, lng: 73.8175, label: "Sangvi, Pune", pincode: "411027" },
  { keywords: ["aundh", "dp road", "medipoint", "parihar chowk", "bremen chowk", "westend", "411007"], lat: 18.5580, lng: 73.8075, label: "Aundh, Pune", pincode: "411007" },
  { keywords: ["chinchwad station", "elpro", "station road chinchwad", "411019"], lat: 18.6275, lng: 73.7997, label: "Chinchwad Station, Pune", pincode: "411019" },
  { keywords: ["chinchwad gaon", "thergaon", "chapekar chowk", "411033"], lat: 18.6350, lng: 73.7850, label: "Chinchwad Gaon, Pune", pincode: "411033" },
  { keywords: ["chinchwad", "pcmc"], lat: 18.6298, lng: 73.7950, label: "Chinchwad, Pune", pincode: "411019" },
  { keywords: ["kalewadi", "vijayanagar", "kalewadi phata", "411017"], lat: 18.6080, lng: 73.7890, label: "Kalewadi, Pune", pincode: "411017" },
  { keywords: ["wakad", "dange chowk", "bhumkar chowk", "datta mandir", "411057"], lat: 18.5985, lng: 73.7667, label: "Wakad, Pune", pincode: "411057" },
  { keywords: ["hinjewadi", "hinjawadi", "rajiv gandhi infotech", "phase 1", "phase 2", "phase 3"], lat: 18.5913, lng: 73.7389, label: "Hinjewadi, Pune", pincode: "411057" },
  { keywords: ["baner", "pancard club", "balewadi high street", "411045"], lat: 18.5590, lng: 73.7868, label: "Baner, Pune", pincode: "411045" },
  { keywords: ["balewadi", "mitcon"], lat: 18.5762, lng: 73.7798, label: "Balewadi, Pune", pincode: "411045" },
  { keywords: ["pashan", "sus road", "sutarwadi", "411021"], lat: 18.5416, lng: 73.7924, label: "Pashan, Pune", pincode: "411021" },
  { keywords: ["pimpri", "sant tukaram nagar", "nehru nagar", "411018", "411017 pimpri"], lat: 18.6163301, lng: 73.8008911, label: "Pimpri, Pune", pincode: "411017" },
  { keywords: ["akurdi", "nigdi", "pradhikaran", "ravet", "411044"], lat: 18.6480, lng: 73.7550, label: "Ravet / Nigdi, Pune", pincode: "411044" },
  { keywords: ["punawale", "tathawade"], lat: 18.6250, lng: 73.7450, label: "Punawale / Tathawade, Pune", pincode: "411033" },
  { keywords: ["dapodi", "kasarwadi", "phugewadi", "411012"], lat: 18.5870, lng: 73.8310, label: "Dapodi / Kasarwadi, Pune", pincode: "411012" },
  { keywords: ["bhosari", "indrayani nagar", "411026"], lat: 18.6288, lng: 73.8482, label: "Bhosari, Pune", pincode: "411026" },
  { keywords: ["bopodi", "khadki", "411020"], lat: 18.5664, lng: 73.8325, label: "Bopodi / Khadki, Pune", pincode: "411020" },
  { keywords: ["shivajinagar", "deccan", "fc road", "jm road", "411004", "411005"], lat: 18.5308, lng: 73.8475, label: "Shivajinagar, Pune", pincode: "411004" },
  { keywords: ["kothrud", "karve nagar", "paud road", "411038"], lat: 18.5074, lng: 73.8077, label: "Kothrud, Pune", pincode: "411038" },
];

export const KITCHEN_PINCODE_MAP: Record<string, string> = {
  "pimple-saudagar": "411027",
  "sangvi": "411027",
  "pimpri": "411017",
  "chinchwad-station": "411019",
  "chinchwad-gaon": "411033",
  "kalewadi": "411017",
};

export function extractPincode(text?: string | null, branchCode?: string | null): string {
  const match = (text || "").match(/\b(\d{6})\b/);
  if (match) return match[1];

  const normalized = (text || "").toLowerCase();
  for (const loc of PUNE_LOCALITY_INDEX) {
    if (loc.keywords.some((kw) => normalized.includes(kw))) {
      return loc.pincode;
    }
  }

  if (branchCode && KITCHEN_PINCODE_MAP[branchCode.toLowerCase()]) {
    return KITCHEN_PINCODE_MAP[branchCode.toLowerCase()];
  }

  return "411027";
}

export function resolveLocalityCoords(text?: string | null): {
  lat: number;
  lng: number;
  label: string;
  pincode: string;
} | null {
  const normalized = (text || "").trim().toLowerCase();
  if (!normalized) return null;

  let best: (typeof PUNE_LOCALITY_INDEX)[number] | null = null;
  let bestLen = 0;

  for (const loc of PUNE_LOCALITY_INDEX) {
    for (const kw of loc.keywords) {
      if (normalized.includes(kw) && kw.length > bestLen) {
        best = loc;
        bestLen = kw.length;
      }
    }
  }

  return best
    ? { lat: best.lat, lng: best.lng, label: best.label, pincode: best.pincode }
    : null;
}

export async function geocodePuneAddress(query: string): Promise<{
  lat: number;
  lng: number;
  label: string;
} | null> {
  const cleanQuery = (query || "").trim();
  if (!cleanQuery) return null;

  const localHit = resolveLocalityCoords(cleanQuery);
  if (localHit) {
    return { lat: localHit.lat, lng: localHit.lng, label: localHit.label };
  }

  try {
    const normalized = cleanQuery.toLowerCase();
    const q =
      normalized.includes("pune") || normalized.includes("pimpri")
        ? cleanQuery
        : `${cleanQuery}, Pune, Maharashtra, India`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&viewbox=73.65,18.75,74.05,18.40&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "MalashreePureVegStorefront/1.0" },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.ok) {
      const hits = await res.json();
      if (Array.isArray(hits) && hits.length > 0) {
        const lat = parseFloat(hits[0].lat);
        const lng = parseFloat(hits[0].lon);
        if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
          const shortDisplay =
            String(hits[0].display_name || cleanQuery)
              .split(",")
              .slice(0, 2)
              .join(",")
              .trim() || cleanQuery;
          return { lat, lng, label: shortDisplay };
        }
      }
    }
  } catch (err) {
    console.warn("Nominatim geocode notice:", err);
  }

  return null;
}

/**
 * Reverse-geocodes exact GPS coordinates to a concise display label (neighbourhood/road)
 * without altering the coordinates themselves.
 */
export async function reverseGeocodeCoords(lat: number, lng: number): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&zoom=18`;

    const res = await fetch(url, {
      headers: { "User-Agent": "MalashreePureVegStorefront/1.0" },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};
      const parts = [
        addr.road || addr.neighbourhood || addr.residential,
        addr.suburb || addr.city_district || addr.town || addr.village,
      ].filter(Boolean);
      if (parts.length > 0) {
        return parts.join(", ");
      }
      if (data?.display_name) {
        return String(data.display_name).split(",").slice(0, 2).join(",").trim();
      }
    }
  } catch {
    // Ignore reverse geocoding failures so GPS lock stays non-blocking
  }

  return null;
}

/**
 * Provides local Pune/PCMC + Nominatim autocomplete suggestions when Google Places API
 * is unavailable on the current host or lacks Places API access.
 */
export async function searchPuneSuggestions(query: string): Promise<
  Array<{
    placeId: string;
    mainText: string;
    secondaryText: string;
    description: string;
    lat: number;
    lng: number;
  }>
> {
  const clean = (query || "").trim();
  if (clean.length < 2) return [];

  const qLower = clean.toLowerCase();
  const results: Array<{
    placeId: string;
    mainText: string;
    secondaryText: string;
    description: string;
    lat: number;
    lng: number;
  }> = [];

  for (const loc of PUNE_LOCALITY_INDEX) {
    if (
      loc.label.toLowerCase().includes(qLower) ||
      loc.keywords.some((kw) => kw.includes(qLower) || qLower.includes(kw))
    ) {
      results.push({
        placeId: `geo:${loc.lat},${loc.lng}`,
        mainText: loc.label.replace(/, Pune$/i, ""),
        secondaryText: `Pune, Maharashtra ${loc.pincode}, India`,
        description: `${loc.label} ${loc.pincode}, Maharashtra, India`,
        lat: loc.lat,
        lng: loc.lng,
      });
    }
  }

  if (results.length >= 5) {
    return results.slice(0, 6);
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const scopedQ =
      qLower.includes("pune") || qLower.includes("pimpri")
        ? clean
        : `${clean}, Pune, Maharashtra`;
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&addressdetails=1&viewbox=73.65,18.75,74.05,18.40&q=${encodeURIComponent(scopedQ)}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "MalashreePureVegStorefront/1.0" },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.ok) {
      const hits = await res.json();
      if (Array.isArray(hits)) {
        for (const h of hits) {
          const lat = parseFloat(h.lat);
          const lng = parseFloat(h.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          const parts = String(h.display_name || clean)
            .split(",")
            .map((s: string) => s.trim())
            .filter(Boolean);
          const mainText = parts[0] || clean;
          const secondaryText = parts.slice(1, 4).join(", ");
          const description = parts.slice(0, 5).join(", ");
          if (!results.some((r) => r.description.toLowerCase() === description.toLowerCase())) {
            results.push({
              placeId: `geo:${lat},${lng}`,
              mainText,
              secondaryText,
              description,
              lat,
              lng,
            });
          }
        }
      }
    }
  } catch {
    // Keep curated matches
  }

  return results.slice(0, 6);
}
