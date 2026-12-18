import i18n from "./i18n";

const rawApiBase = String(import.meta.env.VITE_API_BASE_URL || "").trim();
const normalizedApiBase = rawApiBase.replace(/\/+$/, "");
export const API_BASE = normalizedApiBase.endsWith("/api") ? normalizedApiBase.slice(0, -4) : normalizedApiBase;

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

type ErrorPayload = {
  detail?: string | { code?: string; message?: string };
};

async function parseApiError(response: Response): Promise<ApiError> {
  const status = response.status;
  const text = await response.text();

  try {
    const parsed = JSON.parse(text) as ErrorPayload;
    if (typeof parsed.detail === "string") {
      return new ApiError(parsed.detail, status);
    }
    if (parsed.detail && typeof parsed.detail === "object") {
      const message = parsed.detail.message || "API error";
      return new ApiError(message, status, parsed.detail.code);
    }
  } catch {
    // Keep plain-text fallback when response body is not JSON.
  }

  return new ApiError(text || "API error", status);
}

export type Trade = {
  id: number;
  account_id: number;
  ticker_id?: number | null;
  symbol: string;
  isin?: string | null;
  instrument_type?: string;
  market: string;
  side: string;
  status: string;
  account_currency?: string;
  strategy_name?: string;
  target_price?: string;
  stop_loss?: string;
  created_at: string;
  average_entry_price?: string;
  average_exit_price?: string;
  entry_total?: string;
  exit_total?: string;
  open_position_qty?: string;
  hold_duration_hours?: string;
  net_return?: string;
  return_pct?: string;
};

export type Execution = {
  id: number;
  trade_id: number;
  action: string;
  executed_at: string;
  quantity: string;
  price: string;
  fee: string;
  currency: string;
};

export type TradeImage = {
  id: number;
  trade_id: number;
  original_path: string;
  annotated_path?: string | null;
  annotations_json?: string | null;
  mime_type?: string | null;
};

export type TradeDetail = {
  trade: Trade;
  executions: Execution[];
  images: TradeImage[];
  pnl: Record<string, unknown> | null;
  current_price?: number | null;
  closure?: {
    closed_at: string;
    close_reason?: string | null;
    exit_action: string;
    exit_price: string;
    exit_fee: string;
    exit_currency: string;
    gross_pnl: string;
    net_pnl: string;
    capital_gain_mode: string;
    capital_gain_rate: string;
    capital_gain_tax_estimate?: string | null;
    tax_note?: string | null;
    total_fees: string;
    instrument_type?: string | null;
  } | null;
};

export type RecentExecution = {
  id: number;
  trade_id: number;
  trade_symbol: string;
  action: string;
  executed_at: string;
  quantity: string;
  price: string;
  fee: string;
  currency: string;
};

export type Account = {
  id: number;
  name: string;
  broker_id: number | null;
  broker_name: string | null;
  base_currency: string;
  cash_balance: string;
};

export type Exchange = {
  id: number;
  name: string;
  mic: string | null;
  suffix: string | null;
  country: string | null;
  currency: string;
  timezone: string | null;
  open_time: string | null;
  close_time: string | null;
  extended_open_time?: string | null;
  extended_close_time?: string | null;
  closed_on_weekends: boolean;
  euronext_code?: string | null;
};

export type FeeMode = "fixed" | "percent" | "percent_min_max" | "tiered_volume" | "under_30";

export type BrokerProfile =
  | "custom"
  | "directa_semplice"
  | "directa_variabile"
  | "fineco_trading"
  | "fineco_trading_under30"
  | "fineco_one"
  | "fineco_classic"
  | "fineco_max";

export type Broker = {
  id: number;
  name: string;
  broker_profile?: BrokerProfile | string;
  fee_mode: FeeMode;
  fee_value: string;
  fee_min?: string | null;
  fee_max?: string | null;
  fee_us_value?: string | null;
  fee_currency: string;
  monthly_fee: string;
  fee_tier_override?: number | null;
  capital_gain_mode: "immediate" | "year_end";
  capital_gain_rate: string;
  capital_gain_rate_gov: string;
  exchanges: Exchange[];
};

function parseXhrError(xhr: XMLHttpRequest): ApiError {
  const status = xhr.status;
  const text = xhr.responseText;
  try {
    const parsed = JSON.parse(text) as ErrorPayload;
    if (typeof parsed.detail === "string") {
      return new ApiError(parsed.detail, status);
    }
    if (parsed.detail && typeof parsed.detail === "object") {
      const message = parsed.detail.message || "API error";
      return new ApiError(message, status, parsed.detail.code);
    }
  } catch {
    // Keep plain-text fallback when response body is not JSON.
  }
  return new ApiError(text || "API error", status);
}

function xhrRequest<T>(method: string, path: string, body?: string | FormData): Promise<T> {
  return new Promise((resolve, reject) => {
    const locale = i18n.resolvedLanguage || i18n.language || "en";
    const url = API_BASE + path;
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.withCredentials = true;
    // Don't set Content-Type for FormData — browser sets it automatically with boundary
    if (!(body instanceof FormData)) {
      xhr.setRequestHeader("Content-Type", "application/json");
    }
    xhr.setRequestHeader("Accept-Language", locale);
    xhr.onload = () => {
      if (xhr.status === 401) {
        if (!window.location.pathname.startsWith("/login")) {
          window.location.replace("/login");
        }
        reject(parseXhrError(xhr));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          resolve(xhr.responseText as unknown as T);
        }
      } else {
        reject(parseXhrError(xhr));
      }
    };
    xhr.onerror = () => reject(new Error("XHR failed: " + url));
    if (body) xhr.send(body);
    else xhr.send();
  });
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const method = options?.method || "GET";
  const body = options?.body as string | FormData | undefined;
  return xhrRequest<T>(method, path, body);
}

