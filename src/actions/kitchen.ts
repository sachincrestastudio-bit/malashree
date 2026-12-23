"use server";

import { cookies } from "next/headers";
import { connectToDatabase } from "../database/mongoose";
import { User } from "../models/User";
import { Kitchen } from "../models/Kitchen";
import { getCurrentUser } from "./user";
import { getCached, invalidateCache } from "../lib/serverCache";
import {
  resolveLocalityCoords,
  geocodePuneAddress,
  reverseGeocodeCoords,
  searchPuneSuggestions,
} from "../lib/geocoding";
import mongoose from "mongoose";

const calculateDistanceKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

/**
 * Safely extracts [lat, lng] from a GeoJSON [lng, lat] coordinate pair.
 * Guards against accidentally swapped [lat, lng] entries for Indian coordinates.
 */
function extractKitchenLatLng(kitchen: any): { lat: number; lng: number } {
  const raw = kitchen?.location?.coordinates;
  if (Array.isArray(raw) && raw.length >= 2) {
    const c0 = Number(raw[0]);
    const c1 = Number(raw[1]);
    if (!Number.isNaN(c0) && !Number.isNaN(c1)) {
      // Normal GeoJSON is [lng (~73.x), lat (~18.x)].
      // If first coordinate looks like Indian latitude (< 50) and second like longitude (> 60), swap them.
      if (c0 < 50 && c1 > 60) {
        return { lat: c0, lng: c1 };
      }
      return { lat: c1, lng: c0 };
    }
  }
  return { lat: 18.5989, lng: 73.7978 };
}

/**
 * Derives a clean, short locality/area label from a kitchen document.
 */
function deriveKitchenArea(kitchen: any): string {
  if (kitchen?.area && String(kitchen.area).trim()) {
    return String(kitchen.area).trim();
  }
  if (kitchen?.code) {
    return String(kitchen.code)
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }
  if (kitchen?.name) {
    return String(kitchen.name)
      .replace(/^Malashree\s+/i, "")
      .replace(/\s+Kitchen$/i, "")
      .trim();
  }
  return "Pune";
}

/**
 * Assigns a kitchen branch by code (e.g. "pimple-saudagar") or MongoDB _id.
 * Updates HTTP cookies, DB user profile (if logged in), and returns branch metadata.
 */
export const setAssignedKitchen = async (branchIdentifier: string) => {
  try {
    await connectToDatabase();

    if (!branchIdentifier) {
      return { success: false, error: "Branch identifier is required" };
    }

    const cleanId = branchIdentifier.trim();
    const isObjectId = mongoose.Types.ObjectId.isValid(cleanId);
    const escaped = cleanId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    let kitchen = (await Kitchen.findOne({
      $or: [
        { code: new RegExp(`^${escaped}$`, "i") },
        ...(isObjectId ? [{ _id: cleanId }] : []),
        { name: new RegExp(`^${escaped}$`, "i") },
      ],
      status: "active",
      deletedAt: null,
    }).lean()) as any;

    if (!kitchen) {
      kitchen =
        ((await Kitchen.findOne({ code: "pimple-saudagar", status: "active", deletedAt: null }).lean()) as any) ||
        ((await Kitchen.findOne({ status: "active", deletedAt: null }).sort({ code: 1 }).lean()) as any);
    }

    if (!kitchen) {
      throw new Error(`Invalid kitchen identifier: ${branchIdentifier}`);
    }

    const user = await getCurrentUser();
    if (user) {
      await User.findByIdAndUpdate(user.id, { assignedKitchen: kitchen._id });
    }

    const cookieStore = await cookies();
    cookieStore.set("assigned_kitchen", kitchen._id.toString(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });

    cookieStore.set("assigned_branch_code", kitchen.code, {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });

    invalidateCache("kitchen:detail:");

    return {
      success: true,
      kitchenId: kitchen._id.toString(),
      branchCode: kitchen.code,
      kitchenName: kitchen.name,
      kitchenArea: deriveKitchenArea(kitchen),
    };
  } catch (error: any) {
    console.error("setAssignedKitchen error:", error);
    return { success: false, error: error.message || "Failed to set assigned kitchen" };
  }
};

/**
 * Automatically locates the nearest active Malashree kitchen from user coordinates,
 * prefers kitchens within deliveryRadius, calculates distance & ETA, sets cookies,
 * and returns detailed branch info.
 */
