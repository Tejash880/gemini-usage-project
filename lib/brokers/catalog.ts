export type BrokerPlatform =
  | "mt5"
  | "mt4"
  | "ctrader"
  | "tradelocker"
  | "matchtrader"
  | "dxtrade"
  | "tradovate"
  | "rithmic"
  | "ibkr"
  | "alpaca"
  | "oanda"
  | "binance"
  | "bybit"
  | "coinbase"
  | "tradingview"
  | "custom_webhook";

export type BrokerAuthMode = "investor_password" | "credentials" | "api_key" | "oauth" | "ea_webhook";

export interface PlatformDefinition {
  id: BrokerPlatform;
  name: string;
  category: "Forex / Prop Firms" | "Futures" | "Stocks & Options" | "Crypto" | "Universal";
  authMode: BrokerAuthMode;
  requiresServer: boolean;
  supportsDirectSync: boolean;
  secretLabel: string;
  accountLabel: string;
  serverPlaceholder?: string;
  helperText: string;
}

export const PLATFORM_CATALOG: PlatformDefinition[] = [
  {
    id: "mt5",
    name: "MetaTrader 5",
    category: "Forex / Prop Firms",
    authMode: "investor_password",
    requiresServer: true,
    supportsDirectSync: true,
    accountLabel: "Account Number",
    secretLabel: "Investor Password (Read-Only)",
    serverPlaceholder: "e.g., FundingPips-SIM, FTMO-Server3, ICMarketsSC-Demo",
    helperText: "Cloud Auto-Sync via MetaApi. Use your read-only Investor Password so EdgeLog syncs trades without trading permissions.",
  },
  {
    id: "mt4",
    name: "MetaTrader 4",
    category: "Forex / Prop Firms",
    authMode: "investor_password",
    requiresServer: true,
    supportsDirectSync: true,
    accountLabel: "Account Number",
    secretLabel: "Investor Password (Read-Only)",
    serverPlaceholder: "e.g., FTMO-Demo, Pepperstone-Edge01",
    helperText: "Cloud Auto-Sync via MetaApi. Works with any MT4 broker or prop firm via Account + Investor Password + Server.",
  },
  {
    id: "tradelocker",
    name: "TradeLocker",
    category: "Forex / Prop Firms",
    authMode: "credentials",
    requiresServer: true,
    supportsDirectSync: false,
    accountLabel: "Account Email / ID",
    secretLabel: "Optional Webhook / Bridge Secret",
    serverPlaceholder: "e.g., HEROFX, GATESFX",
    helperText: "Push closed trades in real time via EdgeLog Webhook Bridge or import TradeLocker CSV exports.",
  },
  {
    id: "ctrader",
    name: "cTrader",
    category: "Forex / Prop Firms",
    authMode: "api_key",
    requiresServer: false,
    supportsDirectSync: false,
    accountLabel: "cTrader Account ID",
    secretLabel: "Optional cBot / Webhook Secret",
    helperText: "Supports FTMO, FundingPips, IC Markets, and Pepperstone via cBot Webhook Bridge or CSV import.",
  },
  {
    id: "matchtrader",
    name: "Match-Trader",
    category: "Forex / Prop Firms",
    authMode: "credentials",
    requiresServer: true,
    supportsDirectSync: false,
    accountLabel: "Account Login / Email",
    secretLabel: "Optional Webhook Secret",
    serverPlaceholder: "e.g., FundingPips-MatchTrader",
    helperText: "Log Match-Trader prop firm accounts via EdgeLog Webhook Bridge or CSV import.",
  },
  {
    id: "dxtrade",
    name: "DXtrade",
    category: "Forex / Prop Firms",
    authMode: "credentials",
    requiresServer: true,
    supportsDirectSync: false,
    accountLabel: "Username / Account",
    secretLabel: "Optional Webhook Secret",
    serverPlaceholder: "e.g., trade.ftmo.com",
    helperText: "Log DXtrade prop firm accounts via EdgeLog Webhook Bridge or CSV import.",
  },
  {
    id: "tradovate",
    name: "Tradovate / NinjaTrader",
    category: "Futures",
    authMode: "api_key",
    requiresServer: false,
    supportsDirectSync: false,
    accountLabel: "Account ID",
    secretLabel: "Optional Webhook Secret",
    helperText: "Supports Topstep, Apex, and Tradovate via Webhook Bridge or CSV import.",
  },
  {
    id: "rithmic",
    name: "Rithmic",
    category: "Futures",
    authMode: "ea_webhook",
    requiresServer: true,
    supportsDirectSync: false,
    accountLabel: "Rithmic Account ID",
    secretLabel: "Optional Bridge Secret",
    serverPlaceholder: "e.g., Rithmic Paper Trading",
    helperText: "Push fills in real time via the EdgeLog Webhook Bridge or import CSV.",
  },
  {
    id: "ibkr",
    name: "Interactive Brokers (Flex)",
    category: "Stocks & Options",
    authMode: "api_key",
    requiresServer: false,
    supportsDirectSync: false,
    accountLabel: "Account ID",
    secretLabel: "Optional Bridge Secret",
    helperText: "Supports IBKR via Webhook Bridge or the Interactive Brokers Flex CSV preset on /import.",
  },
  {
    id: "alpaca",
    name: "Alpaca",
    category: "Stocks & Options",
    authMode: "api_key",
    requiresServer: false,
    supportsDirectSync: true,
    accountLabel: "API Key ID",
    secretLabel: "API Secret Key",
    helperText: "Cloud Auto-Sync for live or paper stock and crypto fills directly via Alpaca REST API.",
  },
  {
    id: "oanda",
    name: "OANDA",
    category: "Forex / Prop Firms",
    authMode: "api_key",
    requiresServer: false,
    supportsDirectSync: true,
    accountLabel: "Account ID",
    secretLabel: "Personal Access Token",
    helperText: "Cloud Auto-Sync for OANDA v20 live or practice accounts.",
  },
  {
    id: "binance",
    name: "Binance",
    category: "Crypto",
    authMode: "api_key",
    requiresServer: false,
    supportsDirectSync: true,
    accountLabel: "API Key (Read-Only)",
    secretLabel: "API Secret",
    helperText: "Cloud Auto-Sync for Binance Futures. Use a read-only API key with withdrawals disabled.",
  },
  {
    id: "bybit",
    name: "Bybit",
    category: "Crypto",
    authMode: "api_key",
    requiresServer: false,
    supportsDirectSync: true,
    accountLabel: "API Key (Read-Only)",
    secretLabel: "API Secret",
    helperText: "Cloud Auto-Sync for Bybit spot and perpetual futures closed P&L (read-only key).",
  },
  {
    id: "coinbase",
    name: "Coinbase Advanced",
    category: "Crypto",
    authMode: "api_key",
    requiresServer: false,
    supportsDirectSync: false,
    accountLabel: "API Key Name",
    secretLabel: "Optional Bridge Secret",
    helperText: "Stream Coinbase Advanced fills via Webhook Bridge or CSV import.",
  },
  {
    id: "tradingview",
    name: "TradingView",
    category: "Universal",
    authMode: "ea_webhook",
    requiresServer: false,
    supportsDirectSync: false,
    accountLabel: "Account Label",
    secretLabel: "Optional Secret",
    helperText: "Send closed trades automatically from TradingView webhooks using your unique EdgeLog token.",
  },
  {
    id: "custom_webhook",
    name: "Universal Webhook / EA Bridge",
    category: "Universal",
    authMode: "ea_webhook",
    requiresServer: false,
    supportsDirectSync: false,
    accountLabel: "Account ID / Name",
    secretLabel: "Optional Secret",
    helperText: "Connect ANY broker, prop firm, MT4/MT5 EA, cBot, or custom script via POST /api/brokers/webhook.",
  },
];

export const POPULAR_FIRMS = [
  "FundingPips",
  "FTMO",
  "The5ers",
  "FundedNext",
  "Alpha Capital",
  "Topstep",
  "Apex Trader Funding",
  "IC Markets",
  "Exness",
  "Pepperstone",
  "Interactive Brokers",
  "Binance",
  "OANDA",
  "Alpaca",
] as const;

export function getPlatformDefinition(id: BrokerPlatform): PlatformDefinition {
  return PLATFORM_CATALOG.find((p) => p.id === id) ?? PLATFORM_CATALOG[0]!;
}
