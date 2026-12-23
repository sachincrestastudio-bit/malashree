"use client";

const GOOGLE_MAPS_KEY = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();

let sdkPromise: Promise<any> | null = null;
let sdkAuthFailed = false;
let placesRestBlocked = false;
let placesNewSdkBlocked = false;
let placesLegacySdkBlocked = false;

export function getGoogleMapsApiKey(): string {
  return GOOGLE_MAPS_KEY;
}

export function hasGoogleMapsAuthFailed(): boolean {
  return sdkAuthFailed;
}

/**
 * Loads the Google Maps JavaScript SDK cleanly in the browser (singleton).
 * Rejects if no API key is configured, script fails to load, or Google triggers `gm_authFailure`.
 */
export function loadGoogleMapsSdk(): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Maps SDK requires a browser environment."));
  }
  if (!GOOGLE_MAPS_KEY) {
    return Promise.reject(new Error("Google Maps API key is not configured."));
  }
  if (sdkAuthFailed) {
    return Promise.reject(new Error("Google Maps API key authentication failed for this origin."));
  }
  if ((window as any).google?.maps?.Map) {
    return Promise.resolve((window as any).google.maps);
  }
  if (sdkPromise) {
    return sdkPromise;
  }

  sdkPromise = new Promise((resolve, reject) => {
    const prevAuthFailure = (window as any).gm_authFailure;
    (window as any).gm_authFailure = () => {
      sdkAuthFailed = true;
      sdkPromise = null;
      if (typeof prevAuthFailure === "function") {
        try {
          prevAuthFailure();
        } catch {}
      }
      reject(new Error("Google Maps authentication failed for this origin."));
    };

    const existing = document.querySelector('script[data-google-maps-sdk="true"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => {
        if ((window as any).google?.maps?.Map && !sdkAuthFailed) {
          resolve((window as any).google.maps);
        } else {
          sdkPromise = null;
          reject(new Error("Google Maps SDK failed to initialize."));
        }
      });
      existing.addEventListener("error", () => {
        sdkPromise = null;
        reject(new Error("Failed to load Google Maps JavaScript SDK."));
      });
      return;
    }

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      GOOGLE_MAPS_KEY
    )}&libraries=places,geometry&v=weekly`;
    script.async = true;
    script.defer = true;
    script.setAttribute("data-google-maps-sdk", "true");
    script.onload = () => {
      // Brief microtask wait so gm_authFailure can fire synchronously if key is rejected immediately
      setTimeout(() => {
        if (sdkAuthFailed || !(window as any).google?.maps?.Map) {
          sdkPromise = null;
          reject(new Error("Google Maps API unavailable for this origin."));
          return;
        }
        resolve((window as any).google.maps);
      }, 150);
    };
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error("Failed to load Google Maps script."));
    };
    document.head.appendChild(script);
  });

  return sdkPromise;
}

/**
 * Calls Google Geolocation API from the browser as a refinement/fallback when native GPS
 * is unavailable or returns a coarse fix.
 */
export async function getGoogleGeolocationFix(): Promise<{
  latitude: number;
  longitude: number;
  accuracy?: number;
} | null> {
  if (typeof window === "undefined" || !GOOGLE_MAPS_KEY) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://www.googleapis.com/geolocation/v1/geolocate?key=${encodeURIComponent(GOOGLE_MAPS_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ considerIp: true }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (!res.ok) return null;
    const data = await res.json();
    const lat = Number(data?.location?.lat);
    const lng = Number(data?.location?.lng);
    const acc = Number(data?.accuracy);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return {
      latitude: lat,
      longitude: lng,
      accuracy: Number.isFinite(acc) ? Math.round(acc) : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Reverse-geocodes exact GPS coordinates using browser `google.maps.Geocoder`
 * without altering the latitude or longitude.
 */
export async function reverseGeocodeWithGoogle(lat: number, lng: number): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !GOOGLE_MAPS_KEY) return null;

  try {
    const maps = await loadGoogleMapsSdk();
    if (!maps?.Geocoder) return null;

    const geocoder = new maps.Geocoder();
    const response = await geocoder.geocode({ location: { lat, lng } });
    const results = response?.results;
    if (!Array.isArray(results) || results.length === 0) return null;

    // Pick crisp sublocality / neighborhood / route components first
    const components: any[] = results[0]?.address_components || [];
    const pick = (types: string[]) =>
      components.find((c) => Array.isArray(c.types) && types.some((t) => c.types.includes(t)))
        ?.long_name;

    const route = pick(["route", "premise"]);
    const neighborhood = pick(["sublocality_level_2", "sublocality_level_1", "neighborhood", "sublocality"]);
    const locality = pick(["locality", "administrative_area_level_2"]);

    const parts = [route, neighborhood || locality].filter(Boolean);
    if (parts.length > 0) {
      return parts.join(", ");
    }

    const formatted = String(results[0]?.formatted_address || "");
    if (formatted) {
      return formatted.split(",").slice(0, 2).join(",").trim();
    }
  } catch {
    // Fallback handled by caller
  }

  return null;
}

export interface PlaceSuggestion {
  placeId: string;
  mainText: string;
  secondaryText: string;
  description: string;
  lat?: number;
  lng?: number;
}

/**
 * Queries Google Maps Places Autocomplete (supporting both Places API New `AutocompleteSuggestion`,
 * legacy `AutocompleteService`, and REST `places:autocomplete`) biased around Pune/PCMC.
 */
export async function fetchGooglePlaceSuggestions(input: string): Promise<PlaceSuggestion[]> {
  const query = (input || "").trim();
  if (query.length < 2 || !GOOGLE_MAPS_KEY) return [];

  // 1. Try Google Maps JS SDK (`AutocompleteSuggestion` New API first, then `AutocompleteService`)
  try {
    const maps = await loadGoogleMapsSdk();

    // 1A. Google Places API (New) SDK
    if (!placesNewSdkBlocked && maps?.places?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
      try {
        const res = await maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query,
          includedRegionCodes: ["in"],
          locationBias: {
            center: { lat: 18.5989, lng: 73.7978 },
            radius: 50000,
          },
        });
        const items: any[] = res?.suggestions || [];
        if (items.length > 0) {
          return items
            .map((s) => s?.placePrediction)
            .filter(Boolean)
            .slice(0, 6)
            .map((p) => {
              const main = p.mainText?.text || p.text?.text || "";
              const sec = p.secondaryText?.text || "";
              return {
                placeId: p.placeId || "",
                mainText: main,
                secondaryText: sec,
                description: p.text?.text || [main, sec].filter(Boolean).join(", "),
              };
            })
            .filter((x) => Boolean(x.placeId && x.description));
        }
      } catch {
        placesNewSdkBlocked = true;
      }
    }

    // 1B. Legacy Google Places `AutocompleteService`
    if (!placesLegacySdkBlocked && maps?.places?.AutocompleteService) {
      const service = new maps.places.AutocompleteService();
      const puneCenter = new maps.LatLng(18.5989, 73.7978);

      const legacyResult = await new Promise<{ hits: PlaceSuggestion[]; failed: boolean }>((resolve) => {
        const timeout = setTimeout(() => resolve({ hits: [], failed: true }), 1500);
        service.getPlacePredictions(
          {
            input: query,
            componentRestrictions: { country: "in" },
            locationBias: new maps.Circle({ center: puneCenter, radius: 50000 }),
          },
          (predictions: any[] | null, status: string) => {
            clearTimeout(timeout);
            if (
              status === maps.places.PlacesServiceStatus.OK &&
              Array.isArray(predictions)
            ) {
              resolve({
                hits: predictions.slice(0, 6).map((p) => ({
                  placeId: p.place_id,
                  mainText: p.structured_formatting?.main_text || p.description,
                  secondaryText: p.structured_formatting?.secondary_text || "",
                  description: p.description,
                })),
                failed: false,
              });
            } else {
              resolve({
                hits: [],
                failed: status !== maps.places.PlacesServiceStatus.ZERO_RESULTS,
              });
            }
          }
        );
      });
      if (legacyResult.failed) {
        placesLegacySdkBlocked = true;
      }
      if (legacyResult.hits.length > 0) return legacyResult.hits;
    }
  } catch {
    // SDK unavailable on this origin; try Google Places REST API once
  }

  // 2. Browser REST call to Google Places API (New) `places:autocomplete` (short 1.5s budget + circuit-breaker)
  if (placesRestBlocked) return [];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": GOOGLE_MAPS_KEY,
      },
      body: JSON.stringify({
        input: query,
        includedRegionCodes: ["in"],
        locationBias: {
          circle: {
            center: { latitude: 18.5989, longitude: 73.7978 },
            radius: 50000.0,
          },
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      if (res.status === 400 || res.status === 403) {
        placesRestBlocked = true;
      }
      return [];
    }

    const data = await res.json();
    const list: any[] = data?.suggestions || [];
    const mapped = list
      .map((s) => s?.placePrediction)
      .filter(Boolean)
      .slice(0, 6)
      .map((p) => {
        const main =
          p.structuredFormat?.mainText?.text || p.text?.text || "";
        const sec = p.structuredFormat?.secondaryText?.text || "";
        return {
          placeId: p.placeId || "",
          mainText: main,
          secondaryText: sec,
          description: p.text?.text || [main, sec].filter(Boolean).join(", "),
        };
      })
      .filter((x) => Boolean(x.placeId && x.description));
    if (mapped.length > 0) return mapped;
  } catch {
    placesRestBlocked = true;
  }

  return [];
}

/**
 * Resolves exact coordinates and formatted address for a selected Google Place ID
 * (or fallback `geo:lat,lng` ID).
 */
export async function getGooglePlaceDetails(placeId: string): Promise<{
  lat: number;
  lng: number;
  formattedAddress: string;
  name: string;
} | null> {
  if (!placeId) return null;

  if (placeId.startsWith("geo:")) {
    const [latStr, lngStr] = placeId.slice(4).split(",");
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { lat, lng, formattedAddress: "", name: "" };
    }
  }

  if (placeId.startsWith("arcgis:")) {
    const raw = placeId.slice(7);
    const sepIdx = raw.indexOf("|");
    const magicKey = sepIdx >= 0 ? raw.slice(0, sepIdx) : raw;
    const text = sepIdx >= 0 ? raw.slice(sepIdx + 1) : "";
    try {
      const res = await fetch(
        `/api/places/suggest?magicKey=${encodeURIComponent(magicKey)}&text=${encodeURIComponent(text)}`
      );
      if (res.ok) {
        const data = await res.json();
        if (Number.isFinite(data?.lat) && Number.isFinite(data?.lng)) {
          return {
            lat: data.lat,
            lng: data.lng,
            formattedAddress: data.formattedAddress || text,
            name: data.name || text,
          };
        }
      }
    } catch {}
    return null;
  }

  if (!GOOGLE_MAPS_KEY) return null;

  try {
    const maps = await loadGoogleMapsSdk();

    // New Places API `Place.fetchFields`
    if (maps?.places?.Place) {
      try {
        const place = new maps.places.Place({ id: placeId });
        await place.fetchFields({ fields: ["location", "formattedAddress", "displayName"] });
        const lat = typeof place.location?.lat === "function" ? place.location.lat() : place.location?.lat;
        const lng = typeof place.location?.lng === "function" ? place.location.lng() : place.location?.lng;
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            lat,
            lng,
            formattedAddress: place.formattedAddress || place.displayName || "",
            name: place.displayName || place.formattedAddress || "",
          };
        }
      } catch {
        // Fall back to PlacesService.getDetails
      }
    }

    if (maps?.places?.PlacesService) {
      const attrContainer = document.createElement("div");
      const service = new maps.places.PlacesService(attrContainer);

      const legacyDetails = await new Promise<{
        lat: number;
        lng: number;
        formattedAddress: string;
        name: string;
      } | null>((resolve) => {
        service.getDetails(
          {
            placeId,
            fields: ["geometry", "formatted_address", "name"],
          },
          (place: any, status: string) => {
            if (
              status === maps.places.PlacesServiceStatus.OK &&
              place?.geometry?.location
            ) {
              const lat = place.geometry.location.lat();
              const lng = place.geometry.location.lng();
              if (Number.isFinite(lat) && Number.isFinite(lng)) {
                resolve({
                  lat,
                  lng,
                  formattedAddress: place.formatted_address || place.name || "",
                  name: place.name || place.formatted_address || "",
                });
                return;
              }
            }
            resolve(null);
          }
        );
      });
      if (legacyDetails) return legacyDetails;
    }
  } catch {
    // Fallback to Places API v1 REST details
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
      {
        headers: {
          "X-Goog-Api-Key": GOOGLE_MAPS_KEY,
          "X-Goog-FieldMask": "location,formattedAddress,displayName",
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (res.ok) {
      const place = await res.json();
      const lat = Number(place?.location?.latitude);
      const lng = Number(place?.location?.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return {
          lat,
          lng,
          formattedAddress: place.formattedAddress || place.displayName?.text || "",
          name: place.displayName?.text || place.formattedAddress || "",
        };
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * Calculates driving distance (km) and ETA (minutes) between two points using Google Directions API.
 */
export async function calculateGoogleRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): Promise<{ distanceKm: number; durationMin: number } | null> {
  if (
    !GOOGLE_MAPS_KEY ||
    !Number.isFinite(origin?.lat) ||
    !Number.isFinite(origin?.lng) ||
    !Number.isFinite(destination?.lat) ||
    !Number.isFinite(destination?.lng)
  ) {
    return null;
  }

  try {
    const maps = await loadGoogleMapsSdk();
    if (!maps?.DirectionsService) return null;

    const service = new maps.DirectionsService();
    return await new Promise((resolve) => {
      service.route(
        {
          origin,
          destination,
          travelMode: maps.TravelMode.DRIVING,
        },
        (result: any, status: string) => {
          if (status === "OK" && result?.routes?.[0]?.legs?.length) {
            const legs: any[] = result.routes[0].legs;
            const meters = legs.reduce((s, l) => s + (l?.distance?.value || 0), 0);
            const seconds = legs.reduce((s, l) => s + (l?.duration?.value || 0), 0);
            if (meters > 0) {
              resolve({
                distanceKm: Math.max(0.1, Math.round((meters / 1000) * 10) / 10),
                durationMin: Math.max(1, Math.round(seconds / 60)),
              });
              return;
            }
          }
          resolve(null);
        }
      );
    });
  } catch {
    return null;
  }
}
