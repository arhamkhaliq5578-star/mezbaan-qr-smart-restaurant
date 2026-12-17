/** Great-circle distance in metres (Haversine). Used by the browser and re-checked on the server. */
export function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface GeofenceConfig {
  enabled: boolean;
  bypass: boolean;
  lat: number | null;
  lng: number | null;
  radiusM: number;
}

export interface GuestLocation {
  lat: number;
  lng: number;
  /** GPS accuracy radius in metres, as reported by the browser. */
  accuracy?: number;
}

export type GeofenceResult =
  | { allowed: true; reason: "off" | "bypass" | "inside"; distanceM?: number }
  | { allowed: false; reason: "no_location" | "outside"; distanceM?: number };

/** Indoors GPS is fuzzy, so up to 50 m of the reported accuracy counts in the guest's favour. */
export const MAX_ACCURACY_GRACE_M = 50;

export function checkGeofence(cfg: GeofenceConfig, loc: GuestLocation | null): GeofenceResult {
  if (!cfg.enabled || cfg.lat === null || cfg.lng === null) return { allowed: true, reason: "off" };
  if (cfg.bypass) return { allowed: true, reason: "bypass" };
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return { allowed: false, reason: "no_location" };
  const distanceM = Math.round(haversineMeters({ lat: cfg.lat, lng: cfg.lng }, loc));
  const grace = Math.min(Math.max(loc.accuracy ?? 0, 0), MAX_ACCURACY_GRACE_M);
  return distanceM <= cfg.radiusM + grace
    ? { allowed: true, reason: "inside", distanceM }
    : { allowed: false, reason: "outside", distanceM };
}

/** Header format sent by the guest app: "lat,lng,accuracy". */
export function parseLocationHeader(value: string | null): GuestLocation | null {
  if (!value) return null;
  const [lat, lng, acc] = value.split(",").map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, accuracy: Number.isFinite(acc) ? acc : undefined };
}

export const OUTSIDE_MESSAGE = "Please scan the QR inside the restaurant to order or earn points.";