export const findNearestKitchenAndAssign = async (userLat: number, userLng: number) => {
  try {
    if (
      typeof userLat !== "number" ||
      typeof userLng !== "number" ||
      Number.isNaN(userLat) ||
      Number.isNaN(userLng)
    ) {
      return { success: false, error: "Invalid GPS coordinates." };
    }

    await connectToDatabase();

    const kitchens = (await Kitchen.find({ status: "active", deletedAt: null }).lean()) as any[];
    if (!kitchens || kitchens.length === 0) {
      return { success: false, error: "No active kitchens found in database." };
    }

    const kitchensWithDistance = kitchens.map((k) => {
      const { lat: kLat, lng: kLng } = extractKitchenLatLng(k);
      const distKm = calculateDistanceKm(userLat, userLng, kLat, kLng);
      const deliveryRadiusKm = (k.deliveryRadius || 10000) / 1000;
      const isDeliverable = distKm <= deliveryRadiusKm;
      const prepTime = k.preparationTime || 20;
      const etaMin = Math.max(18, Math.round(distKm * 4 + prepTime));

      return {
        id: k._id.toString(),
        name: k.name,
        code: k.code,
        area: deriveKitchenArea(k),
        address: k.address,
        phone: k.phone,
        latitude: kLat,
        longitude: kLng,
        distanceKm: parseFloat(distKm.toFixed(1)),
        deliveryRadiusKm,
        isDeliverable,
        etaMin,
      };
    });

    // Sort preferring kitchens within delivery radius first, then closest distance ascending
    kitchensWithDistance.sort((a, b) => {
      if (a.isDeliverable !== b.isDeliverable) {
        return a.isDeliverable ? -1 : 1;
      }
      return a.distanceKm - b.distanceKm;
    });

    const nearest = kitchensWithDistance[0];

    // Set cookie and user assignment
    await setAssignedKitchen(nearest.id);

    return {
      success: true,
      nearestKitchen: nearest,
      isOutsideDeliveryArea: !nearest.isDeliverable,
      allKitchens: kitchensWithDistance,
    };
  } catch (err: any) {
    console.error("findNearestKitchenAndAssign error:", err);
    return { success: false, error: err.message || "Failed to find nearest kitchen." };
  }
};

/**
 * Matches a typed delivery address, locality, landmark, or pincode to the nearest
 * active Malashree branch using:
 * 1. Curated Pune/PCMC locality + pincode index (exact & fast)
 * 2. Direct kitchen name / area / address keyword matching
 * 3. Live OpenStreetMap Nominatim geocoding fallback scoped to Pune/PCMC
 */
export const matchAddressToKitchen = async (addressQuery: string) => {
  try {
    const cleanQuery = (addressQuery || "").trim();
    if (!cleanQuery) {
      return { success: false, error: "Please enter a delivery area, street, or pincode." };
    }

    const normalized = cleanQuery.toLowerCase();

    // 1. Check curated Pune/PCMC locality index (longest keyword match wins for specificity)
    const bestLocality = resolveLocalityCoords(cleanQuery);
    if (bestLocality) {
      const assigned = await findNearestKitchenAndAssign(bestLocality.lat, bestLocality.lng);
      return {
        ...assigned,
        resolvedLat: bestLocality.lat,
        resolvedLng: bestLocality.lng,
        resolvedLabel: bestLocality.label,
        matchSource: "locality_index",
      };
    }

    // 2. Check active Kitchen documents directly by code, area, name, or address tokens
    await connectToDatabase();
    const activeKitchens = (await Kitchen.find({ status: "active", deletedAt: null }).lean()) as any[];
    for (const k of activeKitchens) {
      const haystack = `${k.name || ""} ${k.code || ""} ${k.area || ""} ${k.address || ""}`.toLowerCase();
      const queryTokens = normalized
        .split(/[\s,]+/)
        .filter((t) => t.length >= 4 && !["pune", "road", "near", "flat", "maharashtra", "india"].includes(t));

      if (queryTokens.some((tok) => haystack.includes(tok))) {
        const { lat, lng } = extractKitchenLatLng(k);
        const assigned = await findNearestKitchenAndAssign(lat, lng);
        return {
          ...assigned,
          resolvedLat: lat,
          resolvedLng: lng,
          resolvedLabel: cleanQuery,
          matchSource: "kitchen_text",
        };
      }
    }

    // 3. Fallback to OpenStreetMap Nominatim geocoder scoped to Pune region
    const geo = await geocodePuneAddress(cleanQuery);
    if (geo) {
      const assigned = await findNearestKitchenAndAssign(geo.lat, geo.lng);
      return {
        ...assigned,
        resolvedLat: geo.lat,
        resolvedLng: geo.lng,
        resolvedLabel: geo.label,
        matchSource: "nominatim",
      };
    }

    return {
      success: false,
      error: `Could not pinpoint "${cleanQuery}". Please try a nearby Pune/PCMC area name (e.g. Wakad, Pimpri, Chinchwad, Sangvi) or use GPS.`,
    };
  } catch (err: any) {
    console.error("matchAddressToKitchen error:", err);
    return { success: false, error: err.message || "Failed to match address to nearest branch." };
  }
};

