import React, { useCallback, useState, useEffect, useRef } from "react";
import type { ShareScope, TokenExchangeResponse } from "./types";

const DEFAULT_APP_URL = "https://addrpass.com";
const DEFAULT_API_URL = "https://api.addrpass.com";

/** Unguessable OAuth state from the browser's CSPRNG. */
function randomState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── Types ──────────────────────────────────────────────────

export interface AddrPassProviderProps {
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  scope?: ShareScope;
  appURL?: string;
  apiURL?: string;
  children: React.ReactNode;
}

export interface AddrPassContextValue {
  authorize: () => void;
  exchangeCode: (code: string) => Promise<TokenExchangeResponse>;
  loading: boolean;
  error: string | null;
  result: TokenExchangeResponse | null;
  reset: () => void;
}

export interface AddrPassButtonProps {
  onToken?: (result: TokenExchangeResponse) => void;
  onError?: (error: string) => void;
  scope?: ShareScope;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

// ─── Context ────────────────────────────────────────────────

const AddrPassContext = React.createContext<AddrPassContextValue | null>(null);

export function AddrPassProvider({
  clientId,
  clientSecret,
  redirectUri,
  scope = "delivery",
  appURL = DEFAULT_APP_URL,
  apiURL = DEFAULT_API_URL,
  children,
}: AddrPassProviderProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TokenExchangeResponse | null>(null);

  const pendingState = useRef<string | null>(null);

  const authorize = useCallback(() => {
    const state = randomState();
    pendingState.current = state;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope,
      state,
    });
    const url = `${appURL}/authorize?${params.toString()}`;

    const w = 600, h = 700;
    const left = (screen.width - w) / 2;
    const top = (screen.height - h) / 2;
    window.open(url, "addrpass_consent", `width=${w},height=${h},left=${left},top=${top}`);
  }, [clientId, redirectUri, scope, appURL]);

  const exchangeCode = useCallback(async (code: string): Promise<TokenExchangeResponse> => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${apiURL}/api/v1/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Exchange failed" }));
        throw new Error(err.error);
      }
      const data: TokenExchangeResponse = await res.json();
      setResult(data);
      return data;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      setError(msg);
      throw e;
    } finally {
      setLoading(false);
    }
  }, [apiURL, clientId, clientSecret, redirectUri]);

  const reset = useCallback(() => {
    setResult(null);
    setError(null);
    setLoading(false);
  }, []);

  // Listen for postMessage from consent popup
  useEffect(() => {
    function handler(event: MessageEvent) {
      // Only the AddrPass consent page may deliver a code, and only for the
      // request this page started.
      // (Your own redirect page, same origin as this one, is accepted too.)
      if (event.origin !== new URL(appURL).origin && event.origin !== window.location.origin) return;
      if (event.data?.state && pendingState.current && event.data.state !== pendingState.current) return;
      if (event.data?.code) {
        exchangeCode(event.data.code).catch(() => {});
      }
      if (event.data?.error) {
        setError(event.data.error);
      }
    }
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [exchangeCode, appURL]);

  return (
    <AddrPassContext.Provider value={{ authorize, exchangeCode, loading, error, result, reset }}>
      {children}
    </AddrPassContext.Provider>
  );
}

// ─── Hook ───────────────────────────────────────────────────

export function useAddrPass(): AddrPassContextValue {
  const ctx = React.useContext(AddrPassContext);
  if (!ctx) {
    throw new Error("useAddrPass must be used within an <AddrPassProvider>");
  }
  return ctx;
}

// ─── Button Component ───────────────────────────────────────

const defaultButtonStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  padding: "10px 20px",
  borderRadius: 8,
  border: "1px solid #E2E8F0",
  background: "#fff",
  color: "#0F172A",
  fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
  transition: "all 0.2s",
};

function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 32 32" fill="none">
      <rect width="32" height="32" rx="8" fill="#1B1440" /><path d="M8 6h16a2 2 0 0 1 2 2v5.5a2.5 2.5 0 0 0 0 5V24a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-5.5a2.5 2.5 0 0 0 0-5V8a2 2 0 0 1 2-2Z" fill="#fff" /><rect x="10" y="8.5" width="5" height="5" rx="1.3" fill="#1B1440" /><rect x="11.7" y="10.2" width="1.6" height="1.6" rx=".4" fill="#fff" /><rect x="17" y="8.5" width="5" height="5" rx="1.3" fill="#1B1440" /><rect x="18.7" y="10.2" width="1.6" height="1.6" rx=".4" fill="#fff" /><rect x="10" y="18.5" width="5" height="5" rx="1.3" fill="#1B1440" /><rect x="11.7" y="20.2" width="1.6" height="1.6" rx=".4" fill="#fff" /><rect x="18.2" y="19.7" width="2.6" height="2.6" rx=".7" fill="#1B1440" />
    </svg>
  );
}

export function AddrPassButton({
  onToken,
  onError,
  className,
  style,
  children,
}: AddrPassButtonProps) {
  const { authorize, result, error } = useAddrPass();

  useEffect(() => {
    if (result && onToken) onToken(result);
  }, [result, onToken]);

  useEffect(() => {
    if (error && onError) onError(error);
  }, [error, onError]);

  return (
    <button
      type="button"
      onClick={authorize}
      className={className}
      style={className ? style : { ...defaultButtonStyle, ...style }}
    >
      <ShieldIcon />
      {children || "Share via AddrPass"}
    </button>
  );
}

// Re-export types
export type { ShareScope, TokenExchangeResponse } from "./types";
