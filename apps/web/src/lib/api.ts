import { reportApiFailure } from "./report";

export const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://api.addrpass.com";

type FetchOptions = {
  method?: string;
  body?: unknown;
  token?: string;
};

/** An API refusal. `status` lets callers tell "signed out" from "try again later". */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function apiFetch<T>(path: string, opts: FetchOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (opts.token) {
    headers["Authorization"] = `Bearer ${opts.token}`;
  }

  const method = opts.method || "GET";
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch (err) {
    reportApiFailure({ path, method, failure: "network" });
    throw err;
  }
  if (res.status >= 500) reportApiFailure({ path, method, failure: res.status });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status === 429 ? "Too many requests. Wait a minute and try again." : err.error || "Request failed", res.status);
  }

  if (res.status === 204) return {} as T;
  return res.json();
}

// Auth
export type User = {
  id: string;
  email: string;
  name: string;
  email_verified: boolean;
  created_at: string;
};

export type AuthResponse = {
  token: string;
  user: User;
};

export function register(email: string, password: string, name: string) {
  return apiFetch<AuthResponse>("/api/v1/auth/register", {
    method: "POST",
    body: { email, password, name },
  });
}

export function login(email: string, password: string) {
  return apiFetch<AuthResponse>("/api/v1/auth/login", {
    method: "POST",
    body: { email, password },
  });
}

export function getMe(token: string) {
  return apiFetch<User>("/api/v1/auth/me", { token });
}

export function verifyEmail(token: string, code: string) {
  return apiFetch<User>("/api/v1/auth/verify-email", { method: "POST", token, body: { code } });
}

export function resendVerification(token: string) {
  return apiFetch<{ status: string }>("/api/v1/auth/resend-verification", { method: "POST", token });
}

export function forgotPassword(email: string) {
  return apiFetch<{ status: string }>("/api/v1/auth/forgot-password", { method: "POST", body: { email } });
}

export function resetPassword(email: string, code: string, password: string) {
  return apiFetch<{ status: string }>("/api/v1/auth/reset-password", { method: "POST", body: { email, code, password } });
}

// Addresses
export type Address = {
  id: string;
  user_id: string;
  label: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  post_code: string;
  country: string;
  phone: string;
  created_at: string;
  updated_at: string;
};

export type CreateAddressInput = {
  label: string;
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  post_code: string;
  country: string;
  phone?: string;
};

export function createAddress(token: string, data: CreateAddressInput) {
  return apiFetch<Address>("/api/v1/addresses", {
    method: "POST",
    body: data,
    token,
  });
}

export function listAddresses(token: string) {
  return apiFetch<Address[]>("/api/v1/addresses", { token });
}

export function deleteAddress(token: string, id: string) {
  return apiFetch<void>(`/api/v1/addresses/${id}`, {
    method: "DELETE",
    token,
  });
}

// Shares
export type ShareScope = "full" | "delivery" | "zone" | "verify";

export type Share = {
  id: string;
  address_id: string;
  token: string;
  access_type: string;
  scope: ShareScope;
  has_pin?: boolean;
  expires_at?: string | null;
  max_accesses?: number | null;
  access_count: number;
  active: boolean;
  created_at: string;
  /** Set on a pass that answers an address request: only `held_by` can read it. */
  request_id?: string;
  request_title?: string;
  held_by?: string;
};

export type CreateShareInput = {
  address_id: string;
  access_type: "public" | "authenticated";
  scope?: ShareScope;
  pin?: string;
  expires_at?: string;
  max_accesses?: number;
};

export type CreateShareResponse = {
  share: Share;
  url: string;
};

export function createShare(token: string, data: CreateShareInput) {
  return apiFetch<CreateShareResponse>("/api/v1/shares", {
    method: "POST",
    body: data,
    token,
  });
}

export function listShares(token: string) {
  return apiFetch<Share[]>("/api/v1/shares", { token });
}

export function revokeShare(token: string, id: string) {
  return apiFetch<void>(`/api/v1/shares/${id}/revoke`, {
    method: "PATCH",
    token,
  });
}

export function deleteShare(token: string, id: string) {
  return apiFetch<void>(`/api/v1/shares/${id}`, {
    method: "DELETE",
    token,
  });
}

