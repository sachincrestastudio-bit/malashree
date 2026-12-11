export interface LocationResult {
  latitude: number;
  longitude: number;
}

export interface GPSError extends Error {
  code?: number;
}

export const requestGPSLocation = async (): Promise<LocationResult> => {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !navigator.geolocation) {
      const err: GPSError = new Error("Browser does not support GPS.");
      err.code = 2;
      return reject(err);
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      (gpsErr) => {
        const err: GPSError = new Error(gpsErr.message || "GPS Location failed.");
        err.code = gpsErr.code;
        reject(err);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
};
