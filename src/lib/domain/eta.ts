import type { KitchenStation, Order } from "./types";

/**
 * Phase 1 ETA: per station, queued work is shared across its parallel capacity.
 * An order is ready when its slowest station finishes its share plus the item's own prep.
 * Phase 2 replaces this with the learned "Smart ETA & bottleneck predictor".
 */
export interface StationLoad {
  stationId: string;
  queuedMinutes: number;
  activeItems: number;
  waitMinutes: number;
  overloaded: boolean;
}

export function stationLoads(stations: KitchenStation[], orders: Order[]): StationLoad[] {
  return stations.map((s) => {
    let queued = 0;
    let active = 0;
    for (const o of orders) {
      if (o.status === "awaiting_approval" || o.status === "cancelled" || o.status === "paid") continue;
      for (const i of o.items) {
        if (i.stationId !== s.id || (i.status !== "pending" && i.status !== "cooking")) continue;
        queued += i.prepMinutes * i.quantity;
        active += i.quantity;
      }
    }
    const waitMinutes = queued / Math.max(1, s.parallelCapacity);
    return {
      stationId: s.id,
      queuedMinutes: queued,
      activeItems: active,
      waitMinutes: Math.round(waitMinutes),
      overloaded: active > s.parallelCapacity * 2,
    };
  });
}

export function estimateMinutes(
  items: { stationId: string; prepMinutes: number }[],
  loads: StationLoad[],
): number {
  const byStation = new Map(loads.map((l) => [l.stationId, l]));
  let worst = 0;
  for (const i of items) {
    const wait = byStation.get(i.stationId)?.waitMinutes ?? 0;
    worst = Math.max(worst, wait + i.prepMinutes);
  }
  return Math.max(5, Math.round(worst));
}
