export interface RuleEvaluationInput {
  ruleType: string;
  name: string;
  conditionValue: string;
  todayTradesCount: number;
  slCount: number;
  playbookCount: number;
  worstTradePnl: number;
  netDayPnl: number;
}

export function parseRuleThreshold(val: string | null | undefined, fallback: number): number {
  const n = Number(String(val ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function formatRuleConditionDisplay(ruleType: string, conditionValue: string): string {
  if (conditionValue.startsWith("max_trades:")) {
    const limit = parseRuleThreshold(conditionValue, 3);
    return `<= ${limit} trades/day`;
  }
  return conditionValue;
}

export function evaluateTradingRule(input: RuleEvaluationInput): boolean {
  const { ruleType, name, conditionValue, todayTradesCount, slCount, playbookCount, worstTradePnl, netDayPnl } = input;
  if (todayTradesCount <= 0) return false;

  if (ruleType === "link_playbook") return playbookCount === todayTradesCount;
  if (ruleType === "require_stop_loss") return slCount === todayTradesCount;
  if (ruleType === "max_loss_trade") {
    const limit = parseRuleThreshold(conditionValue, 100);
    return worstTradePnl >= -limit;
  }
  if (ruleType === "max_loss_day") {
    const limit = parseRuleThreshold(conditionValue, 100);
    return netDayPnl >= -limit;
  }
  if (
    ruleType === "max_trades" ||
    (ruleType === "custom" && (conditionValue.startsWith("max_trades:") || /max\s*trades/i.test(name)))
  ) {
    const limit = parseRuleThreshold(conditionValue, 3);
    return todayTradesCount <= limit;
  }
  return false;
}
