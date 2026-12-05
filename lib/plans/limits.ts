import type { PlanType } from "@/types/database";

export interface PlanLimits {
  tradesPerMonth: number | null;
  screenshotsPerTrade: number;
  csvMaxRows: number;
  csvAllowed: boolean;
  aiReviewsPerMonth: number;
  aiPatternsPerMonth: number;
  aiChatMessagesPerMonth: number;
  weeklyReportsIncluded: boolean;
  fullDashboardBreakdowns: boolean;
}

const ALL_UNLOCKED_LIMITS: PlanLimits = {
  tradesPerMonth: null,
  screenshotsPerTrade: 5,
  csvMaxRows: 5000,
  csvAllowed: true,
  aiReviewsPerMonth: 200,
  aiPatternsPerMonth: 20,
  aiChatMessagesPerMonth: 300,
  weeklyReportsIncluded: true,
  fullDashboardBreakdowns: true,
};

export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  free: ALL_UNLOCKED_LIMITS,
  pro: ALL_UNLOCKED_LIMITS,
};

export function getCurrentPeriod(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function getMonthStartIso(date = new Date()): string {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0)).toISOString();
}

export function canAddTrades(
  plan: PlanType,
  existingTradesThisMonth: number,
  incomingCount = 1
): { allowed: boolean; remaining: number | null; limit: number | null } {
  const limit = PLAN_LIMITS[plan].tradesPerMonth;
  if (limit === null) return { allowed: true, remaining: null, limit: null };
  const remaining = Math.max(0, limit - existingTradesThisMonth);
  return { allowed: existingTradesThisMonth + incomingCount <= limit, remaining, limit };
}

export function canUseAiFeature(
  plan: PlanType,
  feature: "review" | "patterns" | "chat",
  usedCount: number
): { allowed: boolean; limit: number; remaining: number } {
  const limits = PLAN_LIMITS[plan];
  const limit =
    feature === "review"
      ? limits.aiReviewsPerMonth
      : feature === "patterns"
        ? limits.aiPatternsPerMonth
        : limits.aiChatMessagesPerMonth;

  return {
    allowed: usedCount < limit,
    limit,
    remaining: Math.max(0, limit - usedCount),
  };
}
