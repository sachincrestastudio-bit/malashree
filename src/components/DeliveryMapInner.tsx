"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { LocateFixed } from "lucide-react";
import { getGoogleMapsApiKey, loadGoogleMapsSdk } from "@/lib/googleMaps";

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

const DARK_MAP_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#0f172a" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0f172a" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#94a3b8" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#1e293b" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#020617" }] },
];

const LIGHT_MAP_STYLES = [
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
];

function isValidPoint(pt?: LocationPoint): pt is LocationPoint {
  return Boolean(
    pt &&
      typeof pt.lat === "number" &&
      Number.isFinite(pt.lat) &&
      typeof pt.lng === "number" &&
      Number.isFinite(pt.lng)
  );
}

function createPinMarkup(opts: {
  bgColor: string;
  borderColor: string;
  pulseColor: string;
  emoji: string;
  tag: string;
  pulse?: boolean;
}) {
  return `
    <div style="width:max-content;display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-19px);cursor:pointer;">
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
  `;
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
  const gMapRef = useRef<any>(null);
  const gBoundsRef = useRef<any>(null);
  const lMapRef = useRef<L.Map | null>(null);
  const lBoundsRef = useRef<L.LatLngBounds | null>(null);
  const onRouteInfoRef = useRef(onRouteInfo);
  onRouteInfoRef.current = onRouteInfo;

  const [roadDurationMin, setRoadDurationMin] = useState<number | null>(null);
  const [mapEngine, setMapEngine] = useState<"google" | "fallback">(
    getGoogleMapsApiKey() ? "google" : "fallback"
  );

  const handleRecenter = () => {
    if (mapEngine === "google" && gMapRef.current && gBoundsRef.current) {
      gMapRef.current.fitBounds(gBoundsRef.current, 50);
    } else if (lMapRef.current && lBoundsRef.current && lBoundsRef.current.isValid()) {
      lMapRef.current.fitBounds(lBoundsRef.current, { padding: [55, 55], maxZoom: 16, animate: true });
    }
  };

  // Primary: Google Maps JavaScript SDK + DirectionsService
  useEffect(() => {
    if (mapEngine !== "google" || !containerRef.current) return;

    let disposed = false;
    const overlays: any[] = [];
    const polylines: any[] = [];
    const infoWindows: any[] = [];

    loadGoogleMapsSdk()
      .then((maps) => {
        if (disposed || !containerRef.current) return;

        // Clear any leftover DOM children if transitioning engines
        if (!gMapRef.current) {
          containerRef.current.innerHTML = "";
          gMapRef.current = new maps.Map(containerRef.current, {
            center: { lat: 18.5987, lng: 73.7978 },
            zoom: 14,
            disableDefaultUI: true,
            zoomControl: true,
            fullscreenControl: false,
            streetViewControl: false,
            mapTypeControl: false,
            styles: theme === "dark" ? DARK_MAP_STYLES : LIGHT_MAP_STYLES,
          });
        } else {
          gMapRef.current.setOptions({
            styles: theme === "dark" ? DARK_MAP_STYLES : LIGHT_MAP_STYLES,
          });
        }

        const map = gMapRef.current;
        const bounds = new maps.LatLngBounds();
        const routeStops: Array<{ lat: number; lng: number }> = [];

        class BrandPinOverlay extends maps.OverlayView {
          private position: any;
          private html: string;
          private popupTitle: string;
          private popupSub: string;
          private div: HTMLDivElement | null = null;

          constructor(
            pos: { lat: number; lng: number },
            html: string,
            popupTitle: string,
            popupSub: string
          ) {
            super();
            this.position = new maps.LatLng(pos.lat, pos.lng);
            this.html = html;
            this.popupTitle = popupTitle;
            this.popupSub = popupSub;
          }

          onAdd() {
            const div = document.createElement("div");
            div.style.position = "absolute";
            div.innerHTML = this.html;
            div.addEventListener("click", () => {
              infoWindows.forEach((iw) => iw.close());
              const iw = new maps.InfoWindow({
                position: this.position,
                content: `<div style="font-family:sans-serif;padding:2px;">
                  <strong style="color:#064e3b;font-size:13px;">${this.popupTitle}</strong>
                  <p style="margin:4px 0 0 0;font-size:11px;color:#475569;">${this.popupSub}</p>
                </div>`,
              });
              iw.open({ map });
              infoWindows.push(iw);
            });
            this.div = div;
            const panes = this.getPanes();
            panes?.overlayMouseTarget?.appendChild(div);
          }

          draw() {
            if (!this.div) return;
            const projection = this.getProjection();
            const point = projection?.fromLatLngToDivPixel(this.position);
            if (point) {
              this.div.style.left = `${point.x}px`;
              this.div.style.top = `${point.y}px`;
            }
          }

          onRemove() {
            if (this.div?.parentNode) {
              this.div.parentNode.removeChild(this.div);
            }
            this.div = null;
          }
        }

        const addPin = (
          pt: LocationPoint,
          opts: Parameters<typeof createPinMarkup>[0],
          title: string,
          sub: string
        ) => {
          const overlay = new BrandPinOverlay(pt, createPinMarkup(opts), title, sub);
          overlay.setMap(map);
          overlays.push(overlay);
          bounds.extend({ lat: pt.lat, lng: pt.lng });
          routeStops.push({ lat: pt.lat, lng: pt.lng });
        };

        if (isValidPoint(kitchenLocation)) {
          addPin(
            kitchenLocation,
            {
              bgColor: "#064e3b",
              borderColor: "#d4af37",
              pulseColor: "#34d399",
              emoji: "🏪",
              tag: "Kitchen",
            },
            `🏪 ${kitchenLocation.label || "Kitchen Branch"}`,
            kitchenLocation.sublabel || "Pickup Point"
          );
        }

        if (isValidPoint(driverLocation)) {
          addPin(
            driverLocation,
            {
              bgColor: "#1d4ed8",
              borderColor: "#ffffff",
              pulseColor: "#60a5fa",
              emoji: "🛵",
              tag: "Rider Live",
              pulse: true,
            },
            `🛵 ${driverLocation.label || "Delivery Rider"}`,
            driverLocation.sublabel || "Live GPS Location"
          );
        }

        if (isValidPoint(customerLocation)) {
          addPin(
            customerLocation,
            {
              bgColor: "#d4af37",
              borderColor: "#0d261e",
              pulseColor: "#fbbf24",
              emoji: "📍",
              tag: "Your Location",
              pulse: isValidPoint(driverLocation),
            },
            `📍 ${customerLocation.label || "Delivery Address"}`,
            customerLocation.sublabel || "Destination"
          );
        }

        gBoundsRef.current = bounds;
        if (!bounds.isEmpty()) {
          map.fitBounds(bounds, 50);
          maps.event.addListenerOnce(map, "idle", () => {
            if ((map.getZoom() || 15) > 16) map.setZoom(16);
          });
        }

        if (routeStops.length > 1) {
          const dashedFallback = new maps.Polyline({
            path: routeStops,
            strokeColor: "#064e3b",
            strokeOpacity: 0.45,
            strokeWeight: 3,
            map,
          });
          polylines.push(dashedFallback);

          const directionsService = new maps.DirectionsService();
          const origin = routeStops[0];
          const destination = routeStops[routeStops.length - 1];
          const waypoints = routeStops.slice(1, -1).map((stop) => ({
            location: stop,
            stopover: true,
          }));

          directionsService.route(
            {
              origin,
              destination,
              waypoints,
              travelMode: maps.TravelMode.DRIVING,
            },
            (result: any, status: string) => {
              if (disposed) return;
              if (status === "OK" && result?.routes?.[0]) {
                const route = result.routes[0];
                const path = route.overview_path;
                if (Array.isArray(path) && path.length > 1) {
                  dashedFallback.setMap(null);

                  const halo = new maps.Polyline({
                    path,
                    strokeColor: "#064e3b",
                    strokeOpacity: 0.18,
                    strokeWeight: 8,
                    map,
                  });
                  const roadLine = new maps.Polyline({
                    path,
                    strokeColor: "#064e3b",
                    strokeOpacity: 0.92,
                    strokeWeight: 4,
                    map,
                  });
                  polylines.push(halo, roadLine);

                  const roadBounds = new maps.LatLngBounds();
                  path.forEach((p: any) => roadBounds.extend(p));
                  routeStops.forEach((p) => roadBounds.extend(p));
                  gBoundsRef.current = roadBounds;
                  map.fitBounds(roadBounds, 48);
                }

                const legs: any[] = route.legs || [];
                const meters = legs.reduce((s, l) => s + (l?.distance?.value || 0), 0);
                const seconds = legs.reduce((s, l) => s + (l?.duration?.value || 0), 0);
                if (meters > 0 && seconds > 0) {
                  const distKm = Math.max(0.1, Math.round((meters / 1000) * 10) / 10);
                  const durMin = Math.max(1, Math.round(seconds / 60));
                  setRoadDurationMin(durMin);
                  onRouteInfoRef.current?.({ distanceKm: distKm, durationMin: durMin });
                }
              }
            }
          );
        }
      })
      .catch((err) => {
        if (!disposed) {
          console.warn("Google Maps fallback to Leaflet:", err?.message || err);
          gMapRef.current = null;
          setMapEngine("fallback");
        }
      });

    return () => {
      disposed = true;
      overlays.forEach((o) => {
        try {
          o.setMap(null);
        } catch {}
      });
      polylines.forEach((p) => {
        try {
          p.setMap(null);
        } catch {}
      });
      infoWindows.forEach((iw) => {
        try {
          iw.close();
        } catch {}
      });
    };
  }, [
    mapEngine,
    kitchenLocation?.lat,
    kitchenLocation?.lng,
    driverLocation?.lat,
    driverLocation?.lng,
    customerLocation?.lat,
    customerLocation?.lng,
    theme,
  ]);

  // Fallback: Leaflet + Carto/OSRM only when Google Maps SDK key is missing or disallowed on dev host
  useEffect(() => {
    if (mapEngine !== "fallback" || !containerRef.current) return;

    if (!lMapRef.current) {
      containerRef.current.innerHTML = "";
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

      L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);
      lMapRef.current = map;
    }

    const map = lMapRef.current;
    map.eachLayer((layer) => {
      if (layer instanceof L.Marker || layer instanceof L.Polyline) {
        map.removeLayer(layer);
      }
    });

    const bounds: L.LatLngBounds = L.latLngBounds([]);
    const routeStops: Array<[number, number]> = [];

    const createIcon = (opts: Parameters<typeof createPinMarkup>[0]) =>
      L.divIcon({
        className: "custom-leaflet-marker",
        html: createPinMarkup(opts),
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

    if (isValidPoint(kitchenLocation)) {
      const pos: [number, number] = [kitchenLocation.lat, kitchenLocation.lng];
      L.marker(pos, {
        icon: createIcon({
          bgColor: "#064e3b",
          borderColor: "#d4af37",
          pulseColor: "#34d399",
          emoji: "🏪",
          tag: "Kitchen",
        }),
      })
        .addTo(map)
        .bindPopup(
          `<div style="font-family:sans-serif;padding:2px;">
            <strong style="color:#064e3b;font-size:13px;">🏪 ${kitchenLocation.label || "Kitchen Branch"}</strong>
            <p style="margin:4px 0 0 0;font-size:11px;color:#475569;">${kitchenLocation.sublabel || "Pickup Point"}</p>
          </div>`
        );
      bounds.extend(pos);
      routeStops.push(pos);
    }

    if (isValidPoint(driverLocation)) {
      const pos: [number, number] = [driverLocation.lat, driverLocation.lng];
      L.marker(pos, {
        icon: createIcon({
          bgColor: "#1d4ed8",
          borderColor: "#ffffff",
          pulseColor: "#60a5fa",
          emoji: "🛵",
          tag: "Rider Live",
          pulse: true,
        }),
      })
        .addTo(map)
        .bindPopup(
          `<div style="font-family:sans-serif;padding:2px;">
            <strong style="color:#1d4ed8;font-size:13px;">🛵 ${driverLocation.label || "Delivery Rider"}</strong>
            <p style="margin:4px 0 0 0;font-size:11px;color:#475569;">${driverLocation.sublabel || "Live GPS Location"}</p>
          </div>`
        );
      bounds.extend(pos);
      routeStops.push(pos);
    }

    if (isValidPoint(customerLocation)) {
      const pos: [number, number] = [customerLocation.lat, customerLocation.lng];
      L.marker(pos, {
        icon: createIcon({
          bgColor: "#d4af37",
          borderColor: "#0d261e",
          pulseColor: "#fbbf24",
          emoji: "📍",
          tag: "Your Location",
          pulse: isValidPoint(driverLocation),
        }),
      })
        .addTo(map)
        .bindPopup(
          `<div style="font-family:sans-serif;padding:2px;">
            <strong style="color:#064e3b;font-size:13px;">📍 ${customerLocation.label || "Delivery Address"}</strong>
            <p style="margin:4px 0 0 0;font-size:11px;color:#475569;">${customerLocation.sublabel || "Destination"}</p>
          </div>`
        );
      bounds.extend(pos);
      routeStops.push(pos);
    }

    lBoundsRef.current = bounds;
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [55, 55], maxZoom: 16 });
    } else {
      map.setView([18.5987, 73.7978], 13);
    }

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
      fetch(
        `https://router.project-osrm.org/route/v1/driving/${coordString}?overview=full&geometries=geojson`,
        { signal: controller.signal }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (controller.signal.aborted || !lMapRef.current) return;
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
          lBoundsRef.current = roadBounds;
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
    mapEngine,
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
