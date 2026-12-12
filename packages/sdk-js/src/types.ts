export type ShareScope = "full" | "delivery" | "zone" | "verify";
export type ShareAccess = "public" | "authenticated";

export interface User {
  id: string;
  email: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface Address {
  id: string;
  user_id: string;
  label: string;
  /** Name of the person receiving deliveries. */
  recipient?: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  post_code: string;
  country: string;
  phone: string;
  created_at: string;
  updated_at: string;
}

export interface Share {
  id: string;
  address_id: string;
  user_id: string;
  token: string;
  access_type: ShareAccess;
  scope: ShareScope;
  /** Whether the share is PIN protected. The PIN itself is never returned by the API. */
  has_pin: boolean;
  expires_at: string | null;
  max_accesses: number | null;
  access_count: number;
  active: boolean;
  created_at: string;
}

export type AccessLogEvent = "resolve" | "scan" | "delivered";
export type AccessLogOutcome = "allowed" | "refused";

/** One entry of a share's audit trail: who touched it, when, for which party, and the outcome. */
export interface AccessLog {
  id: string;
  share_id: string;
  event: AccessLogEvent;
  outcome: AccessLogOutcome;
  /** Set on refused scans, e.g. "window_not_open", "wrong_business", "already_delivered". */
  reason?: string;
  ip: string;
  user_agent: string;
  country?: string;
  business_id?: string;
  business_name?: string;
  /** Courier identifier supplied by the carrier (scan and delivered events). */
  courier_id?: string;
  label_reference?: string;
  access_at: string;
}

export interface ResolveResponse {
  address: Address;
  scope: ShareScope;
}

export interface CreateShareInput {
  address_id: string;
  access_type?: ShareAccess;
  scope?: ShareScope;
  pin?: string;
  expires_at?: string;
  max_accesses?: number;
}

export interface CreateShareResponse {
  share: Share;
  url: string;
}

export interface Business {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
}

export interface APIKey {
  id: string;
  business_id: string;
  client_id: string;
  name: string;
  scopes: string[];
  rate_limit_per_hour: number;
  active: boolean;
  created_at: string;
}

export interface OAuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope: string;
}

export interface TokenExchangeResponse extends OAuthTokenResponse {
  share_token: string;
}

export interface Label {
  id: string;
  share_id: string;
  /** The business that created the label and may scan it. */
  business_id?: string;
  reference_code: string;
  zone_code: string;
  format: string;
  /** Delivery window: scans are only allowed between window_start and window_end. */
  window_start?: string;
  window_end?: string;
  delivered_at?: string;
  created_at: string;
}

export interface DeliveryWindow {
  window_start: string | Date;
  window_end: string | Date;
}

export interface CreateLabelInput extends Partial<DeliveryWindow> {
  /** Share id (owner) — or use share_token. */
  share_id?: string;
  /** Share token, for businesses that only hold the token. */
  share_token?: string;
}

/** Result of a courier scan inside the delivery window. */
export interface ScanLabelResponse {
  address: Address;
  scope: ShareScope;
  reference_code: string;
  window_start: string;
  window_end: string;
}

export interface LabelResponse {
  label: Label;
  qr_code_url: string;
}

export interface Delegation {
  id: string;
  share_id: string;
  from_business_id: string;
  to_business_id: string;
  scope: ShareScope;
  /** What a courier scan inside the delivery window may reveal; absent when scanning is not granted. */
  scan_scope?: ShareScope;
  expires_at: string | null;
  max_accesses: number | null;
  access_count: number;
  active: boolean;
  note: string;
  created_at: string;
}

export interface CreateDelegationInput {
  /** Share id (owner) — or use share_token. */
  share_id?: string;
  /** Share token, for businesses that only hold the token. */
  share_token?: string;
  to_business_id: string;
  /** What the business gets from resolve(). */
  scope?: ShareScope;
  /**
   * Lets the business read the address through scanLabel() inside the delivery
   * window. Requires a share with access_type "authenticated".
   */
  scan_scope?: ShareScope;
  expires_at?: string;
  max_accesses?: number;
  note?: string;
}

export interface ResolveOptions {
  /** PIN of the share. Sent in the X-AddrPass-Pin header, never in the URL. */
  pin?: string;
}

export interface AddrPassConfig {
  baseURL?: string;
  apiKey?: string;
  clientId?: string;
  clientSecret?: string;
}

export interface AddrPassError {
  error: string;
  status: number;
}
