"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { LocateFixed } from "lucide-react";

interface LocationPoint {
  lat: number;
  lng: number;
  label?: string;
  sublabel?: string;
}

interface DeliveryMapProps {
  kitchenLocation?: LocationPoint;
  customerLocation?: LocationPoint;
  driverLocation?: LocationPoint;
  height?: string;
  theme?: "dark" | "light";
  onRouteInfo?: (info: { distanceKm: number; durationMin: number }) => void;
}

export default function DeliveryMapInner({
  kitchenLocation,
  customerLocation,
  driverLocation,
  height = "360px",
  theme = "dark",
  onRouteInfo,
}: DeliveryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const boundsRef = useRef<L.LatLngBounds | null>(null);
  const lastRouteKeyRef = useRef<string>("");
  const onRouteInfoRef = useRef(onRouteInfo);
  onRouteInfoRef.current = onRouteInfo;
  const [roadDurationMin, setRoadDurationMin] = useState<number | null>(null);

  const handleRecenter = () => {
    if (mapRef.current && boundsRef.current && boundsRef.current.isValid()) {
      mapRef.current.fitBounds(boundsRef.current, { padding: [55, 55], maxZoom: 16, animate: true });
    }
  };

  useEffect(() => {
    if (!containerRef.current) return;

    if (!mapRef.current) {
      const map = L.map(containerRef.current, {
        zoomControl: true,
        attributionControl: false,
      });

      const cartoKey = process.env.NEXT_PUBLIC_CARTO_API_KEY;
      const keyQuery = cartoKey ? `?key=${encodeURIComponent(cartoKey)}` : "";
      const tileUrl =
        theme === "light"
          ? `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png${keyQuery}`
          : `https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png${keyQuery}`;

      L.tileLayer(tileUrl, {
        maxZoom: 19,
      }).addTo(map);

      mapRef.current = map;
    }

    const map = mapRef.current;

    // Clear existing markers & polylines
    map.eachLayer((layer) => {
      if (layer instanceof L.Marker || layer instanceof L.Polyline) {
        map.removeLayer(layer);
      }
    });

    const bounds: L.LatLngBounds = L.latLngBounds([]);

    const createLabeledPin = (opts: {
      bgColor: string;
      borderColor: string;
      pulseColor: string;
      emoji: string;
      tag: string;
      pulse?: boolean;
    }) => {
      return L.divIcon({
        className: "custom-leaflet-marker",
        html: `
          <div style="width:max-content;display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-19px);">
            <div style="position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:38px;">
              ${
                opts.pulse
                  ? `<div style="position:absolute;width:48px;height:48px;background-color:${opts.pulseColor};border-radius:50%;opacity:0.35;animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></div>`
                  : ""
              }
              <div style="position:relative;width:36px;height:36px;background:${opts.bgColor};border:2.5px solid ${opts.borderColor};border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 14px rgba(13,38,30,0.28);font-size:16px;">
                ${opts.emoji}
              </div>
            </div>
            <span style="margin-top:3px;padding:2px 7px;border-radius:9999px;background:#0d261e;color:#fbf9f4;font-family:system-ui,-apple-system,sans-serif;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.2);border:1px solid rgba(212,175,55,0.45);">
              ${opts.tag}
            </span>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
    };

    const routeStops: Array<[number, number]> = [];

    if (kitchenLocation?.lat && kitchenLocation?.lng) {
      const pos: [number, number] = [kitchenLocation.lat, kitchenLocation.lng];
      const icon = createLabeledPin({
        bgColor: "#064e3b",
        borderColor: "#d4af37",
        pulseColor: "#34d399",
        emoji: "🏪",
        tag: "Kitchen",
      });
      L.marker(pos, { icon }).addTo(map).bindPopup(
        `<div style="font-family:sans-serif;padding:2px;">
          <strong style="color:#064e3b;font-size:13px;">🏪 ${kitchenLocation.label || "Kitchen Branch"}</strong>
          <p style="margin:4px 0 0 0;font-size:11px;color:#475569;">${kitchenLocation.sublabel || "Pickup Point"}</p>
        </div>`
      );
      bounds.extend(pos);
      routeStops.push(pos);
    }

    if (driverLocation?.lat && driverLocation?.lng) {
      const pos: [number, number] = [driverLocation.lat, driverLocation.lng];
      const icon = createLabeledPin({
        bgColor: "#1d4ed8",
        borderColor: "#ffffff",
        pulseColor: "#60a5fa",
        emoji: "🛵",
        tag: "Rider Live",
        pulse: true,
      });
      L.marker(pos, { icon }).addTo(map).bindPopup(
        `<div style="font-family:sans-serif;padding:2px;">
          <strong style="color:#1d4ed8;font-size:13px;">🛵 ${driverLocation.label || "Delivery Rider"}</strong>
          <p style="margin:4px 0 0 0;font-size:11px;color:#475569;">${driverLocation.sublabel || "Live GPS Location"}</p>
        </div>`
      );
      bounds.extend(pos);
      routeStops.push(pos);
    }

    if (customerLocation?.lat && customerLocation?.lng) {
      const pos: [number, number] = [customerLocation.lat, customerLocation.lng];
      const icon = createLabeledPin({
        bgColor: "#d4af37",
        borderColor: "#0d261e",
        pulseColor: "#fbbf24",
        emoji: "📍",
        tag: "Your Location",
        pulse: Boolean(driverLocation?.lat),
      });
      L.marker(pos, { icon }).addTo(map).bindPopup(
        `<div style="font-family:sans-serif;padding:2px;">
          <strong style="color:#064e3b;font-size:13px;">📍 ${customerLocation.label || "Delivery Address"}</strong>
          <p style="margin:4px 0 0 0;font-size:11px;color:#475569;">${customerLocation.sublabel || "Destination"}</p>
        </div>`
      );
      bounds.extend(pos);
      routeStops.push(pos);
    }

    boundsRef.current = bounds;
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [55, 55], maxZoom: 16 });
    } else {
      map.setView([18.5987, 73.7978], 13);
    }

    // Draw fallback straight dashed route immediately, then upgrade to real street path via OSRM
    const controller = new AbortController();
    let fallbackLayer: L.Polyline | null = null;
    let roadHaloLayer: L.Polyline | null = null;
    let roadLineLayer: L.Polyline | null = null;

    if (routeStops.length > 1) {
      fallbackLayer = L.polyline(routeStops, {
        color: "#064e3b",
        weight: 3,
        opacity: 0.45,
        dashArray: "6, 8",
        lineCap: "round",
      }).addTo(map);

      const coordString = routeStops.map(([lat, lng]) => `${lng},${lat}`).join(";");
      const routeKey = routeStops.map(([lat, lng]) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join("|");
      lastRouteKeyRef.current = routeKey;

      fetch(
        `https://router.project-osrm.org/route/v1/driving/${coordString}?overview=full&geometries=geojson`,
        { signal: controller.signal }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (controller.signal.aborted || !mapRef.current) return;
          const route = data?.routes?.[0];
          const coords = route?.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) return;

          const latLngs: [number, number][] = coords.map(([lng, lat]: [number, number]) => [lat, lng]);
          if (fallbackLayer) map.removeLayer(fallbackLayer);

          roadHaloLayer = L.polyline(latLngs, {
            color: "#064e3b",
            weight: 8,
            opacity: 0.16,
            lineCap: "round",
            lineJoin: "round",
          }).addTo(map);

          roadLineLayer = L.polyline(latLngs, {
            color: "#064e3b",
            weight: 4,
            opacity: 0.92,
            lineCap: "round",
            lineJoin: "round",
          }).addTo(map);

          const roadBounds = L.latLngBounds(latLngs);
          routeStops.forEach((p) => roadBounds.extend(p));
          boundsRef.current = roadBounds;
          map.fitBounds(roadBounds, { padding: [50, 50], maxZoom: 16 });

          if (typeof route.distance === "number" && typeof route.duration === "number") {
            const distKm = Math.max(0.1, Math.round((route.distance / 1000) * 10) / 10);
            const durMin = Math.max(1, Math.round(route.duration / 60));
            setRoadDurationMin(durMin);
            onRouteInfoRef.current?.({ distanceKm: distKm, durationMin: durMin });
          }
        })
        .catch(() => {});
    }

    return () => {
      controller.abort();
      if (fallbackLayer && map.hasLayer(fallbackLayer)) map.removeLayer(fallbackLayer);
      if (roadHaloLayer && map.hasLayer(roadHaloLayer)) map.removeLayer(roadHaloLayer);
      if (roadLineLayer && map.hasLayer(roadLineLayer)) map.removeLayer(roadLineLayer);
    };
  }, [
    kitchenLocation?.lat,
    kitchenLocation?.lng,
    driverLocation?.lat,
    driverLocation?.lng,
    customerLocation?.lat,
    customerLocation?.lng,
    theme,
  ]);

  return (
    <div className="relative">
      <div
        ref={containerRef}
        style={{ height, width: "100%" }}
        className={`rounded-2xl overflow-hidden shadow-inner border ${
          theme === "light"
            ? "border-[#e6e2d8] bg-[#fbf9f4]"
            : "border-slate-700/50 bg-slate-900"
        }`}
      />

      {roadDurationMin !== null && (
        <div className="pointer-events-none absolute top-3 right-3 z-[400] px-2.5 py-1 rounded-full bg-white/95 backdrop-blur-xs border border-[#e6e2d8] shadow-sm text-[11px] font-extrabold text-[#064e3b]">
          ~{roadDurationMin} min route
        </div>
      )}

      <button
        type="button"
        onClick={handleRecenter}
        title="Recenter Route"
        className="absolute bottom-3 right-3 z-[400] size-9 rounded-xl bg-white/95 hover:bg-white text-[#064e3b] border border-[#e6e2d8] shadow-md grid place-items-center transition cursor-pointer"
      >
        <LocateFixed className="size-4" />
      </button>
    </div>
  );
}
