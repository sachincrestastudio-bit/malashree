// Shared Pune & PCMC locality, pincode, and coordinate utilities

export const PUNE_LOCALITY_INDEX: Array<{
  keywords: string[];
  lat: number;
  lng: number;
  label: string;
  pincode: string;
  areaGroup?: string;
}> = [
  // Pimple Saudagar & sub-locations
  { keywords: ["pimple saudagar", "kunal icon", "411027"], lat: 18.5989, lng: 73.7978, label: "Kunal Icon Road, Pimple Saudagar, Pune", pincode: "411027", areaGroup: "pimple saudagar" },
  { keywords: ["pimple saudagar", "shivar chowk", "411027"], lat: 18.5976, lng: 73.7995, label: "Shivar Chowk, Pimple Saudagar, Pune", pincode: "411027", areaGroup: "pimple saudagar" },
  { keywords: ["pimple saudagar", "kokane chowk", "rainbow plaza", "411027"], lat: 18.5948, lng: 73.7924, label: "Kokane Chowk, Pimple Saudagar, Pune", pincode: "411027", areaGroup: "pimple saudagar" },
  { keywords: ["pimple saudagar", "roseland residency", "govind garden", "411027"], lat: 18.5964, lng: 73.7952, label: "Roseland Residency Road, Pimple Saudagar, Pune", pincode: "411027", areaGroup: "pimple saudagar" },
  { keywords: ["pimple saudagar", "linear garden", "pk chowk", "poorva residency", "411027"], lat: 18.6002, lng: 73.7961, label: "P.K. Chowk / Linear Garden, Pimple Saudagar, Pune", pincode: "411027", areaGroup: "pimple saudagar" },
  { keywords: ["pimple saudagar", "planet millennium", "vision 9", "411027"], lat: 18.5995, lng: 73.7918, label: "Vision 9 Mall, Pimple Saudagar, Pune", pincode: "411027", areaGroup: "pimple saudagar" },

  // Rahatani
  { keywords: ["rahatani", "shivar garden", "411017"], lat: 18.6062, lng: 73.7888, label: "Shivar Garden Road, Rahatani, Pune", pincode: "411017", areaGroup: "rahatani" },
  { keywords: ["rahatani", "nakhate vasti", "rambagh colony", "411017"], lat: 18.6041, lng: 73.7858, label: "Nakhate Vasti, Rahatani, Pune", pincode: "411017", areaGroup: "rahatani" },
  { keywords: ["rahatani", "rahatani phata", "tapovan mandir", "411017"], lat: 18.6085, lng: 73.7921, label: "Rahatani Phata, Pimpri-Chinchwad, Pune", pincode: "411017", areaGroup: "rahatani" },

  // Pimple Gurav & Pimple Nilakh
  { keywords: ["pimple gurav", "kate puram", "kalpataru", "411061"], lat: 18.5875, lng: 73.8135, label: "Kate Puram Chowk, Pimple Gurav, Pune", pincode: "411061", areaGroup: "pimple gurav" },
  { keywords: ["pimple gurav", "shristi chowk", "sudarshan nagar", "411061"], lat: 18.5898, lng: 73.8112, label: "Srushti Chowk, Pimple Gurav, Pune", pincode: "411061", areaGroup: "pimple gurav" },
  { keywords: ["pimple nilakh", "vishal nagar", "rakshak chowk", "411027"], lat: 18.5795, lng: 73.7885, label: "Vishal Nagar, Pimple Nilakh, Pune", pincode: "411027", areaGroup: "pimple nilakh" },

  // Sangvi
  { keywords: ["sangvi", "old sangvi", "pwd ground", "411027"], lat: 18.5815, lng: 73.8175, label: "PWD Ground Road, Old Sangvi, Pune", pincode: "411027", areaGroup: "sangvi" },
  { keywords: ["sangvi", "new sangvi", "fame tapovan", "krishna chowk", "411027"], lat: 18.5852, lng: 73.8162, label: "Krishna Chowk, New Sangvi, Pune", pincode: "411027", areaGroup: "sangvi" },
  { keywords: ["sangvi", "shitole nagar", "shitala devi mandir", "411027"], lat: 18.5789, lng: 73.8194, label: "Shitole Nagar, Old Sangvi, Pune", pincode: "411027", areaGroup: "sangvi" },

  // Kalewadi
  { keywords: ["kalewadi", "vijayanagar", "kalewadi main road", "411017"], lat: 18.6171, lng: 73.7843, label: "Kalewadi Main Road, Vijayanagar, Pune", pincode: "411017", areaGroup: "kalewadi" },
  { keywords: ["kalewadi", "kalewadi phata", "tapovan", "411017"], lat: 18.6080, lng: 73.7890, label: "Kalewadi Phata, Kalewadi, Pune", pincode: "411017", areaGroup: "kalewadi" },
  { keywords: ["kalewadi", "mankar chowk", "jyotiba nagar", "411017"], lat: 18.6145, lng: 73.7812, label: "Jyotiba Nagar, Kalewadi, Pune", pincode: "411017", areaGroup: "kalewadi" },

  // Pimpri
  { keywords: ["pimpri", "sant tukaram nagar", "411018"], lat: 18.6228, lng: 73.8185, label: "Sant Tukaram Nagar, Pimpri, Pune", pincode: "411018", areaGroup: "pimpri" },
  { keywords: ["pimpri", "nehru nagar", "dy patil", "411018"], lat: 18.6246, lng: 73.8149, label: "Nehru Nagar, Pimpri, Pune", pincode: "411018", areaGroup: "pimpri" },
  { keywords: ["pimpri", "shagun chowk", "pimpri market", "411017"], lat: 18.6188, lng: 73.8037, label: "Shagun Chowk, Pimpri Market, Pune", pincode: "411017", areaGroup: "pimpri" },
  { keywords: ["pimpri", "finolex chowk", "morwadi", "411018"], lat: 18.6285, lng: 73.8042, label: "Morwadi / Finolex Chowk, Pimpri, Pune", pincode: "411018", areaGroup: "pimpri" },
  { keywords: ["pimpri", "vallabh nagar", "ycm", "411018"], lat: 18.6209, lng: 73.8114, label: "Vallabh Nagar, Pimpri, Pune", pincode: "411018", areaGroup: "pimpri" },

  // Chinchwad
  { keywords: ["chinchwad", "chinchwad station", "elpro", "411019"], lat: 18.6275, lng: 73.7997, label: "Elpro City Square, Chinchwad Station, Pune", pincode: "411019", areaGroup: "chinchwad" },
  { keywords: ["chinchwad", "chinchwad gaon", "chapekar chowk", "411033"], lat: 18.6350, lng: 73.7850, label: "Chapekar Chowk, Chinchwad Gaon, Pune", pincode: "411033", areaGroup: "chinchwad" },
  { keywords: ["chinchwad", "thergaon", "birla hospital", "411033"], lat: 18.6148, lng: 73.7765, label: "Thergaon Link Road, Chinchwad, Pune", pincode: "411033", areaGroup: "chinchwad" },
  { keywords: ["chinchwad", "empire estate", "pcmc", "411019"], lat: 18.6312, lng: 73.7965, label: "Empire Estate, Chinchwad East, Pune", pincode: "411019", areaGroup: "chinchwad" },

  // Wakad
  { keywords: ["wakad", "dange chowk", "411057"], lat: 18.6061, lng: 73.7634, label: "Dange Chowk, Wakad, Pune", pincode: "411057", areaGroup: "wakad" },
  { keywords: ["wakad", "bhumkar chowk", "phoenix mall", "411057"], lat: 18.6008, lng: 73.7549, label: "Bhumkar Chowk, Wakad, Pune", pincode: "411057", areaGroup: "wakad" },
  { keywords: ["wakad", "datta mandir", "shankar kalat nagar", "411057"], lat: 18.5985, lng: 73.7667, label: "Datta Mandir Road, Wakad, Pune", pincode: "411057", areaGroup: "wakad" },
  { keywords: ["wakad", "pink city road", "kaspate wasti", "411057"], lat: 18.5944, lng: 73.7745, label: "Kaspate Wasti / Pink City Road, Wakad, Pune", pincode: "411057", areaGroup: "wakad" },

  // Baner & Balewadi
  { keywords: ["baner", "pancard club", "411045"], lat: 18.5590, lng: 73.7868, label: "Pancard Club Road, Baner, Pune", pincode: "411045", areaGroup: "baner" },
  { keywords: ["baner", "baner road", "jupiter hospital", "411045"], lat: 18.5638, lng: 73.7921, label: "Baner Main Road, Baner, Pune", pincode: "411045", areaGroup: "baner" },
  { keywords: ["balewadi", "balewadi high street", "mitcon", "411045"], lat: 18.5762, lng: 73.7798, label: "Balewadi High Street, Balewadi, Pune", pincode: "411045", areaGroup: "baner" },
  { keywords: ["baner", "balewadi", "balewadi phata", "411045"], lat: 18.5718, lng: 73.7824, label: "Balewadi Phata, Baner, Pune", pincode: "411045", areaGroup: "baner" },

  // Hinjewadi
  { keywords: ["hinjewadi", "hinjawadi", "phase 1", "rajiv gandhi infotech", "411057"], lat: 18.5913, lng: 73.7389, label: "Phase 1, Hinjewadi Infotech Park, Pune", pincode: "411057", areaGroup: "hinjewadi" },
  { keywords: ["hinjewadi", "hinjawadi", "phase 2", "wipro circle", "411057"], lat: 18.5892, lng: 73.7191, label: "Phase 2 / Wipro Circle, Hinjewadi, Pune", pincode: "411057", areaGroup: "hinjewadi" },
  { keywords: ["hinjewadi", "hinjawadi", "phase 3", "megapolis", "411057"], lat: 18.5812, lng: 73.6914, label: "Phase 3, Hinjewadi, Pune", pincode: "411057", areaGroup: "hinjewadi" },
  { keywords: ["hinjewadi", "laxmi chowk", "marunji", "411057"], lat: 18.5994, lng: 73.7378, label: "Laxmi Chowk, Hinjewadi, Pune", pincode: "411057", areaGroup: "hinjewadi" },

  // Aundh & Pashan
  { keywords: ["aundh", "parihar chowk", "dp road", "westend", "411007"], lat: 18.5580, lng: 73.8075, label: "Parihar Chowk / Westend, Aundh, Pune", pincode: "411007", areaGroup: "aundh" },
  { keywords: ["aundh", "bremen chowk", "iti road", "medipoint", "411007"], lat: 18.5542, lng: 73.8124, label: "ITI Road / Bremen Chowk, Aundh, Pune", pincode: "411007", areaGroup: "aundh" },
  { keywords: ["pashan", "sus road", "sutarwadi", "411021"], lat: 18.5416, lng: 73.7924, label: "Sus Road / Pashan Circle, Pashan, Pune", pincode: "411021", areaGroup: "aundh" },

  // Akurdi, Nigdi, Ravet, Punawale
  { keywords: ["akurdi", "nigdi", "pradhikaran", "411044"], lat: 18.6480, lng: 73.7650, label: "Sector 27 Pradhikaran, Akurdi / Nigdi, Pune", pincode: "411044", areaGroup: "nigdi" },
  { keywords: ["ravet", "sb patil", "mukkai chowk", "411044"], lat: 18.6495, lng: 73.7482, label: "Mukkai Chowk, Ravet, Pune", pincode: "411044", areaGroup: "nigdi" },
  { keywords: ["punawale", "tathawade", "indira college", "411033"], lat: 18.6250, lng: 73.7450, label: "Tathawade / Punawale Road, Pune", pincode: "411033", areaGroup: "wakad" },

  // Dapodi, Bhosari, Khadki, Shivajinagar, Kothrud
  { keywords: ["dapodi", "kasarwadi", "phugewadi", "411012"], lat: 18.5870, lng: 73.8310, label: "Dapodi / Kasarwadi, Old Mumbai-Pune Hwy, Pune", pincode: "411012", areaGroup: "sangvi" },
  { keywords: ["bhosari", "indrayani nagar", "411026"], lat: 18.6288, lng: 73.8482, label: "Indrayani Nagar, Bhosari, Pune", pincode: "411026", areaGroup: "pimpri" },
  { keywords: ["bopodi", "khadki", "411020"], lat: 18.5664, lng: 73.8325, label: "Bopodi / Khadki Bazaar, Pune", pincode: "411020", areaGroup: "aundh" },
  { keywords: ["shivajinagar", "deccan", "fc road", "jm road", "411004", "411005"], lat: 18.5308, lng: 73.8475, label: "FC Road / Shivajinagar, Pune", pincode: "411004", areaGroup: "central" },
  { keywords: ["kothrud", "karve nagar", "paud road", "411038"], lat: 18.5074, lng: 73.8077, label: "Paud Road, Kothrud, Pune", pincode: "411038", areaGroup: "central" },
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
 * Instant synchronous Pune/PCMC suggestion matcher (runs in <1ms on client or server)
 * so typing always surfaces at least 4–6 relevant suggestions immediately.
 */
export function searchLocalPuneSuggestions(query: string): Array<{
  placeId: string;
  mainText: string;
  secondaryText: string;
  description: string;
  lat: number;
  lng: number;
}> {
  const clean = (query || "").trim();
  if (clean.length < 2) return [];

  const qLower = clean.toLowerCase();
  const stopWords = new Set([
    "road", "rd", "nagar", "chowk", "phata", "pune", "pimpri", "chinchwad",
    "pcmc", "lane", "gali", "sector", "society", "near", "opp", "maharashtra",
    "india", "marg", "street", "colonies", "colony", "apt", "apartment", "vasti",
  ]);
  const allTokens = qLower.split(/[\s,]+/).filter((t) => t.length >= 2);
  const meaningfulTokens = allTokens.filter((t) => !stopWords.has(t));
  const matchTokens = meaningfulTokens.length > 0 ? meaningfulTokens : allTokens;

  const scored: Array<{
    score: number;
    loc: (typeof PUNE_LOCALITY_INDEX)[number];
  }> = [];

  for (const loc of PUNE_LOCALITY_INDEX) {
    const labelLower = loc.label.toLowerCase();
    const hay = `${labelLower} ${loc.keywords.join(" ")} ${loc.pincode}`.toLowerCase();

    let score = 0;
    if (labelLower.startsWith(qLower)) score += 100;
    else if (labelLower.includes(qLower)) score += 80;
    else if (loc.keywords.some((kw) => kw.includes(qLower))) score += 70;
    else if (allTokens.length > 1 && allTokens.every((t) => hay.includes(t))) score += 55;
    else if (matchTokens.length === 1 && hay.includes(matchTokens[0])) score += 35;

    if (score > 0) {
      scored.push({ score, loc });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const picked = scored.slice(0, 6).map((s) => s.loc);

  return picked.map((loc) => {
    const parts = loc.label.split(",").map((s) => s.trim());
    return {
      placeId: `geo:${loc.lat},${loc.lng}`,
      mainText: parts[0] || loc.label,
      secondaryText: `${parts.slice(1).join(", ") || "Pune"}, Maharashtra ${loc.pincode}`,
      description: `${loc.label} ${loc.pincode}, Maharashtra, India`,
      lat: loc.lat,
      lng: loc.lng,
    };
  });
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
  const results = searchLocalPuneSuggestions(query);
  if (results.length >= 4) {
    return results.slice(0, 6);
  }

  const clean = (query || "").trim();
  const qLower = clean.toLowerCase();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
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