// Access logs
export type AccessLog = {
  id: string;
  share_id: string;
  ip: string;
  user_agent: string;
  event?: "resolve" | "scan" | "delivered" | "export";
  outcome?: "allowed" | "refused";
  reason?: string;
  country?: string;
  business_name?: string;
  reader_name?: string;
  courier_id?: string;
  label_reference?: string;
  access_at: string;
};

export function getAccessLogs(token: string, shareId: string) {
  return apiFetch<AccessLog[]>(`/api/v1/shares/${shareId}/accesses`, { token });
}

// Public resolution of a pass. The PIN travels in a header, never in the URL.
export type ResolvedAddress = Partial<Pick<Address, "label" | "line1" | "line2" | "city" | "state" | "post_code" | "country" | "phone">>;

export type ResolveResult =
  | { status: "resolved"; address: ResolvedAddress; scope: string }
  | { status: "pin_required" }
  | { status: "error"; message: string };

export async function resolvePass(shareToken: string, pin?: string): Promise<ResolveResult> {
  try {
    const res = await fetch(`${API_URL}/api/v1/resolve/${encodeURIComponent(shareToken)}`, {
      headers: pin ? { "X-AddrPass-Pin": pin } : undefined,
    });
    if (res.status === 403) return { status: "pin_required" };
    if (res.status === 401) return { status: "error", message: "This pass can be read only by the business it was issued to." };
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      return { status: "error", message: err.error || "This pass cannot be read." };
    }
    const data = await res.json();
    return { status: "resolved", address: data.address, scope: data.scope };
  } catch {
    return { status: "error", message: "The server could not be reached." };
  }
}

export function passURL(shareToken: string) {
  const origin = typeof window === "undefined" ? "https://addrpass.com" : window.location.origin;
  return `${origin}/resolve/?t=${encodeURIComponent(shareToken)}`;
}

// QR Code URL
export function getQRCodeURL(shareToken: string) {
  return `${API_URL}/api/v1/qr/${shareToken}`;
}

export function updateAddress(token: string, id: string, data: Partial<CreateAddressInput>) {
  return apiFetch<Address>(`/api/v1/addresses/${id}`, { method: "PUT", body: data, token });
}

// Activity across every pass of the signed-in user
export type Activity = AccessLog & { address_id: string };

export function listActivity(token: string, limit = 50) {
  return apiFetch<Activity[]>(`/api/v1/activity?limit=${limit}`, { token });
}

// Account
export function updateName(token: string, name: string) {
  return apiFetch<User>("/api/v1/auth/me", { method: "PATCH", body: { name }, token });
}

export function changePassword(token: string, currentPassword: string, newPassword: string) {
  return apiFetch<{ status: string }>("/api/v1/auth/password", {
    method: "POST",
    body: { current_password: currentPassword, new_password: newPassword },
    token,
  });
}

export function deleteAccount(token: string, password: string) {
  return apiFetch<void>("/api/v1/auth/me", { method: "DELETE", body: { password }, token });
}

// Plan and usage. A limit of -1 means unlimited.
export type Usage = {
  plan: string;
  month: string;
  resolutions_used: number;
  resolutions_limit: number;
  hard_limit: boolean;
  addresses_used: number;
  addresses_limit: number;
  shares_used: number;
  shares_limit: number;
  requests_open: number;
  requests_limit: number;
  request_answers_limit: number;
  history: { month: string; resolutions: number }[] | null;
  /** False where the server has no payment provider: nothing can be bought. */
  billing_available?: boolean;
  subscription?: Subscription;
};

/** The account's subscription, as the payment provider last reported it. */
export type Subscription = {
  /** active, trialing, past_due, unpaid, incomplete, canceled; absent when there never was one. */
  status?: string;
  interval?: "month" | "year";
  current_period_end?: string | null;
  cancel_at_period_end: boolean;
  /** True once the account has started a purchase: it can open the billing page. */
  has_customer: boolean;
};

export type PaidPlan = "pro" | "business";

export function getUsage(token: string) {
  return apiFetch<Usage>("/api/v1/billing/usage", { token });
}

/** Usage, after the server has asked the payment provider for the subscription as it is now. */
export function refreshBilling(token: string) {
  return apiFetch<Usage>("/api/v1/billing/refresh", { method: "POST", token });
}

