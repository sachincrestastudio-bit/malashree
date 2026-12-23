import { NextResponse } from "next/server";
import { searchLocalPuneSuggestions } from "@/lib/geocoding";

/**
 * Fast location suggestion and coordinate resolution proxy (`/api/places/suggest`).
 * Combines ArcGIS World Geocoder (Pune/PCMC biased, prefix-aware, 6 suggestions in ~180ms)
 * with strictly matching curated Pune/PCMC localities.
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const magicKey = searchParams.get("magicKey")?.trim();
    const text = searchParams.get("text")?.trim() || "";

    // Mode 1: Resolve exact coordinates for a selected `magicKey`
    if (magicKey) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?SingleLine=${encodeURIComponent(
        text
      )}&magicKey=${encodeURIComponent(magicKey)}&countryCode=IND&maxLocations=1&f=json`;

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        const candidate = data?.candidates?.[0];
        const lat = Number(candidate?.location?.y);
        const lng = Number(candidate?.location?.x);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return NextResponse.json({
            lat,
            lng,
            formattedAddress: candidate.address || text,
            name: (candidate.address || text).split(",")[0]?.trim() || text,
          });
        }
      }
      return NextResponse.json({ error: "Could not resolve location coordinates" }, { status: 404 });
    }

    // Mode 2: Suggest up to 6 matching locations for typed query
    const query = (searchParams.get("q") || "").trim();
    if (query.length < 2) {
      return NextResponse.json({ suggestions: [] });
    }

    const suggestions: Array<{
      placeId: string;
      mainText: string;
      secondaryText: string;
      description: string;
      lat?: number;
      lng?: number;
    }> = [];

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/suggest?text=${encodeURIComponent(
        query
      )}&location=73.7978,18.5989&distance=50000&countryCode=IND&maxSuggestions=6&f=json`;

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        const rawList: Array<{ text: string; magicKey: string }> = data?.suggestions || [];
        for (const item of rawList) {
          if (!item?.text) continue;
          const cleanDesc = item.text.replace(/,\s*IND$/i, "").trim();
          const parts = cleanDesc.split(",").map((s) => s.trim()).filter(Boolean);
          const mainText = parts[0] || cleanDesc;
          const secondaryText = parts.slice(1).join(", ");
          suggestions.push({
            placeId: `arcgis:${item.magicKey}|${item.text}`,
            mainText,
            secondaryText,
            description: cleanDesc,
          });
        }
      }
    } catch {
      // Fall back cleanly to strict local matches
    }

    // Merge strictly matching curated Pune/PCMC locations (no unrelated padding)
    const localHits = searchLocalPuneSuggestions(query);
    for (const hit of localHits) {
      if (suggestions.length >= 6) break;
      if (
        !suggestions.some(
          (s) =>
            s.description.toLowerCase() === hit.description.toLowerCase() ||
            s.mainText.toLowerCase() === hit.mainText.toLowerCase()
        )
      ) {
        suggestions.push(hit);
      }
    }

    return NextResponse.json({ suggestions: suggestions.slice(0, 6) });
  } catch (err: any) {
    console.error("/api/places/suggest error:", err);
    return NextResponse.json({ suggestions: [] });
  }
}
