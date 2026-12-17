export interface LivePing {
  /** Table whose data changed, or null when it affects everyone (menu, kitchen). */
  tableId: string | null;
  kind: "order" | "item" | "call" | "table" | "settings" | "menu" | "loyalty" | "payment";
  at: number;
}

export const channelName = (restaurantId: string) => `mezbaan:${restaurantId}`;
