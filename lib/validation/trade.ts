import { z } from "zod";

const optionalPositiveNumber = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === "" || val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : NaN;
  })
  .refine((val) => val === null || (Number.isFinite(val) && val > 0), "Must be a finite number greater than 0");

const optionalNullableNumber = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === "" || val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : NaN;
  })
  .refine((val) => val === null || Number.isFinite(val), "Must be a finite number");

function isValidDateString(val: string): boolean {
  return !Number.isNaN(new Date(val).getTime());
}

export const tradeInputSchema = z
  .object({
    market: z.enum(["stocks", "forex", "crypto", "futures", "options", "other"]),
    symbol: z
      .string()
      .trim()
      .min(1, "Symbol is required")
      .max(24, "Symbol is too long")
      .transform((s) => s.toUpperCase()),
    side: z.enum(["long", "short"]),
    status: z.enum(["open", "closed"]),
    quantity: z.coerce.number().finite("Quantity must be finite").positive("Quantity must be greater than 0"),
    entry_price: z.coerce.number().finite("Entry price must be finite").positive("Entry price must be greater than 0"),
    exit_price: optionalPositiveNumber,
    stop_loss: optionalPositiveNumber,
    take_profit: optionalPositiveNumber,
    fees: z.coerce.number().finite("Fees must be finite").min(0, "Fees cannot be negative").default(0),
    manual_pnl_override: z.boolean().default(false),
    pnl: optionalNullableNumber,
    opened_at: z
      .string()
      .min(1, "Open date/time is required")
      .refine(isValidDateString, "Invalid open date/time"),
    closed_at: z
      .string()
      .nullable()
      .optional()
      .refine((v) => !v || isValidDateString(v), "Invalid close date/time"),
    notes: z.string().max(4000).nullable().optional(),
    lessons: z.string().max(4000).nullable().optional(),
    rating: z
      .union([z.number(), z.string(), z.null(), z.undefined()])
      .transform((v) => {
        if (v === "" || v === null || v === undefined) return null;
        const n = Number(v);
        return Number.isNaN(n) || n === 0 ? null : n;
      })
      .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 5), "Rating must be 1 to 5"),
    tag_ids: z.array(z.string().uuid()).default([]),
  })
  .superRefine((data, ctx) => {
    if (data.status === "closed") {
      if (data.exit_price === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Exit price is required for closed trades",
          path: ["exit_price"],
        });
      }
      if (!data.closed_at) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Close date/time is required for closed trades",
          path: ["closed_at"],
        });
      }
    }
  });

export type TradeInput = z.infer<typeof tradeInputSchema>;

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export function validateImageUpload(file: { type: string; size: number }): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_TYPES)[number])) {
    return "Only JPEG, PNG, and WebP images are allowed.";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "Image must be 5 MB or smaller.";
  }
  return null;
}
