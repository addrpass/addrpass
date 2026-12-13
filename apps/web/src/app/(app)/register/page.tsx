"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AuthCard, { Spinner } from "@/components/AuthCard";
import { register } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { afterAuthPath, useReturnLink } from "@/lib/return";

export default function RegisterPage() {
  const { t, failure } = useI18n();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { user, loading: authLoading, setAuth } = useAuth();
  const router = useRouter();
  const loginHref = useReturnLink("/login");

  // Already signed in: go straight on instead of asking again.
  useEffect(() => {
    if (!authLoading && user) router.replace(afterAuthPath(user.email_verified));
  }, [authLoading, user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const resp = await register(email, password, name);
      setAuth(resp.token, resp.user);
    } catch (err: unknown) {
      setError(failure(err, "Registration failed."));
    } finally {
      setLoading(false);
    }
  };

  if (authLoading || user) return <div className="min-h-screen bg-bg"><Spinner label={t("Loading…")} /></div>;

  return (
    <AuthCard>
      <h1 className="text-2xl font-extrabold tracking-tight">{t("Create an account")}</h1>
      <p className="mt-1 text-fg-2">{t("Free. 3 addresses. No card required. We email a code to confirm the address.")}</p>
      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
        {error && <p role="alert" className="notice-err">{error}</p>}
        <label className="field">
          {t("Name")}
          <input className="input" type="text" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          {t("Email")}
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          {t("Password")}
          <input className="input" type="password" autoComplete="new-password" required minLength={8} maxLength={72} aria-describedby="pw-help" value={password} onChange={(e) => setPassword(e.target.value)} />
          <span id="pw-help" className="text-[13px] font-medium text-fg-3">{t("At least 8 characters.")}</span>
        </label>
        <button type="submit" className="btn" disabled={loading}>
          {loading ? t("Creating…") : t("Create account")}
        </button>
      </form>
      <p className="mt-6 text-sm text-fg-2">
        {t("Already registered?")}{" "}
        <Link href={loginHref} className="font-bold text-deep underline">
          {t("Sign in")}
        </Link>
      </p>
    </AuthCard>
  );
}
