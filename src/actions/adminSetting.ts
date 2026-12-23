"use server";

import { connectToDatabase } from "@/database/mongoose";
import { SystemSetting } from "@/models/SystemSetting";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "./authGuard";
import { getCached, invalidateCache } from "@/lib/serverCache";

export const getSystemSettings = async () => {
  try {
    return await getCached("settings:system", 60_000, async () => {
      await connectToDatabase();
      let settings = await SystemSetting.findOne().lean();

      if (!settings) {
        settings = await SystemSetting.create({
          brandName: "Malashree Pure Veg",
          supportEmail: "support@malashree.in",
          supportPhone: "+91 99999 88888",
          taxPercentage: 5,
          packagingCharge: 15,
          platformFee: 5,
          deliveryFeePerKm: 30,
          defaultDeliveryFee: 30,
          freeDeliveryThreshold: 0,
          maxDeliveryRadiusKm: 10,
          autoAssignDrivers: true,
          pidgeIntegrationActive: true,
          pidgeUsername: "",
          pidgePassword: "",
          pidgeApiUrl: "https://store.dev.pidge.in",
          pidgeBrandCode: "MALASHREE",
          imagekitPublicKey: "",
          imagekitUrlEndpoint: "",
          cashfreeEnabled: true,
          cashfreeEnv: "sandbox",
          cashfreeAppId: "",
          cashfreeSecretKey: "",
          cashfreeWebhookSecret: "",
          isStoreOnline: true,
          maintenanceMode: false,
        });
      }

      return JSON.parse(JSON.stringify(settings));
    });
  } catch (err: any) {
    console.error("getSystemSettings error:", err);
    return null;
  }
};

export const updateSystemSettings = async (data: {
  brandName?: string;
  supportEmail?: string;
  supportPhone?: string;
  taxPercentage?: number;
  packagingCharge?: number;
  platformFee?: number;
  deliveryFeePerKm?: number;
  defaultDeliveryFee?: number;
  freeDeliveryThreshold?: number;
  maxDeliveryRadiusKm?: number;
  autoAssignDrivers?: boolean;
  pidgeIntegrationActive?: boolean;
  pidgeApiKey?: string;
  pidgeUsername?: string;
  pidgePassword?: string;
  pidgeApiUrl?: string;
  pidgeBrandCode?: string;
  imagekitPublicKey?: string;
  imagekitUrlEndpoint?: string;
  cashfreeEnabled?: boolean;
  cashfreeEnv?: "sandbox" | "production";
  cashfreeAppId?: string;
  cashfreeSecretKey?: string;
  cashfreeWebhookSecret?: string;
  isStoreOnline?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
}) => {
  try {
    await requireAdmin();
    await connectToDatabase();

    const existing = await SystemSetting.findOne();
    if (existing) {
      await SystemSetting.findByIdAndUpdate(existing._id, data);
    } else {
      await SystemSetting.create(data);
    }

    invalidateCache("settings:");
    try {
      const { PidgeService } = await import("@/services/delivery/PidgeService");
      PidgeService.clearTokenCache();
    } catch {}
    try {
      revalidatePath("/admin/settings");
      revalidatePath("/cart");
      revalidatePath("/checkout");
      revalidatePath("/");
    } catch (e) {}

    return { success: true };
  } catch (err: any) {
    console.error("updateSystemSettings error:", err);
    return { error: err.message || "Failed to save settings." };
  }
};
