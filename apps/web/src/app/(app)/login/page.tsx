"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AuthCard, { Spinner } from "@/components/AuthCard";
import { login } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { afterAuthPath, useReturnLink } from "@/lib/return";

export default function LoginPage() {
  const { t, failure } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { user, loading: authLoading, setAuth } = useAuth();
  const router = useRouter();
  const registerHref = useReturnLink("/register");

  // Already signed in: go straight on instead of asking again.
  useEffect(() => {
    if (!authLoading && user) router.replace(afterAuthPath(user.email_verified));
  }, [authLoading, user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const resp = await login(email, password);
      setAuth(resp.token, resp.user);
    } catch (err: unknown) {
      setError(failure(err, "Sign-in failed."));
    } finally {
      setLoading(false);
    }
  };

  if (authLoading || user) return <div className="min-h-screen bg-bg"><Spinner label={t("Loading…")} /></div>;

  return (
    <AuthCard>
      <h1 className="text-2xl font-extrabold tracking-tight">{t("Sign in")}</h1>
      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
        {error && <p role="alert" className="notice-err">{error}</p>}
        <label className="field">
          {t("Email")}
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          {t("Password")}
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="submit" className="btn" disabled={loading}>
          {loading ? t("Signing in…") : t("Sign in")}
        </button>
      </form>
      <p className="mt-6 text-sm text-fg-2">
        {t("No account?")}{" "}
        <Link href={registerHref} className="font-bold text-deep underline">
          {t("Create one")}
        </Link>
        <span aria-hidden="true"> · </span>
        <Link href="/forgot" className="font-bold text-deep underline">
          {t("Forgot password")}
        </Link>
      </p>
    </AuthCard>
  );
}
