import { z } from "zod";
import { ITEM_STATUSES, WAITER_CALL_TYPES } from "@/lib/domain/types";

export const uuid = z.uuid();

export const cartLineSchema = z.object({
  menuItemId: z.uuid(),
  quantity: z.number().int().min(1, "Quantity must be at least 1").max(50, "Max 50 per item"),
  notes: z.string().trim().max(200, "Keep notes under 200 characters").optional(),
});

export const placeOrderSchema = z.object({
  lines: z.array(cartLineSchema).min(1, "Your cart is empty").max(40, "Too many items in one order"),
  notes: z.string().trim().max(500, "Keep notes under 500 characters").optional(),
});

export const waiterCallSchema = z.object({
  type: z.enum(WAITER_CALL_TYPES),
  note: z.string().trim().max(200, "Keep notes under 200 characters").optional(),
});

export const advanceItemSchema = z.object({ to: z.enum(ITEM_STATUSES).exclude(["pending", "cancelled"]) });
export const updateCallSchema = z.object({ status: z.enum(["acknowledged", "resolved"]) });
export const staffLoginSchema = z.object({ pin: z.string().trim().min(4).max(12) });

/** Human-readable first error message. */
export const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Invalid request";