export async function login(username_or_email: string, password: string) {
  return api<{ access_token: string; must_change_password?: boolean }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username_or_email, password }),
  });
}

export async function logout() {
  return api<{ ok: boolean }>("/api/auth/logout", {
    method: "POST",
  });
}

export type User = {
  id: number;
  email: string;
  username: string;
  role: string;
  timezone?: string | null;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at?: string | null;
};

export type UserUpdate = {
  email?: string;
  username?: string;
  timezone?: string | null;
  current_password?: string;
  new_password?: string;
};

export function getMe() {
  return api<User>("/api/auth/me");
}

export function updateMe(payload: UserUpdate) {
  return api<User>("/api/auth/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export type AdminUserCreate = {
  email: string;
  username: string;
  password: string;
  role?: string;
  must_change_password?: boolean;
};

export type AdminUserUpdate = {
  email?: string;
  username?: string;
  new_password?: string;
  role?: string;
  is_active?: boolean;
  must_change_password?: boolean;
};

export function adminListUsers() {
  return api<User[]>("/api/admin/users");
}

export function adminCreateUser(payload: AdminUserCreate) {
  return api<User>("/api/admin/users", { method: "POST", body: JSON.stringify(payload) });
}

export function adminUpdateUser(id: number, payload: AdminUserUpdate) {
  return api<User>(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export function adminDeleteUser(id: number) {
  return api<void>(`/api/admin/users/${id}`, { method: "DELETE" });
}

// ── Admin settings (password policy, registration) ──
export type PasswordPolicy = {
  min_length: number;
  max_length: number;
  require_digit: boolean;
  require_uppercase: boolean;
  require_symbol: boolean;
  reject_common: boolean;
};

export type AppSettings = {
  registration_open: boolean;
  password_policy: PasswordPolicy;
};

export function adminGetSettings() {
  return api<AppSettings>("/api/admin/settings");
}

export function adminUpdateSettings(payload: {
  registration_open?: boolean;
  password_policy?: PasswordPolicy;
}) {
  return api<AppSettings>("/api/admin/settings", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// ── Brokers / Accounts (used by onboarding wizard) ──
export function listBrokers() {
  return api<Broker[]>("/api/brokers");
}

export function createBroker(payload: {
  name: string;
  broker_profile?: BrokerProfile | string;
  fee_mode?: FeeMode;
  fee_value?: number;
  fee_min?: number | null;
  fee_max?: number | null;
  fee_us_value?: number | null;
  fee_currency?: string;
  monthly_fee?: number;
  fee_tier_override?: number | null;
  capital_gain_mode?: "immediate" | "year_end";
  capital_gain_rate?: number;
  capital_gain_rate_gov?: number;
}) {
  return api<Broker>("/api/brokers", { method: "POST", body: JSON.stringify(payload) });
}

export function createAccount(payload: {
  name: string;
  broker_id?: number | null;
  base_currency?: string;
  cash_balance?: number | string;
}) {
  return api<Account>("/api/accounts", {
    method: "POST",
    body: JSON.stringify({
      ...payload,
      cash_balance: payload.cash_balance !== undefined ? String(payload.cash_balance) : "0",
    }),
  });
}

export type StepUpPoint = {
  from_year: number;
  to_year: number;
  rate: number;
};

export type BondDetail = {
  id?: number;
  bond_type: string;
  issue_date?: string | null;
  maturity_date: string;
  coupon_frequency: number;
  annual_coupon_rate: number | string;
  step_up_schedule?: StepUpPoint[] | null;
  final_bonus_rate: number | string;
  tax_rate: number | string;
  day_count_convention: string;
};

export type Asset = {
  id: number;
  symbol: string;
  name: string;
  isin?: string | null;
  instrument_type: string;
  exchange?: string | null;
  currency: string;
  bond_detail?: BondDetail | null;
};

export type Holding = {
  id: number;
  account_id: number;
  asset_id: number;
  quantity: string;
  avg_cost: string;
  entry_date: string;
  exit_date: string | null;
  accrued_interest_in: string;
  eligible_for_bonus: boolean;
  fee_in?: string;
  closed_at?: string | null;
};

export type HoldingDetail = {
  id: number;
  account_id: number;
  asset_id: number;
  asset_symbol: string;
  asset_name: string;
  instrument_type: string;
  asset_currency: string;
  quantity: string;
  avg_cost: string;
  entry_date: string;
  exit_date: string | null;
  hold_duration_days: number | null;
  current_price: string;
  market_value: string;
  return_value: string;
  return_pct: string;
  accrued_interest_in: string;
  eligible_for_bonus: boolean;
  accrued_interest?: string | null;
  dirty_price?: string | null;
  ytm_gross?: string | null;
  ytm_net?: string | null;
  fee_in?: string;
  closed_at?: string | null;
};

export type HoldingSingleDetail = {
  id: number;
  account_id: number;
  account_name: string;
  asset_id: number;
  asset_symbol: string;
  asset_name: string;
  isin?: string | null;
  instrument_type: string;
  exchange?: string | null;
  asset_currency: string;
  quantity: string;
  avg_cost: string;
  entry_date: string;
  exit_date?: string | null;
  hold_duration_days?: number | null;
  remaining_days?: number | null;
  accrued_interest_in: string;
  eligible_for_bonus: boolean;
  current_price: string;
  cost_basis: string;
  market_value: string;
  return_value: string;
  return_pct: string;
  accrued_interest?: string | null;
  dirty_price?: string | null;
  ytm_gross?: string | null;
  ytm_net?: string | null;
  nominal_yield?: string | null;
  current_yield?: string | null;
  yield_spread?: string | null;
  price_spread?: string | null;
  bond_detail?: BondDetail | null;
  tranche_count?: number;
  all_eligible_for_bonus?: boolean;
  has_eligible_for_bonus?: boolean;
  tranches?: HoldingDetail[];
  fee_in?: string;
  closed_at?: string | null;
};

export type HoldingExitType = "market_sale" | "maturity" | "early_redemption";

export type HoldingExitPayload = {
  exit_type: HoldingExitType;
  exit_date?: string | null;
  quantity?: string | null;
  clean_price?: string | null;
  accrued_interest_out?: string | null;
  fees?: string;
  taxes?: string | null;
  coupons_received?: string | null;
  bonus_received?: string | null;
  notes?: string | null;
};

export type HoldingExitPreview = {
  exit_type: HoldingExitType;
  exit_date: string;
  quantity: string;
  quantity_before: string;
  quantity_after: string;
  clean_price: string;
  accrued_interest_out: string;
  fees: string;
  taxes: string;
  capital_gain_tax: string;
  interest_tax: string;
  tax_mode: string;
  fee_in_allocated: string;
  coupons_received: string;
  bonus_received: string;
  gross_proceeds: string;
  net_proceeds: string;
  cost_basis: string;
  realized_capital_gain: string;
  realized_interest_income: string;
  realized_pnl: string;
  currency: string;
  warnings: string[];
};

export type HoldingExit = HoldingExitPreview & {
  id: number;
  holding_id: number;
  account_id: number;
  account_name: string;
  asset_id: number;
  asset_symbol: string;
  asset_name: string;
  previous_exit_date?: string | null;
  notes?: string | null;
  created_at?: string | null;
};

export type HoldingPriceHistoryPoint = {
  date: string;
  market_price: string | number;
  nominal_price: string | number;
  avg_cost: string | number;
  is_projection: boolean;
};

export type HoldingPriceHistory = {
  symbol: string;
  name: string;
  instrument_type: string;
  nominal_price: string | number;
  avg_cost: string | number;
  current_price: string | number;
  points: HoldingPriceHistoryPoint[];
};

export type BondCalendarItem = {
  holding_id: number;
  asset_symbol: string;
  asset_name: string;
  account_name: string;
  date: string;
  flow_type: string;
  rate: string;
  gross_amount: string;
  tax_amount: string;
  net_amount: string;
};

export type BondPortfolioMetrics = {
  total_nominal: string;
  total_market_value: string;
  weighted_ytm_gross: string;
  weighted_ytm_net: string;
  estimated_annual_income_net: string;
  bonds_count: number;
};

export type BondLookupResponse = {
  symbol: string;
  name: string;
  isin?: string | null;
  exchange: string;
  currency: string;
  instrument_type: string;
  live_price?: string | number | null;
  issue_price?: string | number | null;
  bond_detail: BondDetail;
};

export type PortfolioSummary = {
  account_id: number;
  account_name: string;
  total_value: string;
  total_cost: string;
  total_return: string;
  total_return_pct: string;
  holdings_count: number;
};

export type PortfolioHistoryPoint = {
  date: string;
  value: number;
  cost: number;
  return_pct: number;
  holdings_value?: number;
  holdings_cost?: number;
  holdings_return_pct?: number;
  trades_value?: number;
  trades_cost?: number;
  trades_return_pct?: number;
};

export async function fetchTradeImageBlobUrl(imageId: number, variant: "original" | "annotated" = "original") {
  const response = await fetch(`${API_BASE}/api/uploads/trade-images/${imageId}/content?variant=${variant}`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await response.text());
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function deleteTradeImage(imageId: number) {
  return api<{ deleted: boolean; id: number }>(`/api/uploads/trade-images/${imageId}`, {
    method: "DELETE",
  });
}

// ── Assets ──────────────────────────────────────────
export function fetchAssets(): Promise<Asset[]> {
  return api("/api/assets");
}

export function createAsset(payload: Partial<Asset>): Promise<Asset> {
  return api("/api/assets", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAsset(id: number, payload: Partial<Asset>): Promise<Asset> {
  return api(`/api/assets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteAsset(id: number): Promise<void> {
  return api(`/api/assets/${id}`, { method: "DELETE" });
}

export function syncAssetEuronext(id: number | string): Promise<Asset> {
  return api(`/api/assets/${id}/sync-euronext`, { method: "POST" });
}

// ── Accounts ────────────────────────────────────────
export function fetchAccounts(): Promise<Account[]> {
  return api("/api/accounts");
}

// ── Holdings ────────────────────────────────────────
export function fetchHoldings(accountId?: number): Promise<Holding[]> {
  const params = accountId ? `?account_id=${accountId}` : "";
  return api(`/api/holdings${params}`);
}

export function createHolding(payload: {
  account_id: number;
  asset_id: number;
  quantity: string;
  avg_cost: string;
  entry_date: string;
  exit_date?: string | null;
  accrued_interest_in?: string;
  eligible_for_bonus?: boolean;
  fee_in?: string;
}): Promise<Holding> {
  return api("/api/holdings", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchBondCalendar(
  accountId?: number,
  fromDate?: string,
  toDate?: string,
  aggregate = false,
): Promise<BondCalendarItem[]> {
  const params = new URLSearchParams();
  if (accountId) params.set("account_id", String(accountId));
  if (fromDate) params.set("from_date", fromDate);
  if (toDate) params.set("to_date", toDate);
  if (aggregate) params.set("aggregate", "true");
  const q = params.toString();
  return api(`/api/bonds/calendar${q ? `?${q}` : ""}`);
}

export async function downloadBondCalendarIcs(params?: {
  accountId?: number;
  holdingId?: number;
  fromDate?: string;
  toDate?: string;
  flowType?: string;
  aggregate?: boolean;
}): Promise<void> {
  const q = new URLSearchParams();
  if (params?.accountId) q.set("account_id", String(params.accountId));
  if (params?.holdingId) q.set("holding_id", String(params.holdingId));
  if (params?.fromDate) q.set("from_date", params.fromDate);
  if (params?.toDate) q.set("to_date", params.toDate);
  if (params?.flowType) q.set("flow_type", params.flowType);
  if (params?.aggregate !== undefined) q.set("aggregate", String(params.aggregate));

  const qs = q.toString();
  const response = await fetch(`${API_BASE}/api/bonds/calendar.ics${qs ? `?${qs}` : ""}`, {
    credentials: "include",
  });
  if (!response.ok) throw await parseApiError(response);
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition");
  let filename = `cedole-tradingjournal-${new Date().toISOString().slice(0, 10)}.ics`;
  if (disposition && disposition.includes("filename=")) {
    const match = disposition.match(/filename="?([^"]+)"?/);
    if (match && match[1]) filename = match[1];
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function fetchBondMetrics(accountId?: number): Promise<BondPortfolioMetrics> {
  const params = new URLSearchParams();
  if (accountId) params.set("account_id", String(accountId));
  const q = params.toString();
  return api(`/api/bonds/metrics${q ? `?${q}` : ""}`);
}

export function lookupBond(query: string): Promise<BondLookupResponse> {
  return api("/api/bonds/lookup", {
    method: "POST",
    body: JSON.stringify({ query }),
  });
}
export function updateHolding(id: number, payload: Partial<Holding>): Promise<Holding> {
  return api(`/api/holdings/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteHolding(id: number): Promise<void> {
  return api(`/api/holdings/${id}`, { method: "DELETE" });
}

// ── Exchanges ───────────────────────────────────────
export const exchangesApi = {
  list: () => api<Exchange[]>("/api/exchanges"),
  create: (payload: Omit<Exchange, "id">) =>
    api<Exchange>("/api/exchanges", { method: "POST", body: JSON.stringify(payload) }),
  update: (id: number, payload: Partial<Omit<Exchange, "id">>) =>
    api<Exchange>(`/api/exchanges/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  delete: (id: number) =>
    api<{ deleted: boolean }>(`/api/exchanges/${id}`, { method: "DELETE" }),
  linkToBroker: (brokerId: number, exchangeId: number) =>
    api<Exchange[]>(`/api/brokers/${brokerId}/exchanges/${exchangeId}`, { method: "POST" }),
  unlinkFromBroker: (brokerId: number, exchangeId: number) =>
    api<{ unlinked: boolean }>(`/api/brokers/${brokerId}/exchanges/${exchangeId}`, { method: "DELETE" }),
  seedDirecta: () =>
    api<Exchange[]>("/api/exchanges/seed/directa", { method: "POST" }),
  syncTickers: (exchangeId: number) =>
    api<TickerImportResult>(`/api/exchanges/${exchangeId}/sync-tickers`, { method: "POST" }),
};

// ── Portfolio ───────────────────────────────────────
export function fetchPortfolioDetails(accountId?: number): Promise<HoldingDetail[]> {
  const params = accountId ? `?account_id=${accountId}` : "";
  return api(`/api/portfolio/details${params}`);
}

export function fetchPortfolioSummary(accountId?: number): Promise<PortfolioSummary[]> {
  const params = accountId ? `?account_id=${accountId}` : "";
  return api(`/api/portfolio/summary${params}`);
}

export type PortfolioRiskDetails = {
  n_obs: number;
  n_assets: number;
  portfolio_vol_annual: number;
  weighted_avg_asset_vol_annual: number;
  diversification_ratio: number;
  volatility_drag: number;
  shrinkage_delta: number;
  condition_number: number | null;
  min_variance_weights: number[] | null;
  beta: number | null;
  alpha: number | null;
};

export type PortfolioRiskResponse = {
  available: boolean;
  reason?: string;
  symbols?: string[];
  weights?: number[];
  risk?: PortfolioRiskDetails;
};

export function fetchPortfolioRisk(accountId?: number): Promise<PortfolioRiskResponse> {
  const params = accountId ? `?account_id=${accountId}` : "";
  return api(`/api/portfolio/risk${params}`);
}

export function fetchPortfolioHistory(accountId?: number): Promise<PortfolioHistoryPoint[]> {
  const params = accountId ? `?account_id=${accountId}` : "";
  return api(`/api/portfolio/history${params}`);
}

export function fetchHoldingDetail(
  holdingId: number | string,
  aggregate = false,
): Promise<HoldingSingleDetail> {
  const params = aggregate ? "?aggregate=true" : "";
  return api(`/api/portfolio/holdings/${holdingId}${params}`);
}

export function fetchHoldingPriceHistory(
  holdingId: number | string,
  aggregate = false,
): Promise<HoldingPriceHistory> {
  const params = aggregate ? "?aggregate=true" : "";
  return api(`/api/portfolio/holdings/${holdingId}/price-history${params}`);
}

export function fetchHoldingCalendar(
  holdingId: number | string,
  aggregate = false,
): Promise<BondCalendarItem[]> {
  const params = aggregate ? "?aggregate=true" : "";
  return api(`/api/portfolio/holdings/${holdingId}/calendar${params}`);
}

export function syncHoldingEuronext(holdingId: number | string): Promise<HoldingSingleDetail> {
  return api(`/api/portfolio/holdings/${holdingId}/sync-euronext`, { method: "POST" });
}

export function previewHoldingExit(
  holdingId: number | string,
  payload: HoldingExitPayload,
): Promise<HoldingExitPreview> {
  return api(`/api/holdings/${holdingId}/exits/preview`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createHoldingExit(
  holdingId: number | string,
  payload: HoldingExitPayload,
): Promise<HoldingExit> {
  return api(`/api/holdings/${holdingId}/exits`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function previewHoldingBulkExit(
  holdingId: number | string,
  payload: HoldingExitPayload,
): Promise<HoldingExitPreview> {
  return api(`/api/holdings/${holdingId}/exits/bulk/preview`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createHoldingBulkExit(
  holdingId: number | string,
  payload: HoldingExitPayload,
): Promise<HoldingExit[]> {
  return api(`/api/holdings/${holdingId}/exits/bulk`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchHoldingExits(
  holdingId: number | string,
  aggregate = false,
): Promise<HoldingExit[]> {
  const params = aggregate ? "?aggregate=true" : "";
  return api(`/api/holdings/${holdingId}/exits${params}`);
}

export function deleteHoldingExit(exitId: number | string): Promise<{ ok: boolean }> {
  return api(`/api/holdings/exits/${exitId}`, { method: "DELETE" });
}

export function fetchPortfolioExits(accountId?: number): Promise<HoldingExit[]> {
  const params = accountId ? `?account_id=${accountId}` : "";
  return api(`/api/portfolio/exits${params}`);
}

// ── Tickers ─────────────────────────────────────────
export type Ticker = {
  id: number;
  name: string;
  isin: string | null;
  symbol: string;
  market: string;
  currency: string | null;
};

export type TickerImportResult = {
  imported: number;
  updated: number;
  skipped: number;
  total: number;
};

export const tickersApi = {
  search: (q: string, limit = 10): Promise<Ticker[]> =>
    api(`/api/tickers/search?q=${encodeURIComponent(q)}&limit=${limit}`),

  count: (): Promise<{ total: number }> =>
    api("/api/tickers/count"),

  import: (file: File): Promise<TickerImportResult> => {
    const form = new FormData();
    form.append("file", file);
    return api("/api/tickers/import", { method: "POST", body: form });
  },

  clear: (): Promise<void> =>
    api("/api/tickers", { method: "DELETE" }),
  syncEuronext: (market = "milan"): Promise<TickerImportResult> =>
    api(`/api/tickers/sync-euronext?market=${encodeURIComponent(market)}`, { method: "POST" }),

  listEuronextMarkets: (): Promise<Array<{ code: string; name: string }>> =>
    api("/api/tickers/euronext-markets"),
};

// ── Dashboard ───────────────────────────────────────
export type TradeStat = {
  id?: number;
  symbol: string;
  asset_id?: number | null;
  side: string;
  status: string;
  net_pnl: string;
  return_pct: number;
  closed_date: string | null;
};

export type MonthlyPnlPoint = {
  month: string; // "YYYY-MM"
  realized: string;
  count: number;
};

export type WeeklyPnlPoint = {
  week: string; // "YYYY-Www"
  realized: string;
  count: number;
};

export type DashboardAllocation = {
  symbol: string;
  name: string;
  instrument_type: string;
  market_value: string;
  weight_pct: number;
  asset_id?: number | null;
  holding_id?: number | null;
  trade_id?: number | null;
};
export type StrategyHealthMetrics = {
  n_obs: number;
  n_trials: number;
  ann_return: number;
  cagr: number;
  ann_vol: number;
  sharpe: number;
  sharpe_t_stat: number;
  sharpe_t_stat_autocorr: number;
  sharpe_p_value: number;
  psr: number;
  dsr: number | null;
  min_track_record: number | null;
  max_drawdown: number;
  longest_drawdown_periods: number;
  confidence: number;
  parametric_var: number;
  historical_var: number;
  parametric_es: number;
  historical_es: number;
  skew: number;
  kurtosis: number;
  kelly_full: number;
  kelly_half: number;
  verdict: "edge looks real" | "promising but unproven" | "no evidence of edge" | string;
  reasons: string[];
};

export type DashboardKpis = {
  trade_count: number;
  wins: number;
  losses: number;
  breakeven: number;
  win_rate: number;
  profit_factor: number;
  gross_wins: string;
  gross_losses: string;
  avg_win: string;
  avg_loss: string;
  best_trade: TradeStat | null;
  worst_trade: TradeStat | null;
  top_trades: TradeStat[];
  monthly_pnl: MonthlyPnlPoint[];
  weekly_pnl?: WeeklyPnlPoint[];
  open_positions: number;
  realized_pnl: string;
  holding_realized_pnl?: string;
  holding_exits_count?: number;
  unrealized_pnl: string;
  total_pnl: string;
  kpi_currency: string;
  capital_gain_tax_estimate: string;
  capital_gain_tax_standard?: string;
  capital_gain_tax_gov?: string;
  capital_gain_loss_offset: string;
  capital_gain_loss_standard?: string;
  capital_gain_loss_gov?: string;
  capital_gain_loss_nominal?: string;
  capital_gain_currency: string;
  equity_curve: { date: string; value: number }[];
  portfolio_history: PortfolioHistoryPoint[];
  all_assets_daily_pnl: AllAssetsPnlPoint[];
  asset_allocation: DashboardAllocation[];
  asset_classes: DashboardAllocation[];
  risk_metrics?: StrategyHealthMetrics | null;
};

export function dashboardKpis(): Promise<DashboardKpis> {
  return api("/api/dashboard/kpis");
}

// ── Data Export / Import ────────────────────────────
export async function exportAllData(): Promise<Blob> {
  const response = await fetch(`${API_BASE}/api/data/export`, {
    credentials: "include",
  });
  if (!response.ok) throw await parseApiError(response);
  return response.blob();
}

export async function importAllData(file: File): Promise<{ imported: Record<string, number> }> {
  const formData = new FormData();
  formData.append("file", file);
  return api("/api/data/import", {
    method: "POST",
    body: formData,
  });
}

// ── Performance / Daily P&L ─────────────────────────
export type DailyPnlPoint = {
  date: string;
  total_value: string;
  total_cost: string;
  total_return: string;
  day_pnl: string;
  day_pnl_pct: string;
  cumulative_pnl: string;
  net_cash_flow: string;
  investment_inflows?: string;
  total_wealth?: string;
};

export function fetchDailyPnl(accountId?: number): Promise<DailyPnlPoint[]> {
  const params = accountId ? `?account_id=${accountId}` : "";
  return api(`/api/snapshots/daily/pnl${params}`);
}

export interface PortfolioBackfillResult {
  created: number;
  updated: number;
  skipped: number;
  days: number;
}

export function backfillPortfolioSnapshots(days = 90): Promise<PortfolioBackfillResult> {
  return api(`/api/snapshots/portfolio/backfill?days=${days}`, {
    method: "POST",
  });
}

export type AllAssetsPnlPoint = {
  date: string;
  holdings_value: string;
  trades_value: string;
  total_value: string;
  day_pnl: string;
  day_pnl_pct: string;
  cumulative_pnl: string;
  net_cash_flow: string;
  investment_inflows?: string;
  total_wealth?: string;
};

// ── Cash Ledger ──────────────────────────────────────
export type CashLedgerEntryType =
  | "deposit"
  | "withdrawal"
  | "coupon"
  | "bond_bonus"
  | "bond_redemption"
  | "dividend"
  | "asset_sale";

export type CashLedgerEntry = {
  id: number;
  account_id: number;
  entry_type: CashLedgerEntryType;
  amount: string;
  description: string | null;
  entry_date: string;
};

export function fetchLedgerEntries(accountId?: number): Promise<CashLedgerEntry[]> {
  const params = accountId ? `?account_id=${accountId}` : "";
  return api(`/api/ledger${params}`);
}

export function createLedgerEntry(payload: {
  account_id: number;
  entry_type: "deposit" | "withdrawal";
  amount: string;
  description?: string | null;
  entry_date?: string;
}): Promise<CashLedgerEntry> {
  return api("/api/ledger", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateLedgerEntry(
  id: number,
  payload: Partial<Omit<CashLedgerEntry, "id" | "account_id">>
): Promise<CashLedgerEntry> {
  return api(`/api/ledger/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteLedgerEntry(id: number): Promise<{ ok: boolean }> {
  return api(`/api/ledger/${id}`, { method: "DELETE" });
}

export type TradeIdeaStatus = "watching" | "triggered" | "stale" | "closed" | "converted";

export interface TradeIdea {
  id: number;
  user_id: number;
  symbol: string;
  market: string;
  direction: "long" | "short";
  initial_price: string;
  trigger_price: string;
  trigger_condition: "<=" | ">=";
  stop_loss?: string | null;
  target_price?: string | null;
  thesis_notes?: string | null;
  tags: string[];
  status: TradeIdeaStatus;
  stale_days: number;
  expire_days: number;
  stale_at: string;
  expires_at: string;
  triggered_at?: string | null;
  triggered_price?: string | null;
  closed_at?: string | null;
  trade_id?: number | null;
  created_at: string;
  updated_at: string;
  current_price?: string | null;
  distance_pct?: string | null;
  alert_key?: string;
  is_acknowledged?: boolean;
}

export interface TradeIdeaCounts {
  all: number;
  watching: number;
  triggered: number;
  stale: number;
  closed: number;
  converted: number;
}

export interface TradeIdeaListResult {
  items: TradeIdea[];
  counts: TradeIdeaCounts;
}

export interface TradeIdeaCreatePayload {
  symbol: string;
  market?: string;
  direction?: "long" | "short";
  initial_price?: string | number;
  trigger_price: string | number;
  trigger_condition?: "<=" | ">=";
  stop_loss?: string | number;
  target_price?: string | number;
  thesis_notes?: string;
  tags?: string[];
  stale_days?: number;
  expire_days?: number;
}

export interface TradeIdeaUpdatePayload {
  symbol?: string;
  market?: string;
  direction?: "long" | "short";
  trigger_price?: string | number;
  trigger_condition?: "<=" | ">=";
  stop_loss?: string | number | null;
  target_price?: string | number | null;
  thesis_notes?: string | null;
  tags?: string[];
  stale_days?: number;
  expire_days?: number;
}

export interface TradeIdeaAlertsResult {
  unread_count: number;
  items: TradeIdea[];
}

export interface TradePriceAlert {
  id: number;
  alert_key: string;
  trade_id: number;
  symbol: string;
  side: "long" | "short";
  alert_type: "take_profit" | "stop_loss";
  threshold_price: string | number;
  current_price: string | number;
  delta_pct: string | number;
  account_id: number;
  account_name?: string | null;
  market?: string | null;
  is_acknowledged?: boolean;
}

export interface BondCouponAlert {
  id: string;
  alert_key: string;
  holding_id: number;
  asset_id: number;
  asset_symbol: string;
  asset_name: string;
  account_id: number;
  account_name?: string | null;
  coupon_date: string;
  gross_amount: string | number;
  net_amount: string | number;
  currency: string;
  is_acknowledged?: boolean;
}

export interface BondMaturityAlert {
  id: number;
  alert_key: string;
  holding_id: number;
  asset_id: number;
  asset_symbol: string;
  asset_name: string;
  isin?: string | null;
  account_id: number;
  account_name?: string | null;
  maturity_date: string;
  days_remaining: number;
  nominal_value: string | number;
  final_bonus_rate?: string | number | null;
  currency: string;
  is_acknowledged?: boolean;
}

export interface AlertCounts {
  all: number;
  trades: number;
  coupons: number;
  maturities: number;
  scouting: number;
}

export interface UnifiedAlertsResult {
  unread_count: number;
  counts: AlertCounts;
  trades: TradePriceAlert[];
  coupons: BondCouponAlert[];
  maturities: BondMaturityAlert[];
  scouting: TradeIdea[];
}

export interface AlertAcknowledgeResponse {
  success: boolean;
  acknowledged_keys: string[];
}

export const alertsApi = {
  getUnifiedAlerts: (targetDate?: string, includeAcknowledged = false): Promise<UnifiedAlertsResult> => {
    const q = new URLSearchParams();
    if (targetDate) q.set("target_date", targetDate);
    if (includeAcknowledged) q.set("include_acknowledged", "true");
    const qs = q.toString() ? `?${q.toString()}` : "";
    return api(`/api/alerts${qs}`);
  },
  acknowledge: (alertKey: string): Promise<AlertAcknowledgeResponse> =>
    api("/api/alerts/acknowledge", {
      method: "POST",
      body: JSON.stringify({ alert_key: alertKey }),
    }),
  acknowledgeAll: (alertKeys?: string[]): Promise<AlertAcknowledgeResponse> =>
    api("/api/alerts/acknowledge-all", {
      method: "POST",
      body: JSON.stringify(alertKeys ? { alert_keys: alertKeys } : {}),
    }),
  unacknowledge: (alertKey: string): Promise<AlertAcknowledgeResponse> =>
    api(`/api/alerts/acknowledge/${encodeURIComponent(alertKey)}`, {
      method: "DELETE",
    }),
};

export const tradeIdeasApi = {
  list: (params?: { status?: string; search?: string; tag?: string }): Promise<TradeIdeaListResult> => {
    const q = new URLSearchParams();
    if (params?.status && params.status !== "all") q.set("status", params.status);
    if (params?.search) q.set("search", params.search);
    if (params?.tag) q.set("tag", params.tag);
    const query = q.toString() ? `?${q.toString()}` : "";
    return api(`/api/trade-ideas${query}`);
  },
  get: (id: number): Promise<TradeIdea> => api(`/api/trade-ideas/${id}`),
  create: (payload: TradeIdeaCreatePayload): Promise<TradeIdea> =>
    api("/api/trade-ideas", { method: "POST", body: JSON.stringify(payload) }),
  update: (id: number, payload: TradeIdeaUpdatePayload): Promise<TradeIdea> =>
    api(`/api/trade-ideas/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  delete: (id: number): Promise<{ ok: boolean }> => api(`/api/trade-ideas/${id}`, { method: "DELETE" }),
  renew: (id: number, days?: number): Promise<TradeIdea> => {
    const query = days ? `?days=${days}` : "";
    return api(`/api/trade-ideas/${id}/renew${query}`, { method: "POST" });
  },
  close: (id: number): Promise<TradeIdea> => api(`/api/trade-ideas/${id}/close`, { method: "POST" }),
  convert: (id: number, trade_id: number): Promise<TradeIdea> =>
    api(`/api/trade-ideas/${id}/convert`, { method: "POST", body: JSON.stringify({ trade_id }) }),
  refreshPrices: (): Promise<{ ok: boolean; stats: Record<string, number> }> =>
    api("/api/trade-ideas/refresh-prices", { method: "POST" }),
  getAlerts: (): Promise<TradeIdeaAlertsResult> => api("/api/trade-ideas/alerts"),
};

export interface AnalysisTargetItem {
  symbol: string;
  name: string;
  instrument_type: string;
  market: string;
  holding_id?: number | null;
  trade_idea_id?: number | null;
  trade_id?: number | null;
  quantity?: number | null;
  avg_cost?: number | null;
  side?: string | null;
  stop_loss?: number | null;
  target_price?: number | null;
  target_source: "holding" | "trade_idea" | "trade";
}

export interface AnalysisRunPayload {
  symbol: string;
  market?: string;
  holding_id?: number | null;
  trade_idea_id?: number | null;
  trade_id?: number | null;
  language?: "it" | "en";
  direction?: "both" | "long" | "short";
}

export interface AnalysisReportSummary {
  id: number;
  symbol: string;
  market: string;
  trade_id?: number | null;
  status: "pending" | "running" | "completed" | "failed";
  language: "it" | "en";
  trigger_mode: "manual" | "scheduled";
  overall_score?: number | null;
  target_direction?: string | null;
  llm_model_used?: string | null;
  error_message?: string | null;
  created_at: string;
  completed_at?: string | null;
}

export interface AnalysisReportDetail {
  id: number;
  user_id: number;
  symbol: string;
  market: string;
  holding_id?: number | null;
  trade_idea_id?: number | null;
  trade_id?: number | null;
  language: "it" | "en";
  trigger_mode: "manual" | "scheduled";
  status: "pending" | "running" | "completed" | "failed";
  completed_at?: string | null;
  technical_report?: string | null;
  fundamental_report?: string | null;
  cyclical_report?: string | null;
  bull_thesis?: string | null;
  bear_thesis?: string | null;
  lead_synthesis?: string | null;
  coaching_report?: string | null;
  overall_score?: number | null;
  action_suggestions: string[];
  risk_warnings: string[];
  data_snapshot: Record<string, unknown>;
  llm_model_used?: string | null;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LlmConfig {
  provider: "gemini" | "openai" | "anthropic" | "ollama" | "openrouter" | "opencode" | "mock";
  model?: string;
  api_key?: string;
  base_url?: string;
}

export interface TestLlmPayload {
  provider: string;
  model?: string;
  api_key?: string;
  base_url?: string;
}

export interface TestLlmResult {
  success: boolean;
  latency_ms?: number | null;
  message: string;
  error?: string | null;
}

export interface AnalysisPurgePayload {
  older_than_days?: number;
  only_failed?: boolean;
  all_reports?: boolean;
}

export interface AnalysisPurgeResult {
  deleted_count: number;
  message: string;
}

export interface CandlePoint {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LineDataPoint {
  time: string;
  value: number;
}

export interface CyclicalWavePoint {
  time: string;
  value: number;
  is_projection: boolean;
}

export interface CyclicalTurningPoint {
  date: string;
  type: "trough" | "peak";
  value: number;
  label: string;
  is_projection?: boolean;
  window_start?: string;
  window_end?: string;
}

export interface AnalysisChartData {
  symbol: string;
  market: string;
  candles: CandlePoint[];
  technical: {
    sma_20?: LineDataPoint[];
    sma_50?: LineDataPoint[];
    sma_200?: LineDataPoint[];
    ema_20?: LineDataPoint[];
    ema_50?: LineDataPoint[];
    ema_200?: LineDataPoint[];
    supports?: number[];
    resistances?: number[];
    coach_levels?: {
      stop_loss?: number | null;
      target_price?: number | null;
    };
  };
  cyclical: {
    hurst_exponent?: number | null;
    regime?: string | null;
    dominant_periods?: number[];
    composite_wave?: CyclicalWavePoint[];
    turning_points?: CyclicalTurningPoint[];
    forward_days?: number;
  };
}

export const analysisApi = {
  getTargets: (): Promise<AnalysisTargetItem[]> => api("/api/analysis/targets"),
  run: (payload: AnalysisRunPayload): Promise<AnalysisReportSummary> =>
    api("/api/analysis/run", { method: "POST", body: JSON.stringify(payload) }),
  getHistory: (symbol?: string, limit = 100, status?: string, tradeId?: number): Promise<AnalysisReportSummary[]> => {
    const q = new URLSearchParams();
    if (symbol) q.set("symbol", symbol);
    if (limit) q.set("limit", String(limit));
    if (status) q.set("status", status);
    if (tradeId != null) q.set("trade_id", String(tradeId));
    const query = q.toString() ? `?${q.toString()}` : "";
    return api(`/api/analysis/history${query}`);
  },
  get: (id: number): Promise<AnalysisReportDetail> => api(`/api/analysis/${id}`),
  getChartData: (id: number): Promise<AnalysisChartData> => api(`/api/analysis/${id}/chart-data`),
  delete: (id: number): Promise<{ ok: boolean }> => api(`/api/analysis/${id}`, { method: "DELETE" }),
  purge: (payload: AnalysisPurgePayload): Promise<AnalysisPurgeResult> =>
    api("/api/analysis/purge", { method: "POST", body: JSON.stringify(payload) }),
  testLlm: (payload: TestLlmPayload): Promise<TestLlmResult> =>
    api("/api/analysis/test-llm", { method: "POST", body: JSON.stringify(payload) }),
};
