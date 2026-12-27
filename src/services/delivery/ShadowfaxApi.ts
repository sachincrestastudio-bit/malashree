const origins = {
  staging: "https://hlbackend.staging.shadowfax.in",
  production: "https://api.shadowfax.in",
};

export class ShadowfaxApiError extends Error {
  constructor(message: string, readonly definitiveRejection = false) {
    super(message);
  }
}

export type ShadowfaxUpdate = {
  sfx_order_id?: string | number;
  client_order_id?: string;
  order_details?: { client_order_id?: string };
  order_status?: string;
  status?: string;
  track_url?: string;
  track?: string;
  dispatch_time?: string;
  delivery_time?: string;
};

export function shadowfaxConfig() {
  const token = process.env.SHADOWFAX_API_TOKEN?.trim();
  const clientCode = process.env.SHADOWFAX_CLIENT_CODE?.trim();
  if (!token || !clientCode) throw new Error("Shadowfax API token and client code are required.");
  return { token, clientCode, production: process.env.SHADOWFAX_ENV === "production" };
}

export async function shadowfaxRequest<T>(path: string, method = "GET", body?: object): Promise<T> {
  const { token, production } = shadowfaxConfig();
  let response: Response;
  try {
    response = await fetch(`${production ? origins.production : origins.staging}${path}`, {
      method,
      headers: { Authorization: `Token ${token}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new ShadowfaxApiError("Shadowfax did not respond.");
  }

  if (!response.ok) {
    const details = await response.text().catch(() => "");
    const rejected = [400, 401, 403, 422, 429].includes(response.status) &&
      !/duplicate|already|conflict/i.test(details);
    throw new ShadowfaxApiError(`Shadowfax returned HTTP ${response.status}.`, rejected);
  }
  try {
    return await response.json() as T;
  } catch {
    throw new ShadowfaxApiError("Shadowfax returned an unreadable response.");
  }
}

export function shadowfaxTrackingUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname.endsWith(".shadowfax.in") && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    return undefined;
  }
}
