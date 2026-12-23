"use client";

const GOOGLE_MAPS_KEY = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();

let sdkPromise: Promise<any> | null = null;
let sdkAuthFailed = false;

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
    )}&libraries=geometry,places`;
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
}

/**
 * Queries Google Maps Places AutocompleteService in the browser, biased around Pune/PCMC.
 */
export async function fetchGooglePlaceSuggestions(input: string): Promise<PlaceSuggestion[]> {
  const query = (input || "").trim();
  if (query.length < 2 || !GOOGLE_MAPS_KEY) return [];

  try {
    const maps = await loadGoogleMapsSdk();
    if (!maps?.places?.AutocompleteService) return [];

    const service = new maps.places.AutocompleteService();
    const puneCenter = new maps.LatLng(18.5989, 73.7978);

    return await new Promise<PlaceSuggestion[]>((resolve) => {
      service.getPlacePredictions(
        {
          input: query,
          componentRestrictions: { country: "in" },
          location: puneCenter,
          radius: 35000,
        },
        (predictions: any[] | null, status: string) => {
          if (
            status === maps.places.PlacesServiceStatus.OK &&
            Array.isArray(predictions)
          ) {
            resolve(
              predictions.slice(0, 6).map((p) => ({
                placeId: p.place_id,
                mainText: p.structured_formatting?.main_text || p.description,
                secondaryText: p.structured_formatting?.secondary_text || "",
                description: p.description,
              }))
            );
          } else {
            resolve([]);
          }
        }
      );
    });
  } catch {
    return [];
  }
}

/**
 * Resolves exact coordinates and formatted address for a selected Google Place ID.
 */
export async function getGooglePlaceDetails(placeId: string): Promise<{
  lat: number;
  lng: number;
  formattedAddress: string;
  name: string;
} | null> {
  if (!placeId || !GOOGLE_MAPS_KEY) return null;

  try {
    const maps = await loadGoogleMapsSdk();
    if (!maps?.places?.PlacesService) return null;

    const attrContainer = document.createElement("div");
    const service = new maps.places.PlacesService(attrContainer);

    return await new Promise((resolve) => {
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
  } catch {
    return null;
  }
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
