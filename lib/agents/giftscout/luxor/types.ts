export const LUXOR_MOCK_LABEL = "SIMULATED (mock, no Luxor sandbox)" as const;
export const LUXOR_LIVE_LABEL = "LIVE Luxor sandbox" as const;

export const giftScoutCurrencies = ["GBP", "USD", "EUR"] as const;
export type GiftScoutCurrency = (typeof giftScoutCurrencies)[number];

export interface GiftScoutInput {
  wish: string;
  budget: number;
  currency: GiftScoutCurrency;
}

export type GiftScoutMode = "live" | "mock";
export type GiftScoutRequestedMode = "auto" | "live" | "mock";

export type GiftScoutStepName =
  | "create_sandbox"
  | "write_script"
  | "write_input"
  | "exec_search"
  | "read_results"
  | "terminate";

export interface GiftScoutStep {
  name: GiftScoutStepName;
  status: "ok" | "failed" | "skipped" | "simulated";
  durationMs: number;
  command?: string;
  exitCode?: number;
  detail?: string;
}

export interface GiftScoutListing {
  title: string;
  price: number;
  currency: GiftScoutCurrency;
  merchant: string;
  url: string;
  reason: string;
  matchScore: number;
  source: string;
}

export interface GiftScoutError {
  step: GiftScoutStepName;
  message: string;
  exitCode?: number;
  stderrSummary?: string;
}

export interface GiftScoutRunResult {
  mode: GiftScoutMode;
  label: typeof LUXOR_LIVE_LABEL | typeof LUXOR_MOCK_LABEL;
  sessionId: string | null;
  steps: GiftScoutStep[];
  listings: GiftScoutListing[];
  explanation: string;
  error?: GiftScoutError;
}

export interface GiftScoutRunOptions {
  mode?: GiftScoutRequestedMode;
}