/** The address of the payment page for a plan. */
export function startCheckout(token: string, plan: PaidPlan, interval: "month" | "year") {
  return apiFetch<{ url: string }>("/api/v1/billing/checkout", { method: "POST", token, body: { plan, interval } });
}

/** The address of the page where a subscriber changes plan or card, reads invoices, or cancels. */
export function openBillingPortal(token: string) {
  return apiFetch<{ url: string }>("/api/v1/billing/portal", { method: "POST", token });
}

// Delegations: a business holding access to a pass
export type Delegation = {
  id: string;
  share_id: string;
  from_business_id?: string;
  from_business_name?: string;
  to_business_id: string;
  to_business_name?: string;
  scope: ShareScope;
  scan_scope?: ShareScope;
  expires_at?: string | null;
  max_accesses?: number | null;
  access_count: number;
  active: boolean;
  note?: string;
  created_at: string;
};

export function listDelegations(token: string, shareId: string) {
  return apiFetch<Delegation[]>(`/api/v1/shares/${shareId}/delegations`, { token });
}

export function createDelegation(token: string, data: { share_id: string; to_business_id: string; scope: ShareScope; note?: string }) {
  return apiFetch<Delegation>("/api/v1/delegations", { method: "POST", body: data, token });
}

export function revokeDelegation(token: string, id: string) {
  return apiFetch<void>(`/api/v1/delegations/${id}/revoke`, { method: "PATCH", token });
}

// Businesses
export type Business = { id: string; name: string; owner_id: string; created_at: string };

export function listBusinesses(token: string) {
  return apiFetch<Business[]>("/api/v1/businesses", { token });
}

export function createBusiness(token: string, name: string) {
  return apiFetch<Business>("/api/v1/businesses", { method: "POST", body: { name }, token });
}

export function listGrants(token: string, businessId: string) {
  return apiFetch<Delegation[]>(`/api/v1/businesses/${businessId}/grants`, { token });
}

// API keys
export type APIKey = {
  id: string;
  business_id: string;
  client_id: string;
  name: string;
  scopes: string[];
  rate_limit_per_hour: number;
  active: boolean;
  last_used_at?: string | null;
  created_at: string;
};

export function listAPIKeys(token: string, businessId: string) {
  return apiFetch<APIKey[]>(`/api/v1/businesses/${businessId}/api-keys`, { token });
}

export function createAPIKey(token: string, businessId: string, data: { name: string; scopes: string[] }) {
  return apiFetch<{ api_key: APIKey; client_secret: string }>(`/api/v1/businesses/${businessId}/api-keys`, { method: "POST", body: data, token });
}

export function revokeAPIKey(token: string, keyId: string) {
  return apiFetch<void>(`/api/v1/api-keys/${keyId}/revoke`, { method: "PATCH", token });
}

// OAuth apps
export type OAuthApp = {
  id: string;
  business_id: string;
  name: string;
  logo_url?: string;
  redirect_uris: string[];
  client_id: string;
  active: boolean;
  created_at: string;
};

export function listOAuthApps(token: string, businessId: string) {
  return apiFetch<OAuthApp[]>(`/api/v1/businesses/${businessId}/oauth-apps`, { token });
}

export function createOAuthApp(token: string, businessId: string, data: { name: string; logo_url?: string; redirect_uris: string[] }) {
  return apiFetch<{ app: OAuthApp; client_secret: string }>(`/api/v1/businesses/${businessId}/oauth-apps`, { method: "POST", body: data, token });
}

export function revokeOAuthApp(token: string, appId: string) {
  return apiFetch<void>(`/api/v1/oauth-apps/${appId}/revoke`, { method: "PATCH", token });
}

// Webhooks. The signing secret is returned once, by the create call.
export type Webhook = {
  id: string;
  url: string;
  secret?: string;
  events: string[];
  active: boolean;
  failure_count: number;
  last_triggered_at?: string | null;
  created_at: string;
};

export type WebhookDelivery = { id: string; event: string; status_code: number | null; success: boolean; attempted_at: string };

export function listWebhooks(token: string) {
  return apiFetch<Webhook[]>("/api/v1/webhooks", { token });
}

