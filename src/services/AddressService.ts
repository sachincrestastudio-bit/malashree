export class AddressService {
  /**
   * Validates a raw address string and converts it to a structured format without truncating
   * building, road, or locality details. Extracts 6-digit Indian pincode when present.
   */
  static validateAndFormat(
    addressString: string | undefined | null,
    coords?: { lat?: number | null; lng?: number | null },
    contactPhone?: string | null,
    exactAddressOverride?: string | null,
    googleAddress?: string | null,
  ) {
    const rawExact = (exactAddressOverride || "").trim();
    const rawGoogle = (googleAddress || "").trim();
    const combinedRaw =
      rawExact || rawGoogle
        ? [rawExact, rawGoogle].filter(Boolean).join(", ")
        : (addressString || "").trim();

    if (!combinedRaw) {
      return null;
    }

    const fullAddress = combinedRaw;

    // Extract 6-digit Indian pincode if present anywhere in the address
    const pinMatch = fullAddress.match(/\b(\d{6})\b/);
    const zipCode = pinMatch ? pinMatch[1] : "411027";

    // Remove pincode from comma segments to parse city/state cleanly while keeping full street
    const cleanedForParts = fullAddress.replace(/\b\d{6}\b/g, "").replace(/,\s*,/g, ",").trim();
    const parts = cleanedForParts
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const lastPart = parts[parts.length - 1]?.toLowerCase() || "";
    const hasMaharashtra = parts.some((p) => /maharashtra|\bmh\b/i.test(p));
    const hasPune = parts.some((p) => /pune|pimpri|chinchwad|pcmc/i.test(p));

    const city = hasPune
      ? "Pune"
      : parts.length >= 2 && !/maharashtra|\bmh\b|india/i.test(lastPart)
        ? parts[parts.length - 1]
        : "Pune";

    const state = hasMaharashtra ? "Maharashtra" : "Maharashtra";

    // Preserve the exact user-entered street verbatim when provided
    const streetParts = parts.filter(
      (p) => !/^(maharashtra|mh|india)$/i.test(p)
    );
    if (streetParts.length > 1 && /^(pune|pune city)$/i.test(streetParts[streetParts.length - 1])) {
      streetParts.pop();
    }
    const street = rawExact || (streetParts.length > 0 ? streetParts.join(", ") : fullAddress);

    return {
      label: "home",
      fullAddress,
      street,
      city,
      state,
      zipCode,
      ...(typeof coords?.lat === "number" && !Number.isNaN(coords.lat)
        ? { latitude: coords.lat }
        : {}),
      ...(typeof coords?.lng === "number" && !Number.isNaN(coords.lng)
        ? { longitude: coords.lng }
        : {}),
      ...(contactPhone?.trim() ? { contactPhone: contactPhone.trim() } : {}),
    };
  }
}