/**
 * Returns the assigned kitchen MongoDB _id string from cookies or user profile.
 */
export const getAssignedKitchenId = async (): Promise<string | null> => {
  await connectToDatabase();
  const cookieStore = await cookies();
  const cookieKitchenId = cookieStore.get("assigned_kitchen")?.value;
  if (cookieKitchenId && mongoose.Types.ObjectId.isValid(cookieKitchenId)) {
    const active = (await Kitchen.findOne({
      _id: cookieKitchenId,
      status: "active",
      deletedAt: null,
    })
      .select("_id")
      .lean()) as any;
    if (active) return active._id.toString();
  }

  const user = await getCurrentUser();
  if (user) {
    const dbUser = (await User.findById(user.id).select("assignedKitchen").lean()) as any;
    if (dbUser?.assignedKitchen) {
      const active = (await Kitchen.findOne({
        _id: dbUser.assignedKitchen,
        status: "active",
        deletedAt: null,
      })
        .select("_id")
        .lean()) as any;
      if (active) return active._id.toString();
    }
  }

  const defaultKitchen =
    ((await Kitchen.findOne({ code: "pimple-saudagar", status: "active", deletedAt: null })
      .select("_id")
      .lean()) as any) ||
    ((await Kitchen.findOne({ status: "active", deletedAt: null }).select("_id").lean()) as any);

  return defaultKitchen ? defaultKitchen._id.toString() : null;
};

/**
 * Retrieves full details of the currently assigned kitchen from MongoDB.
 */
export const getAssignedKitchenDetails = async (explicitBranchIdentifier?: string) => {
  const kitchenId = explicitBranchIdentifier || (await getAssignedKitchenId());
  const cacheKey = `kitchen:detail:${kitchenId || "default"}`;

  return getCached(cacheKey, 60_000, async () => {
    await connectToDatabase();

    if (kitchenId) {
      const isObjectId = mongoose.Types.ObjectId.isValid(kitchenId);
      const kitchen = (isObjectId
        ? await Kitchen.findOne({ _id: kitchenId, status: "active", deletedAt: null }).lean()
        : await Kitchen.findOne({ code: kitchenId, status: "active", deletedAt: null }).lean()) as any;
      if (kitchen) {
        return JSON.parse(
          JSON.stringify({
            ...kitchen,
            area: deriveKitchenArea(kitchen),
          })
        );
      }
    }

    const defaultKitchen =
      ((await Kitchen.findOne({ code: "pimple-saudagar", status: "active", deletedAt: null }).lean()) as any) ||
      ((await Kitchen.findOne({ status: "active", deletedAt: null }).sort({ name: 1 }).lean()) as any);

    if (defaultKitchen) {
      return JSON.parse(
        JSON.stringify({
          ...defaultKitchen,
          area: deriveKitchenArea(defaultKitchen),
        })
      );
    }

    return null;
  });
};

/**
 * Retrieves all active kitchens from MongoDB database with full metadata.
 */
export const resolveAreaLabelFromGps = async (lat: number, lng: number): Promise<string | null> => {
  return reverseGeocodeCoords(lat, lng);
};

export const searchLocationSuggestionsAction = async (query: string) => {
  return searchPuneSuggestions(query);
};

export const getActiveKitchens = async () => {
  try {
    return await getCached("kitchen:active-list", 60_000, async () => {
      await connectToDatabase();
      const kitchens = (await Kitchen.find({ status: "active", deletedAt: null })
        .sort({ name: 1 })
        .lean()) as any[];
      return JSON.parse(
        JSON.stringify(
          kitchens.map((k) => ({
            ...k,
            area: deriveKitchenArea(k),
          }))
        )
      );
    });
  } catch (error) {
    console.error("getActiveKitchens error:", error);
    return [];
  }
};