export function createWebhook(token: string, data: { url: string; events: string[] }) {
  return apiFetch<Webhook>("/api/v1/webhooks", { method: "POST", body: data, token });
}

export function deleteWebhook(token: string, id: string) {
  return apiFetch<void>(`/api/v1/webhooks/${id}`, { method: "DELETE", token });
}

export function listWebhookDeliveries(token: string, id: string) {
  return apiFetch<WebhookDelivery[]>(`/api/v1/webhooks/${id}/deliveries`, { token });
}

// Carrier labels
export type Label = {
  id: string;
  share_id: string;
  business_id?: string;
  reference_code: string;
  zone_code: string;
  format: string;
  window_start?: string | null;
  window_end?: string | null;
  delivered_at?: string | null;
  created_at: string;
};

export function listBusinessLabels(token: string, businessId: string) {
  return apiFetch<Label[]>(`/api/v1/businesses/${businessId}/labels`, { token });
}

export function labelImageURL(reference: string) {
  return `${API_URL}/api/v1/labels/${encodeURIComponent(reference)}/image`;
}

// Address requests. A collector publishes one link; each person who answers
// issues a pass that only the collector can read.
export type AddressRequest = {
  id: string;
  token: string;
  title: string;
  note?: string;
  scope: ShareScope;
  closes_at?: string | null;
  closed_at?: string | null;
  open: boolean;
  created_at: string;
  answers: number;
  unread: number;
  changed: number;
  withdrawn: number;
};

export type AnswerState = "new" | "read" | "changed" | "withdrawn";

export type RequestAnswer = { share_id: string; name: string; state: AnswerState; answered_at: string; last_read_at?: string | null };

export type AnswerAddress = { share_id: string; name: string; scope: string; address: ResolvedAddress & { recipient?: string } };

/** What anyone holding a request link sees before answering. The email is masked. */
export type RequestLink = {
  id: string;
  title: string;
  note?: string;
  scope: ShareScope;
  requester_name: string;
  requester_email: string;
  closes_at?: string | null;
  open: boolean;
};

export function listRequests(token: string) {
  return apiFetch<AddressRequest[]>("/api/v1/requests", { token });
}

export function createRequest(token: string, data: { title: string; note?: string; scope: ShareScope; closes_at?: string }) {
  return apiFetch<{ request: AddressRequest; url: string }>("/api/v1/requests", { method: "POST", body: data, token });
}

export function getRequest(token: string, id: string) {
  return apiFetch<{ request: AddressRequest; answers: RequestAnswer[] }>(`/api/v1/requests/${id}`, { token });
}

export function closeRequest(token: string, id: string) {
  return apiFetch<{ status: string }>(`/api/v1/requests/${id}/close`, { method: "PATCH", token });
}

export function deleteRequest(token: string, id: string) {
  return apiFetch<void>(`/api/v1/requests/${id}`, { method: "DELETE", token });
}

/** Reads one answer's address. Each call is recorded in the answerer's log and counts as one read. */
export function readAnswer(token: string, requestId: string, shareId: string) {
  return apiFetch<AnswerAddress>(`/api/v1/requests/${requestId}/answers/${shareId}`, { token });
}

/** Every readable answer as a CSV file. One recorded read per answer. */
export async function exportRequest(token: string, requestId: string): Promise<Blob> {
  const res = await fetch(`${API_URL}/api/v1/requests/${requestId}/export`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(err.error || "The export failed.", res.status);
  }
  return res.blob();
}

export function getRequestLink(linkToken: string) {
  return apiFetch<RequestLink>(`/api/v1/request-links/${encodeURIComponent(linkToken)}`);
}

export function answerRequest(token: string, linkToken: string, addressId: string) {
  return apiFetch<Share>(`/api/v1/request-links/${encodeURIComponent(linkToken)}/answer`, { method: "POST", body: { address_id: addressId }, token });
}

export function requestURL(linkToken: string) {
  const origin = typeof window === "undefined" ? "https://addrpass.com" : window.location.origin;
  return `${origin}/request/?t=${encodeURIComponent(linkToken)}`;
}

export function requestQRCodeURL(linkToken: string) {
  return `${API_URL}/api/v1/request-links/${encodeURIComponent(linkToken)}/qr`;
}
