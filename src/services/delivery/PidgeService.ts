import { connectToDatabase } from "../../database/mongoose";
import { Order } from "../../models/Order";
import { SystemSetting } from "../../models/SystemSetting";
import { Kitchen } from "../../models/Kitchen";
import { User } from "../../models/User";
import { extractPincode, geocodePuneAddress } from "../../lib/geocoding";
import { withDeliveryLock } from "./DeliveryLock";
import { DeliveryPaymentError, verifyDeliveryPayment } from "./DeliveryPayment";
import { SHADOWFAX_BOOKING_UNKNOWN } from "./ShadowfaxService";

interface PidgeAddress {
  address: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  lat: number;
  lng: number;
  name: string;
  phone: string;
  email?: string;
  instructions?: string;
}

interface CreatePidgePayload {
  orderId: string;
  orderNumber: string;
  pickup: PidgeAddress;
  dropoff: PidgeAddress;
  codAmount?: number;
  billAmount?: number;
  items?: Array<{ dishName: string; price: number; quantity: number }>;
}

export class PidgeService {
  private static cachedToken: string | null = null;
  private static tokenExpiryTime: number = 0;
  private static cachedConfigKey: string | null = null;
  private static lastLoginRawResponse: any = null;
  private static lastLoginHttpStatus: number | null = null;
  private static trackingSyncCooldown: Map<string, number> = new Map();

  static clearTokenCache() {
    this.cachedToken = null;
    this.tokenExpiryTime = 0;
    this.cachedConfigKey = null;
  }

  /**
   * Builds the public Pidge Live Map URL without prompting for phone/AWB.
   * Pidge's tracking frontend (`tracking.pidge.in`) reads `?t=<trackCode>` or `?id=<pidgeOrderId>`.
   */
  static buildTrackingPortalUrl(opts: {
    trackCode?: string | null;
    pidgeOrderId?: string | null;
    rawUrl?: string | null;
    isDev?: boolean;
  }): string | null {
    const base = opts.isDev ? "https://tracking.dev.pidge.in" : "https://tracking.pidge.in";
    if (opts.trackCode) {
      return `${base}/?t=${encodeURIComponent(opts.trackCode)}`;
    }
    if (opts.rawUrl) {
      if (opts.rawUrl.includes("?track_code=")) {
        return opts.rawUrl.replace("?track_code=", "?t=");
      }
      return opts.rawUrl;
    }
    if (opts.pidgeOrderId) {
      return `${base}/?id=${encodeURIComponent(opts.pidgeOrderId)}`;
    }
    return null;
  }

  static async getPublicConfigInfo() {
    const config = await this.getConfig();
    const isStaging = config.baseUrl.includes(".dev.");
    return {
      baseUrl: config.baseUrl,
      username: config.username,
      brandCode: config.brandCode,
      channel: config.channel,
      isStaging,
    };
  }

  private static async getConfig() {
    let apiUrl = process.env.PIDGE_API_URL || "";
    let username = process.env.PIDGE_USERNAME || "";
    let password = process.env.PIDGE_PASSWORD || "";
    let brandCode = process.env.PIDGE_BRAND_CODE || "MALASHREE";
    let brandName = process.env.PIDGE_BRAND_NAME || "Malashree Pure Veg";
    let channel = process.env.PIDGE_CHANNEL || "DIRECT";

    if (!apiUrl || !username || !password) {
      try {
        await connectToDatabase();
        const setting = await SystemSetting.findOne().lean();
        if (setting) {
          if (!apiUrl && (setting as any).pidgeApiUrl) apiUrl = (setting as any).pidgeApiUrl;
          if (!username && (setting as any).pidgeUsername) username = (setting as any).pidgeUsername;
          if (!password && (setting as any).pidgePassword) password = (setting as any).pidgePassword;
          if ((setting as any).pidgeBrandCode) brandCode = (setting as any).pidgeBrandCode;
        }
      } catch (e) {
        console.error("Error reading Pidge settings from DB:", e);
      }
    }

    return {
      baseUrl: (apiUrl || "https://store.dev.pidge.in").replace(/\/+$/, ""),
      username: username || "webhook_6_142_2070",
      password: password || "57c4a64f677aec",
      brandCode: brandCode || "MALASHREE",
      brandName: brandName || "Malashree Pure Veg",
      channel: channel || "DIRECT",
    };
  }

