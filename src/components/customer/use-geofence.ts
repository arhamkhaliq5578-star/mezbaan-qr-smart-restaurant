"use client";

import { useCallback, useEffect, useState } from "react";
import { checkGeofence, type GeofenceResult } from "@/lib/domain/geo";
import type { PublicHub } from "@/lib/domain/settings";

export type GeoStatus = "off" | "checking" | "inside" | "outside" | "denied" | "unavailable";

/**
 * Watches the guest's position while the geofence is on. The same Haversine check runs on the
 * server for every order, waiter call and stamp, using the location this hook provides.
 */
export function useGeofence(cfg: PublicHub["geofence"]) {
  const active = cfg.enabled && !cfg.bypass && cfg.lat !== null && cfg.lng !== null;
  const [pos, setPos] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [error, setError] = useState<"denied" | "unavailable" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    if (!("geolocation" in navigator)) {
      queueMicrotask(() => setError("unavailable"));
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setError(null);
        setPos({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
      },
      (e) => setError(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  let result: GeofenceResult = { allowed: true, reason: "off" };
  let status: GeoStatus = "off";
  if (active) {
    result = checkGeofence({ ...cfg, lat: cfg.lat, lng: cfg.lng }, pos);
    status = result.allowed ? "inside" : error ?? (pos ? "outside" : "checking");
  }
  const header = active && pos ? `${pos.lat},${pos.lng},${Math.round(pos.accuracy)}` : null;
  return { active, allowed: result.allowed, status, distanceM: result.distanceM, header, retry };
}
