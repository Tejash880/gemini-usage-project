export type MarketType = "stocks" | "forex" | "crypto" | "futures" | "options" | "other";
export type TradeSide = "long" | "short";
export type TradeStatus = "open" | "closed";
export type PlanType = "free" | "pro";
export type TagKind = "strategy" | "emotion" | "mistake";
export type AiMessageRole = "user" | "assistant";

export interface Profile {
  id: string;
  display_name: string | null;
  base_currency: string;
  timezone: string;
  starting_balance: number;
  plan: PlanType;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string | null;
  current_period_end: string | null;
  onboarding_completed: boolean;
  weekly_report_email_enabled: boolean;
  created_at: string;
}

export interface Tag {
  id: string;
  user_id: string;
  name: string;
  kind: TagKind;
  color: string | null;
}

export interface TradeAiReview {
  summary: string;
  what_went_well: string[];
  what_to_improve: string[];
  risk_assessment: string;
  emotion_notes: string;
  score: number;
}

export interface Trade {
  id: string;
  user_id: string;
  market: MarketType;
  symbol: string;
  side: TradeSide;
  status: TradeStatus;
  quantity: number;
  entry_price: number;
  exit_price: number | null;
  stop_loss: number | null;
  take_profit: number | null;
  fees: number;
  pnl: number | null;
  r_multiple: number | null;
  opened_at: string;
  closed_at: string | null;
  notes: string | null;
  lessons: string | null;
  rating: number | null;
  external_id: string | null;
  connection_id?: string | null;
  source: string;
  ai_review: TradeAiReview | null;
  created_at: string;
  tags?: Tag[];
  images?: TradeImage[];
}

export interface TradeImage {
  id: string;
  trade_id: string;
  user_id: string;
  storage_path: string;
  caption: string | null;
  created_at: string;
  signed_url?: string;
}

export interface AiMessage {
  id: string;
  user_id: string;
  role: AiMessageRole;
  content: string;
  created_at: string;
}

export interface AiUsage {
  user_id: string;
  period: string;
  reviews_used: number;
  chat_used: number;
  patterns_used: number;
}

export interface WeeklyReport {
  id: string;
  user_id: string;
  week_start: string;
  metrics: Record<string, unknown>;
  summary_md: string;
  created_at: string;
}

export interface PatternFinding {
  title: string;
  evidence: string;
  severity: "low" | "medium" | "high";
  suggested_rule: string;
}