  /**
   * Fetches and caches a valid Bearer token via /v1.0/store/channel/vendor/login
   */
  static async getAuthToken(forceRefresh = false): Promise<string | null> {
    const now = Date.now();
    if (!forceRefresh && this.cachedToken && this.tokenExpiryTime > now) {
      return this.cachedToken;
    }

    const config = await this.getConfig();
    if (!config.username || !config.password) {
      return null;
    }

    const configKey = `${config.baseUrl}::${config.username}`;
    if (!forceRefresh && this.cachedToken && this.tokenExpiryTime > now && this.cachedConfigKey === configKey) {
      return this.cachedToken;
    }

    try {
      const res = await fetch(`${config.baseUrl}/v1.0/store/channel/vendor/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify({
          username: config.username,
          password: config.password,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        this.lastLoginHttpStatus = res.status;
        try {
          this.lastLoginRawResponse = JSON.parse(errText);
        } catch {
          this.lastLoginRawResponse = errText;
        }
        console.error(`Pidge login failed with HTTP ${res.status}:`, errText);
        return null;
      }

      const data = await res.json();
      this.lastLoginHttpStatus = res.status;
      this.lastLoginRawResponse = data;
      console.log("\n================ [PIDGE API: VENDOR LOGIN] ================");
      console.log("Endpoint:", `${config.baseUrl}/v1.0/store/channel/vendor/login`);
      console.log("Status:", res.status, res.statusText);
      console.log("Response Body:\n", JSON.stringify(data, null, 2));
      console.log("===========================================================\n");

      const token = data?.data?.token; // e.g. "Bearer c3Rrbjo0..."
      if (token) {
        this.cachedToken = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
        this.cachedConfigKey = configKey;
        // Cache token for 6 hours (standard expiration is 12-24 hours)
        this.tokenExpiryTime = now + 6 * 60 * 60 * 1000;
        return this.cachedToken;
      }
    } catch (err) {
      console.error("Pidge getAuthToken network error:", err);
    }

    return null;
  }

  /**
   * Returns fresh auth token along with the verbatim raw HTTP response from Pidge.
   */
  static async getAuthTokenWithRaw(forceRefresh = true) {
    const config = await this.getConfig();
    const token = await this.getAuthToken(forceRefresh);
    return {
      token,
      endpoint: `${config.baseUrl}/v1.0/store/channel/vendor/login`,
      httpStatus: this.lastLoginHttpStatus,
      rawResponse: this.lastLoginRawResponse,
      username: config.username,
      baseUrl: config.baseUrl,
    };
  }

  /**
   * Helper to perform authenticated requests to Pidge API with 401 retry handling
   */
  private static async request(endpoint: string, options: RequestInit = {}, retryOn401 = true): Promise<any> {
    const config = await this.getConfig();
    const token = await this.getAuthToken();

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...(options.headers as Record<string, string>),
    };

    if (token) {
      headers["Authorization"] = token;
    }

    const url = `${config.baseUrl}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;
    const res = await fetch(url, { ...options, headers });

    if (res.status === 401 && retryOn401) {
      console.warn("Pidge returned 401 Unauthorized. Refreshing token and retrying...");
      const freshToken = await this.getAuthToken(true);
      if (freshToken) {
        headers["Authorization"] = freshToken;
        const retryRes = await fetch(url, { ...options, headers });
        return retryRes;
      }
    }

    return res;
  }

  /**
   * Calculates distance between coordinates in kilometers (Haversine formula)
   */
  private static calculateDistanceKm(pickup: { lat: number; lng: number }, dropoff: { lat: number; lng: number }) {
    const R = 6371;
    const dLat = ((dropoff.lat - pickup.lat) * Math.PI) / 180;
    const dLng = ((dropoff.lng - pickup.lng) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((pickup.lat * Math.PI) / 180) *
        Math.cos((dropoff.lat * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 10) / 10 || 2.5;
  }

  /**
   * Estimates delivery serviceability, distance, duration and pricing directly via Pidge Hyperlocal APIs:
   * 1) POST /v1.0/store/channel/vendor/serviceability
   * 2) POST /v1.0/store/channel/vendor/estimate
   */
  static async estimateDelivery(pickup: { lat: number; lng: number }, dropoff: { lat: number; lng: number }) {
    const haversineDistKm = this.calculateDistanceKm(pickup, dropoff);
    const distanceMeters = Math.round(haversineDistKm * 1000);
    const config = await this.getConfig();

    const serviceabilityEndpoint = `${config.baseUrl}/v1.0/store/channel/vendor/serviceability`;
    const estimateEndpoint = `${config.baseUrl}/v1.0/store/channel/vendor/estimate`;

    let serviceabilityHttpStatus: number | null = null;
    let serviceabilityRaw: any = null;
    let serviceable = false;

    let estimateHttpStatus: number | null = null;
    let estimateRaw: any = null;

    // 1. Call Pidge /serviceability
    try {
      const res = await this.request("/v1.0/store/channel/vendor/serviceability", {
        method: "POST",
        body: JSON.stringify({
          pickup: { lat: pickup.lat, lng: pickup.lng },
          drop: { lat: dropoff.lat, lng: dropoff.lng },
          distance: distanceMeters,
          brand: {
            code: config.brandCode,
            name: config.brandName,
          },
        }),
      });

      if (res) {
        serviceabilityHttpStatus = res.status;
        const text = await res.text();
        try {
          serviceabilityRaw = JSON.parse(text);
        } catch {
          serviceabilityRaw = text;
        }

        console.log("\n============= [PIDGE API: SERVICEABILITY CHECK] =============");
        console.log("Endpoint:", serviceabilityEndpoint);
        console.log("Status:", res.status, res.statusText);
        console.log("Response Body:\n", JSON.stringify(serviceabilityRaw, null, 2));
        console.log("=============================================================\n");

        if (res.ok) {
          serviceable = serviceabilityRaw?.data?.serviceable !== false;
        }
      }
    } catch (err) {
      console.error("Pidge serviceability API error:", err);
    }

    // 2. Call Pidge /estimate (note: requires latitude/longitude keys, unlike /serviceability which uses lat/lng)
    try {
      const estRes = await this.request("/v1.0/store/channel/vendor/estimate", {
        method: "POST",
        body: JSON.stringify({
          pickup: { latitude: pickup.lat, longitude: pickup.lng },
          drop: { latitude: dropoff.lat, longitude: dropoff.lng },
        }),
      });

      if (estRes) {
        estimateHttpStatus = estRes.status;
        const estText = await estRes.text();
        try {
          estimateRaw = JSON.parse(estText);
        } catch {
          estimateRaw = estText;
        }

        console.log("\n================ [PIDGE API: ESTIMATE CHECK] ================");
        console.log("Endpoint:", estimateEndpoint);
        console.log("Status:", estRes.status, estRes.statusText);
        console.log("Response Body:\n", JSON.stringify(estimateRaw, null, 2));
        console.log("=============================================================\n");
      }
    } catch (err) {
      console.error("Pidge estimate API error:", err);
    }

    const estData = estimateRaw?.data;
    const hasRealEstimate =
      estimateHttpStatus !== null &&
      estimateHttpStatus >= 200 &&
      estimateHttpStatus < 300 &&
      estData &&
      typeof estData.minCost === "number";

    const distanceKm =
      typeof estData?.pickupToDropDistance === "number"
        ? Math.round((estData.pickupToDropDistance / 1000) * 100) / 100
        : haversineDistKm;

    const totalEtaSeconds =
      (Number(estData?.timeToAssign) || 0) +
      (Number(estData?.timeToPickup) || 0) +
      (Number(estData?.pickupToDropTime) || 0);

    const estimatedTimeMin = hasRealEstimate && totalEtaSeconds > 0
      ? Math.round(totalEtaSeconds / 60)
      : Math.round(15 + distanceKm * 5);

    return {
      serviceable,
      fee: hasRealEstimate ? estData.minCost : Math.max(30, Math.round(haversineDistKm * 12)),
      minCost: typeof estData?.minCost === "number" ? estData.minCost : null,
      maxCost: typeof estData?.maxCost === "number" ? estData.maxCost : null,
      distanceKm,
      pickupToDropDistanceMeters:
        typeof estData?.pickupToDropDistance === "number" ? estData.pickupToDropDistance : null,
      pickupToDropTimeSec:
        typeof estData?.pickupToDropTime === "number" ? estData.pickupToDropTime : null,
      timeToAssignSec:
        typeof estData?.timeToAssign === "number" ? estData.timeToAssign : null,
      timeToPickupSec:
        typeof estData?.timeToPickup === "number" ? estData.timeToPickup : null,
      estimatedTimeMin,
      isEstimateFallback: !hasRealEstimate,
      serviceabilityEndpoint,
      serviceabilityHttpStatus,
      serviceabilityRaw,
      estimateEndpoint,
      estimateHttpStatus,
      estimateRaw,
      rawResponse: {
        serviceability: serviceabilityRaw,
        estimate: estimateRaw,
      },
    };
  }

  /**
   * Queries live 3rd-party and Pidge partner quotes via POST /v1.0/store/channel/vendor/quote
   */
  static async getQuote(
    pickup: { lat: number; lng: number; pincode?: string },
    dropoff: { lat: number; lng: number; pincode?: string },
    codAmount = 0
  ) {
    const config = await this.getConfig();
    const endpoint = `${config.baseUrl}/v1.0/store/channel/vendor/quote`;
    const quotePayload = {
      pickup: {
        coordinates: {
          latitude: pickup.lat,
          longitude: pickup.lng,
        },
        pincode: pickup.pincode || "411027",
      },
      drop: [
        {
          ref: `QUOTE-${Date.now()}`,
          location: {
            coordinates: {
              latitude: dropoff.lat,
              longitude: dropoff.lng,
            },
            pincode: dropoff.pincode || "411027",
          },
          attributes: {
            cod_amount: codAmount,
            weight: 500,
            volumetric_weight: 225,
          },
        },
      ],
    };

    const res = await this.request("/v1.0/store/channel/vendor/quote", {
      method: "POST",
      body: JSON.stringify(quotePayload),
    });

    const httpStatus = res ? res.status : null;
    let rawResponse: any = null;
    if (res) {
      const text = await res.text();
      try {
        rawResponse = JSON.parse(text);
      } catch {
        rawResponse = text;
      }
      console.log("\n================= [PIDGE API: GET QUOTE] =================");
      console.log("Endpoint:", endpoint);
      console.log("Status:", res.status, res.statusText);
      console.log("Response Body:\n", JSON.stringify(rawResponse, null, 2));
      console.log("==========================================================\n");
    }

    return {
      ok: Boolean(res && res.ok),
      endpoint,
      httpStatus,
      requestPayload: quotePayload,
      rawResponse,
      quotes: rawResponse?.data || null,
    };
  }

  /**
   * Creates a hyperlocal delivery order on Pidge.
   */
  static async createDeliveryTask(
    payload: CreatePidgePayload,
    onCreated?: (pidgeOrderId: string) => Promise<void>,
  ) {
    const config = await this.getConfig();
    const cleanPhone = (p?: string) => (p || "").replace(/[^0-9]/g, "").slice(-10) || "9876543210";
    // Pidge user type 6 = aggregator (allows `brand`), type 4 = direct brand vendor (rejects `brand`)
    const isAggregatorAccount = config.username.split("_")[1] === "6";

    const totalQty = (payload.items || []).reduce((sum, i) => sum + (Number(i.quantity) || 1), 0) || 1;
    const pickupInstr =
      payload.pickup.instructions || `Malashree Kitchen Pickup Desk · Order #${payload.orderNumber}`;
    const dropoffInstr = payload.dropoff.instructions || "Customer Doorstep Delivery";

    const pidgePayload: Record<string, any> = {
      ...(isAggregatorAccount
        ? {
            brand: {
              code: config.brandCode,
              name: config.brandName,
            },
          }
        : {}),
      channel: config.channel,
      sender_detail: {
        address: {
          address_line_1: payload.pickup.address || "Malashree Pure Veg, Kunal Icon Road",
          address_line_2: payload.pickup.addressLine2 || "Pimple Saudagar",
          city: payload.pickup.city || "Pune",
          state: payload.pickup.state || "Maharashtra",
          country: "India",
          pincode: payload.pickup.pincode || "411027",
          latitude: payload.pickup.lat,
          longitude: payload.pickup.lng,
          instructions_to_reach: pickupInstr,
        },
        name: payload.pickup.name || config.brandName,
        mobile: cleanPhone(payload.pickup.phone),
        email: payload.pickup.email || "orders@malashree.in",
      },
      poc_detail: {
        name: payload.pickup.name || "Kitchen Manager",
        mobile: cleanPhone(payload.pickup.phone),
        email: payload.pickup.email || "orders@malashree.in",
      },
      trips: [
        {
          receiver_detail: {
            address: {
              address_line_1: payload.dropoff.address || "Customer Address",
              address_line_2: payload.dropoff.addressLine2 || "",
              city: payload.dropoff.city || "Pune",
              state: payload.dropoff.state || "Maharashtra",
              country: "India",
              pincode: payload.dropoff.pincode || "411027",
              latitude: payload.dropoff.lat,
              longitude: payload.dropoff.lng,
              instructions_to_reach: dropoffInstr,
            },
            name: payload.dropoff.name || "Valued Customer",
            mobile: cleanPhone(payload.dropoff.phone),
            email: payload.dropoff.email || "customer@malashree.in",
          },
          packages: [
            {
              label: `Order #${payload.orderNumber} (${totalQty} item${totalQty === 1 ? "" : "s"})`,
              quantity: totalQty,
              dead_weight: Math.max(300, totalQty * 250),
              volumetric_weight: Math.max(200, totalQty * 200),
              length: 5,
              breadth: 5,
              height: 4,
            },
          ],
          source_order_id: payload.orderNumber,
          reference_id: `REF-${payload.orderNumber}`,
          cod_amount: payload.codAmount || 0,
          bill_amount: payload.billAmount || 100,
          order_category: "food",
          products: (payload.items || []).map((item) => ({
            name: item.dishName,
            price: item.price,
            quantity: item.quantity,
          })),
        },
      ],
    };

    const createEndpoint = `${config.baseUrl}/v1.0/store/channel/vendor/order`;

    try {
      const res = await this.request("/v1.0/store/channel/vendor/order", {
        method: "POST",
        body: JSON.stringify(pidgePayload),
      });

      if (res && res.ok) {
        const data = await res.json();
        console.log("\n================ [PIDGE API: CREATE ORDER] ================");
        console.log("Endpoint:", createEndpoint);
        console.log("Order Number:", payload.orderNumber);
        console.log("Status:", res.status, res.statusText);
        console.log("Response Body:\n", JSON.stringify(data, null, 2));
        console.log("===========================================================\n");

        // Response format is { "data": { "{source_order_id}": "{pidge_id}" } }
        const pidgeOrderId =
          data?.data?.[payload.orderNumber] || (Object.values(data?.data || {})[0] as string);

        if (pidgeOrderId) {
          await onCreated?.(pidgeOrderId);
          // Immediately fetch the newly created order from Pidge to capture actual live status & fulfillment object
          let trackCode: string | null = null;
          let directTrackUrl: string | null = null;
          let pidgeStatus: string | null = null;
          let riderName: string | null = null;
          let riderPhone: string | null = null;
          let getOrderEndpoint: string | null = null;
          let getOrderHttpStatus: number | null = null;
          let rawOrderDetails: any = null;

          try {
            const statusInfo = await this.getOrderStatusRaw(pidgeOrderId);
            getOrderEndpoint = statusInfo.endpoint;
            getOrderHttpStatus = statusInfo.httpStatus;
            rawOrderDetails = statusInfo.rawResponse;

            const orderData = statusInfo.data;
            if (orderData) {
              pidgeStatus =
                orderData?.fulfillment?.status ||
                (orderData?.status ? String(orderData.status).toUpperCase() : null);
              trackCode = orderData?.fulfillment?.track_code || null;
              directTrackUrl =
                orderData?.fulfillment?.tracking_link ||
                orderData?.fulfillment?.tracking_url ||
                orderData?.tracking_link ||
                null;
              riderName =
                orderData?.fulfillment?.rider?.name ||
                orderData?.fulfillment?.driver?.name ||
                null;
              riderPhone =
                orderData?.fulfillment?.rider?.mobile ||
                orderData?.fulfillment?.rider?.phone ||
                orderData?.fulfillment?.driver?.mobile ||
                null;
            }
          } catch (e) {
            console.warn("Could not immediately fetch initial Pidge status:", e);
          }

          const isDev = config.baseUrl.includes(".dev.");
          const trackingUrl =
            directTrackUrl ||
            this.buildTrackingPortalUrl({ trackCode, pidgeOrderId, isDev });

          return {
            success: true,
            endpoint: createEndpoint,
            httpStatus: res.status,
            requestPayload: pidgePayload,
            pidgeOrderId,
            trackingUrl,
            trackCode,
            status: pidgeStatus || "PENDING",
            riderName,
            riderPhone,
            rawCreateResponse: data,
            getOrderEndpoint,
            getOrderHttpStatus,
            rawOrderDetails,
          };
        }
      } else if (res) {
        const errorText = await res.text();
        console.error("\n================ [PIDGE API: CREATE ORDER FAILED] ================");
        console.error("Endpoint:", createEndpoint);
        console.error("Status:", res.status, res.statusText);
        console.error("Error Response:\n", errorText);
        console.error("==================================================================\n");
        throw new Error(`Pidge order creation failed (${res.status}): ${errorText}`);
      }
    } catch (err: any) {
      console.error("Pidge order creation error:", err);
      throw err;
    }

    throw new Error("Failed to create order on Pidge: Unknown error");
  }

  /**
   * Retrieves raw HTTP response and parsed order details from Pidge.
   * Supports optional Pidge staging simulator query (?dummy_status=...) when explicitly passed.
   */
  static async getOrderStatusRaw(pidgeOrderId: string, dummyStatus?: string) {
    const config = await this.getConfig();
    const path = dummyStatus
      ? `/v1.0/store/channel/vendor/order/${pidgeOrderId}?dummy_status=${encodeURIComponent(dummyStatus)}`
      : `/v1.0/store/channel/vendor/order/${pidgeOrderId}`;
    const fullEndpoint = `${config.baseUrl}${path}`;

    const res = await this.request(path, {
      method: "GET",
    });

    const httpStatus = res ? res.status : null;
    let rawResponse: any = null;

    if (res) {
      const text = await res.text();
      try {
        rawResponse = JSON.parse(text);
      } catch {
        rawResponse = text;
      }

      console.log(
        dummyStatus
          ? `\n======== [PIDGE STAGING SIMULATOR GET (?dummy_status=${dummyStatus})] ========`
          : "\n============= [PIDGE API: GET ORDER STATUS] ============="
      );
      console.log("Endpoint:", fullEndpoint);
      console.log("Status:", res.status, res.statusText);
      console.log("Response Body:\n", JSON.stringify(rawResponse, null, 2));
      console.log("=========================================================\n");
    }

    return {
      ok: Boolean(res && res.ok),
      endpoint: fullEndpoint,
      httpStatus,
      rawResponse,
      data: res && res.ok ? rawResponse?.data || null : null,
    };
  }

  /**
   * Retrieves order status and fulfillment information from Pidge
   */
  static async getOrderStatus(pidgeOrderId: string) {
    const res = await this.getOrderStatusRaw(pidgeOrderId);
    return res.data;
  }

  /**
   * Fetches latest status, Pidge tracking link (track_code), rider details, and live rider coordinates
   * from Pidge for an active order (throttled to avoid excessive API calls during polling).
   */
  static async syncOrderTrackingFromPidge(
    order: any,
    forceSync = false,
  ): Promise<{
    pidgeStatus?: string | null;
    pidgeTrackingUrl?: string | null;
    pidgeTrackCode?: string | null;
    pidgeCarrierName?: string | null;
    pidgeRiderName?: string | null;
    pidgeRiderPhone?: string | null;
    driverCoords?: { lat: number; lng: number } | null;
  } | null> {
    if (!order?.pidgeOrderId) return null;
    if (order.orderStatus === "delivered" || order.orderStatus === "cancelled") return null;

    const pidgeOrderId = String(order.pidgeOrderId);
    const now = Date.now();
    const lastSync = this.trackingSyncCooldown.get(pidgeOrderId) || 0;
    if (!forceSync && now - lastSync < 10_000) {
      return null;
    }
    this.trackingSyncCooldown.set(pidgeOrderId, now);

    try {
      const res = await this.getOrderStatusRaw(pidgeOrderId);
      const data = res?.data;
      if (!res?.ok || !data) return null;

      const fulfillment = data.fulfillment || {};
      const statusRaw = fulfillment.status || (data.status ? String(data.status).toUpperCase() : null);
      const trackCode = fulfillment.track_code || null;
      const carrierName = fulfillment.channel?.name || null;
      const riderName =
        fulfillment.rider?.name ||
        fulfillment.driver?.name ||
        null;
      const riderPhone =
        fulfillment.rider?.mobile ||
        fulfillment.rider?.phone ||
        fulfillment.driver?.mobile ||
        fulfillment.driver?.phone ||
        null;

      const config = await this.getConfig();
      // Read strictly rider/driver GPS telemetry (never fulfillment.location which can mirror dropoff/event coords)
      const rawLat =
        fulfillment.rider?.latitude ??
        fulfillment.rider?.lat ??
        fulfillment.driver?.latitude ??
        fulfillment.driver?.lat;
      const rawLng =
        fulfillment.rider?.longitude ??
        fulfillment.rider?.lng ??
        fulfillment.driver?.longitude ??
        fulfillment.driver?.lng;

      let latNum = rawLat !== undefined && rawLat !== null ? Number(rawLat) : NaN;
      let lngNum = rawLng !== undefined && rawLng !== null ? Number(rawLng) : NaN;

      // Also check Pidge's public rider-location telemetry endpoint when fulfillment is active and rider is assigned
      const isTerminalPidgeStatus =
        statusRaw === "CANCELLED" || statusRaw === "DELIVERED" || statusRaw === "DISPOSED" || statusRaw === "LOST";
      if ((Number.isNaN(latNum) || Number.isNaN(lngNum) || latNum === 0) && !isTerminalPidgeStatus && riderName) {
        try {
          const locRes = await fetch(
            `${config.baseUrl}/v1.0/store/tracking/rider-location?id=${encodeURIComponent(pidgeOrderId)}`,
            { headers: { Accept: "application/json" } },
          );
          if (locRes.ok) {
            const locJson = await locRes.json();
            const lLat = Number(locJson?.data?.latitude);
            const lLng = Number(locJson?.data?.longitude);
            if (!Number.isNaN(lLat) && !Number.isNaN(lLng) && lLat !== 0 && lLng !== 0) {
              latNum = lLat;
              lngNum = lLng;
            }
          }
        } catch {}
      }

      const custLat = Number(order.deliveryAddress?.latitude);
      const custLng = Number(order.deliveryAddress?.longitude);
      const matchesCustomerDrop =
        !Number.isNaN(custLat) &&
        !Number.isNaN(custLng) &&
        Math.abs(latNum - custLat) < 0.00025 &&
        Math.abs(lngNum - custLng) < 0.00025 &&
        statusRaw !== "REACHED_DELIVERY" &&
        statusRaw !== "DELIVERED";

      const driverCoords =
        !isTerminalPidgeStatus &&
        !matchesCustomerDrop &&
        !Number.isNaN(latNum) &&
        !Number.isNaN(lngNum) &&
        latNum !== 0 &&
        lngNum !== 0
          ? { lat: latNum, lng: lngNum }
          : null;

      const isDev = config.baseUrl.includes(".dev.");
      const directTrackUrl =
        fulfillment.tracking_link || fulfillment.tracking_url || data.tracking_link || null;
      const pidgeTrackingUrl =
        directTrackUrl ||
        this.buildTrackingPortalUrl({
          trackCode: trackCode || order.pidgeTrackCode,
          pidgeOrderId,
          rawUrl: order.pidgeTrackingUrl,
          isDev,
        });

      // Persist changes to Order if updated on Pidge
      const updates: Record<string, any> = {};
      if (statusRaw && statusRaw !== order.pidgeStatus) updates.pidgeStatus = statusRaw;
      if (trackCode && trackCode !== order.pidgeTrackCode) updates.pidgeTrackCode = trackCode;
      if (carrierName && carrierName !== order.pidgeCarrierName) updates.pidgeCarrierName = carrierName;
      if (pidgeTrackingUrl && pidgeTrackingUrl !== order.pidgeTrackingUrl) updates.pidgeTrackingUrl = pidgeTrackingUrl;
      if (riderName && riderName !== order.pidgeRiderName) updates.pidgeRiderName = riderName;
      if (riderPhone && riderPhone !== order.pidgeRiderPhone) updates.pidgeRiderPhone = riderPhone;
      if (driverCoords) {
        updates.pidgeDriverLat = driverCoords.lat;
        updates.pidgeDriverLng = driverCoords.lng;
        updates.pidgeDriverUpdatedAt = new Date();
      }

      if (statusRaw === "OUT_FOR_DELIVERY" || statusRaw === "PICKED_UP" || statusRaw === "REACHED_DELIVERY") {
        if (order.orderStatus !== "out_for_delivery" && order.orderStatus !== "delivered") {
          updates.orderStatus = "out_for_delivery";
          if (!order.pickedUpTime) updates.pickedUpTime = new Date();
        }
      } else if (statusRaw === "DELIVERED") {
        updates.orderStatus = "delivered";
        if (!order.actualDeliveryTime) updates.actualDeliveryTime = new Date();
      } else if (statusRaw === "CANCELLED" || statusRaw === "DISPOSED" || statusRaw === "LOST") {
        updates.orderStatus = "cancelled";
      }

      if (Object.keys(updates).length > 0) {
        await Order.findByIdAndUpdate(order._id, updates);
      }

      return {
        pidgeStatus: updates.pidgeStatus ?? order.pidgeStatus ?? statusRaw,
        pidgeTrackingUrl,
        pidgeTrackCode: trackCode || order.pidgeTrackCode || null,
        pidgeCarrierName: carrierName || order.pidgeCarrierName || null,
        pidgeRiderName: riderName || order.pidgeRiderName || null,
        pidgeRiderPhone: riderPhone || order.pidgeRiderPhone || null,
        driverCoords:
          driverCoords ||
          (order.pidgeDriverLat && order.pidgeDriverLng
            ? { lat: order.pidgeDriverLat, lng: order.pidgeDriverLng }
            : null),
      };
    } catch (err) {
      console.warn("syncOrderTrackingFromPidge notice:", err);
      return null;
    }
  }

  /**
   * Books Pidge for new checkout orders without switching an existing courier.
   */
  static async dispatchAutomatically(orderId: string) {
    try {
      await withDeliveryLock(orderId, async () => {
        const [order, settings] = await Promise.all([
          Order.findOne({
            _id: orderId,
            orderStatus: { $in: ["placed", "accepted", "preparing", "ready"] },
            pidgeOrderId: null,
            driverId: null,
            $or: [
              { "shadowfax.orderId": null, "shadowfax.status": { $ne: SHADOWFAX_BOOKING_UNKNOWN } },
              { "shadowfax.status": "CANCELLED" },
            ],
          }).lean(),
          SystemSetting.findOne().select("pidgeIntegrationActive").lean(),
        ]);
        if (!order || settings?.pidgeIntegrationActive === false) return;

        try {
          const { baseUrl } = await this.getConfig();
          await verifyDeliveryPayment(order, !baseUrl.includes(".dev."));
          await this.dispatchOrderToPidge(orderId);
        } catch (error) {
          console.warn("Pidge automatic dispatch failed", orderId, error instanceof Error ? error.message : "Unknown error");
          const pidgeDispatchError = error instanceof DeliveryPaymentError
            ? error.message
            : "Pidge booking could not be confirmed. Check Pidge before retrying.";
          await Order.updateOne(
            { _id: orderId, pidgeOrderId: null },
            { $set: { pidgeDispatchError } },
          );
        }
      });
    } catch (error) {
      console.warn("Pidge automatic dispatch could not run", orderId, error instanceof Error ? error.message : "Unknown error");
    }
  }

  /**
   * Synchronizes an existing order with Pidge dispatch system.
   */
  static async dispatchOrderToPidge(orderId: string) {
    await connectToDatabase();

    // Ensure models are initialized in Mongoose registry
    if (!Kitchen || !User) {
      console.warn("Kitchen or User model not loaded");
    }

    const [order, sysSettings] = await Promise.all([
      Order.findById(orderId)
        .populate({ path: "kitchen", populate: { path: "manager", select: "name phone email" } })
        .populate("customer", "name phone email")
        .lean() as Promise<any>,
      SystemSetting.findOne().lean() as Promise<any>,
    ]);
    if (!order) throw new Error("Order not found");

    const kitchen: any = order.kitchen || {};
    const manager: any = kitchen.manager || {};
    const customer: any = order.customer || {};

    // Safely extract GeoJSON [lng, lat] with swap guard for Indian coordinates
    let kitchenLat = 18.5987;
    let kitchenLng = 73.7978;
    const rawKCoords = kitchen?.location?.coordinates;
    if (Array.isArray(rawKCoords) && rawKCoords.length >= 2) {
      const c0 = Number(rawKCoords[0]);
      const c1 = Number(rawKCoords[1]);
      if (!Number.isNaN(c0) && !Number.isNaN(c1)) {
        if (c0 < 50 && c1 > 60) {
          kitchenLat = c0;
          kitchenLng = c1;
        } else {
          kitchenLat = c1;
          kitchenLng = c0;
        }
      }
    }

    const deliveryAddr: any = order.deliveryAddress || {};
    const fullDropoffAddress =
      deliveryAddr.fullAddress ||
      [deliveryAddr.street, deliveryAddr.city, deliveryAddr.state, deliveryAddr.zipCode]
        .filter(Boolean)
        .join(", ") ||
      "Pimple Saudagar, Pune";

    // Use real dropoff coordinates if stored on order; otherwise geocode the full address before falling back
    let dropLat = typeof deliveryAddr.latitude === "number" ? deliveryAddr.latitude : NaN;
    let dropLng = typeof deliveryAddr.longitude === "number" ? deliveryAddr.longitude : NaN;

    if (Number.isNaN(dropLat) || Number.isNaN(dropLng)) {
      const geocoded = await geocodePuneAddress(fullDropoffAddress);
      if (geocoded) {
        dropLat = geocoded.lat;
        dropLng = geocoded.lng;
      } else {
        dropLat = kitchenLat + 0.005;
        dropLng = kitchenLng + 0.005;
      }
    }

    const pickupPincode = extractPincode(kitchen.address, kitchen.code);
    const dropPincode = extractPincode(
      `${deliveryAddr.zipCode || ""} ${fullDropoffAddress}`,
      kitchen.code
    );

    const pickupPhone =
      kitchen.phone ||
      kitchen.contact ||
      manager.phone ||
      sysSettings?.supportPhone ||
      "9876543210";

    const dropoffPhone = deliveryAddr.contactPhone || customer.phone || "9876543210";

    const result = await this.createDeliveryTask({
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      pickup: {
        name: kitchen.name || "Malashree Pure Veg",
        phone: pickupPhone,
        email: manager.email || sysSettings?.supportEmail || "orders@malashree.in",
        address: kitchen.address || "Kunal Icon Road, Pimple Saudagar, Pune",
        addressLine2: kitchen.area || "Pune",
        city: "Pune",
        state: "Maharashtra",
        pincode: pickupPincode,
        lat: kitchenLat,
        lng: kitchenLng,
        instructions: `Malashree ${kitchen.name || "Kitchen"} Counter · Order #${order.orderNumber}`,
      },
      dropoff: {
        name: customer.name || "Customer",
        phone: dropoffPhone,
        email: customer.email || "customer@malashree.in",
        address: deliveryAddr.street || fullDropoffAddress,
        addressLine2: `${deliveryAddr.city || "Pune"}, ${deliveryAddr.state || "Maharashtra"}`,
        city: deliveryAddr.city || "Pune",
        state: deliveryAddr.state || "Maharashtra",
        pincode: dropPincode,
        lat: dropLat,
        lng: dropLng,
        instructions: order.specialInstructions || "Customer Doorstep Delivery",
      },
      codAmount: order.paymentMethod === "cash" ? order.grandTotal : 0,
      billAmount: order.paymentWaivedAmount ?? order.grandTotal,
      items: (order.items || []).map((i: any) => ({
        dishName: i.dishName,
        price: i.price,
        quantity: i.quantity,
      })),
    }, async (pidgeOrderId) => {
      await Order.updateOne({ _id: orderId }, {
        $set: { pidgeOrderId, pidgeStatus: "PENDING" },
        $unset: { pidgeDispatchError: 1 },
      });
    });

    // If Pidge left the order as PENDING (channel auto-allocate disabled), automatically allocate via /order/fulfill
    let autoAllocNote: string | null = null;
    let finalStatus = result.status;
    let finalTrackCode = result.trackCode || null;
    let finalTrackingUrl = result.trackingUrl || null;
    let finalRiderName = result.riderName || null;
    let finalRiderPhone = result.riderPhone || null;
    let finalCarrierName: string | null = null;

    if (!finalTrackCode || String(finalStatus).toUpperCase() === "PENDING") {
      const alloc = await this.autoAllocateOrder(
        result.pidgeOrderId,
        { lat: kitchenLat, lng: kitchenLng, pincode: pickupPincode },
        { lat: dropLat, lng: dropLng, pincode: dropPincode },
        order.paymentMethod === "cash" ? order.grandTotal : 0,
      );
      if (alloc.allocated) {
        finalStatus = alloc.status || finalStatus;
        finalTrackCode = alloc.trackCode || finalTrackCode;
        finalTrackingUrl = alloc.trackingUrl || finalTrackingUrl;
        finalRiderName = alloc.riderName || finalRiderName;
        finalRiderPhone = alloc.riderPhone || finalRiderPhone;
        finalCarrierName = alloc.carrierName || null;
        autoAllocNote = `Auto-allocated via ${alloc.carrierName || "Pidge 3PL"} (₹${alloc.price ?? "-"})`;
      } else if (alloc.reason) {
        autoAllocNote = `Auto-allocation note: ${alloc.reason}`;
      }
    }

    await Order.findByIdAndUpdate(orderId, {
      pidgeOrderId: result.pidgeOrderId,
      pidgeTrackingUrl: finalTrackingUrl,
      pidgeTrackCode: finalTrackCode,
      pidgeCarrierName: finalCarrierName,
      pidgeStatus: finalStatus,
      pidgeRiderName: finalRiderName,
      pidgeRiderPhone: finalRiderPhone,
      $push: {
        timeline: {
          status: order.orderStatus || "placed",
          time: new Date(),
          updatedBy: "System (Pidge Dispatch)",
          role: "system",
          remarks: `Order dispatched to Pidge (ID: ${result.pidgeOrderId}). Pickup: ${kitchen.name} -> Drop: ${fullDropoffAddress}${autoAllocNote ? ` · ${autoAllocNote}` : ""}`,
        },
      },
    });

    return {
      ...result,
      status: finalStatus,
      trackCode: finalTrackCode,
      trackingUrl: finalTrackingUrl,
      riderName: finalRiderName,
      riderPhone: finalRiderPhone,
      carrierName: finalCarrierName,
      autoAllocNote,
    };
  }

  /**
   * Queries Pidge /quote for available 3PL / PPN carriers and calls /v1.0/store/channel/vendor/order/fulfill
   * so orders allocate automatically right at checkout without manual dashboard clicks.
   */
  static async autoAllocateOrder(
    pidgeOrderId: string,
    pickup: { lat: number; lng: number; pincode?: string },
    dropoff: { lat: number; lng: number; pincode?: string },
    codAmount = 0,
  ): Promise<{
    allocated: boolean;
    carrierName?: string | null;
    service?: string | null;
    price?: number | null;
    status?: string | null;
    trackCode?: string | null;
    trackingUrl?: string | null;
    riderName?: string | null;
    riderPhone?: string | null;
    reason?: string;
  }> {
    try {
      const config = await this.getConfig();
      const quoteRes = await this.getQuote(pickup, dropoff, codAmount);
      const rawItems = Array.isArray(quoteRes?.quotes?.items) ? quoteRes.quotes.items : [];

      const validQuotes = rawItems
        .filter(
          (item: any) =>
            !item?.error &&
            item?.service &&
            item?.network_id !== undefined &&
            typeof item?.quote?.price === "number",
        )
        .sort((a: any, b: any) => Number(a.quote.price) - Number(b.quote.price));

      if (validQuotes.length === 0) {
        return { allocated: false, reason: "No 3PL partner quote returned by Pidge for this route." };
      }

      let lastErr = "Allocation rejected by Pidge.";
      // Brief pause so Pidge finishes indexing newly created pidgeOrderId before /order/fulfill
      await new Promise((r) => setTimeout(r, 1400));

      for (const candidate of validQuotes.slice(0, 3)) {
        const fulfillBody = {
          service: candidate.service,
          ids: [pidgeOrderId],
          pickup_now: candidate.pickup_now !== false,
          network_id: candidate.network_id,
        };

        let fulfillRes = await this.request("/v1.0/store/channel/vendor/order/fulfill", {
          method: "POST",
          body: JSON.stringify(fulfillBody),
        });

        let txt = fulfillRes ? await fulfillRes.text() : "";
        if (fulfillRes && !fulfillRes.ok && txt.toLowerCase().includes("invalid order")) {
          await new Promise((r) => setTimeout(r, 1500));
          fulfillRes = await this.request("/v1.0/store/channel/vendor/order/fulfill", {
            method: "POST",
            body: JSON.stringify(fulfillBody),
          });
          txt = fulfillRes ? await fulfillRes.text() : "";
        }
        let parsed: any = txt;
        try {
          parsed = JSON.parse(txt);
        } catch {}

        if (fulfillRes && fulfillRes.ok) {
          // Fetch updated fulfillment details immediately
          const statusInfo = await this.getOrderStatusRaw(pidgeOrderId);
          const od = statusInfo?.data;
          const ff = od?.fulfillment || {};
          const trackCode = ff.track_code || null;
          const isDev = config.baseUrl.includes(".dev.");
          const directUrl = ff.tracking_link || ff.tracking_url || od?.tracking_link || null;
          const trackingUrl =
            directUrl || this.buildTrackingPortalUrl({ trackCode, pidgeOrderId, isDev });

          return {
            allocated: true,
            carrierName: ff.channel?.name || candidate.network_name || candidate.service,
            service: candidate.service,
            price: Number(candidate.quote.price),
            status: ff.status || (od?.status ? String(od.status).toUpperCase() : "CREATED"),
            trackCode,
            trackingUrl,
            riderName: ff.rider?.name || ff.driver?.name || null,
            riderPhone: ff.rider?.mobile || ff.rider?.phone || ff.driver?.mobile || null,
          };
        }

        lastErr =
          parsed?.error?.message ||
          parsed?.message ||
          `Fulfill rejected (${fulfillRes?.status || "network"}): ${txt.slice(0, 140)}`;
        console.warn(`Pidge auto-allocate candidate ${candidate.network_name} failed:`, lastErr);
      }

      return { allocated: false, reason: lastErr };
    } catch (err: any) {
      return { allocated: false, reason: err?.message || "Auto-allocate failed" };
    }
  }

  /**
   * Cancels a Pidge delivery task.
   */
  static async cancelDelivery(pidgeOrderId: string, reason = "Cancelled by store") {
    const config = await this.getConfig();
    const endpoint = `${config.baseUrl}/v1.0/store/channel/vendor/${pidgeOrderId}/cancel`;

    try {
      const res = await this.request(`/v1.0/store/channel/vendor/${pidgeOrderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });

      const httpStatus = res ? res.status : null;
      let rawResponse: any = null;

      if (res) {
        const text = await res.text();
        try {
          rawResponse = JSON.parse(text);
        } catch {
          rawResponse = text;
        }
      }

      if (res && res.ok) {
        console.log("\n============== [PIDGE API: CANCEL ORDER] ==============");
        console.log("Endpoint:", endpoint);
        console.log("Status:", res.status, res.statusText);
        console.log("Response Body:\n", JSON.stringify(rawResponse, null, 2));
        console.log("=======================================================\n");
        return { success: true, endpoint, httpStatus, rawResponse, data: rawResponse };
      }

      console.warn("Pidge cancel order responded with:", httpStatus, rawResponse);
      return { success: false, endpoint, httpStatus, rawResponse };
    } catch (err: any) {
      console.error("Pidge cancel order error:", err);
      return { success: false, endpoint, httpStatus: null, rawResponse: err?.message || "Network error" };
    }
  }
}
