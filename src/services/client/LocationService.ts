export interface LocationResult {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

export interface GPSError extends Error {
  code?: number;
}

export interface GPSOptions {
  targetAccuracyMeters?: number;
  settleMs?: number;
  timeoutMs?: number;
}

/**
 * Acquires the highest-accuracy GPS coordinates available by sampling `watchPosition`
 * briefly rather than stopping on the first coarse network/IP reading.
 */
export const requestGPSLocation = async (options: GPSOptions = {}): Promise<LocationResult> => {
  const {
    targetAccuracyMeters = 25,
    settleMs = 2800,
    timeoutMs = 12000,
  } = options;

  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !navigator.geolocation) {
      const err: GPSError = new Error("Browser does not support GPS.");
      err.code = 2;
      return reject(err);
    }

    let settled = false;
    let watchId: number | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let hardTimer: ReturnType<typeof setTimeout> | null = null;
    let bestFix: LocationResult | null = null;

    const cleanup = () => {
      if (watchId !== null && navigator.geolocation.clearWatch) {
        navigator.geolocation.clearWatch(watchId);
      }
      if (settleTimer) clearTimeout(settleTimer);
      if (hardTimer) clearTimeout(hardTimer);
    };

    const finishSuccess = (fix: LocationResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(fix);
    };

    const finishError = (err: GPSError) => {
      if (settled) return;
      if (bestFix) {
        finishSuccess(bestFix);
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    hardTimer = setTimeout(() => {
      if (bestFix) {
        finishSuccess(bestFix);
      } else {
        const err: GPSError = new Error("GPS request timed out. Please enable location access and retry.");
        err.code = 3;
        finishError(err);
      }
    }, timeoutMs);

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const acc = Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : 9999;

        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)
        ) {
          return;
        }

        const candidate: LocationResult = {
          latitude: lat,
          longitude: lng,
          accuracy: Math.round(acc),
        };

        if (!bestFix || acc < (bestFix.accuracy ?? 9999)) {
          bestFix = candidate;
        }

        // Resolve right away once GPS reaches tight accuracy
        if (acc <= targetAccuracyMeters) {
          finishSuccess(bestFix);
          return;
        }

        // Otherwise wait briefly after the first fix to see if GPS refines further
        if (!settleTimer) {
          settleTimer = setTimeout(() => {
            if (bestFix) finishSuccess(bestFix);
          }, settleMs);
        }
      },
      (gpsErr) => {
        const err: GPSError = new Error(gpsErr.message || "GPS Location failed.");
        err.code = gpsErr.code;
        finishError(err);
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
};
