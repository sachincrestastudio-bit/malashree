import { Schema, model, models } from "mongoose";

const SystemSettingSchema = new Schema(
  {
    brandName: { type: String, default: "Malashree Pure Veg" },
    supportEmail: { type: String, default: "support@malashree.in" },
    supportPhone: { type: String, default: "+91 99999 88888" },
    taxPercentage: { type: Number, default: 5 },
    packagingCharge: { type: Number, default: 15 },
    platformFee: { type: Number, default: 5 },
    deliveryFeePerKm: { type: Number, default: 30 },
    defaultDeliveryFee: { type: Number, default: 30 },
    freeDeliveryThreshold: { type: Number, default: 0 },
    maxDeliveryRadiusKm: { type: Number, default: 10 },
    autoAssignDrivers: { type: Boolean, default: true },
    pidgeIntegrationActive: { type: Boolean, default: true },
    pidgeApiKey: { type: String, default: "" },
    pidgeUsername: { type: String, default: "" },
    pidgePassword: { type: String, default: "" },
    pidgeApiUrl: { type: String, default: "" },
    pidgeBrandCode: { type: String, default: "MALASHREE" },
    imagekitPublicKey: { type: String, default: "" },
    imagekitUrlEndpoint: { type: String, default: "" },
    cashfreeEnabled: { type: Boolean, default: true },
    cashfreeEnv: { type: String, enum: ["sandbox", "production"], default: "sandbox" },
    cashfreeAppId: { type: String, default: "" },
    cashfreeSecretKey: { type: String, default: "" },
    cashfreeWebhookSecret: { type: String, default: "" },
    isStoreOnline: { type: Boolean, default: true },
    maintenanceMode: { type: Boolean, default: false },
    maintenanceMessage: {
      type: String,
      default: "We are currently upgrading our kitchens. We will be back online shortly!",
    },
  },
  { timestamps: true }
);

export const SystemSetting = models.SystemSetting || model("SystemSetting", SystemSettingSchema);
