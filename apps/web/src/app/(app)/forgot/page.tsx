"use client";

import Link from "next/link";
import { useState } from "react";
import AuthCard from "@/components/AuthCard";
import { forgotPassword, resetPassword } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export default function ForgotPage() {
  const { t, rich } = useI18n();
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const request = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await forgotPassword(email);
      setStep("code");
    } catch {
      setError(t("The request could not be sent. Try again shortly."));
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await resetPassword(email, code, password);
      setStep("done");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      setError(msg.includes("password") ? t("The password must be 8 to 72 characters.") : t("That code is not valid or has expired."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard>
      <h1 className="text-2xl font-extrabold tracking-tight">{t("Reset password")}</h1>
      {step === "email" && (
        <form onSubmit={request} className="mt-6 flex flex-col gap-4">
          {error && <p role="alert" className="notice-err">{error}</p>}
          <label className="field">
            {t("Email")}
            <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={busy}>{busy ? t("Sending…") : t("Send reset code")}</button>
        </form>
      )}
      {step === "code" && (
        <form onSubmit={reset} className="mt-4 flex flex-col gap-4">
          <p className="text-fg-2">
            {rich("If {email} has an account, a 6-digit code is on its way. It expires in 15 minutes.", { email: <strong className="font-bold text-ink">{email}</strong> })}
          </p>
          {error && <p role="alert" className="notice-err">{error}</p>}
          <label className="field">
            {t("Code")}
            <input className="input text-center font-mono text-xl font-bold tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </label>
          <label className="field">
            {t("New password")}
            <input className="input" type="password" autoComplete="new-password" required minLength={8} maxLength={72} aria-describedby="pw-help" value={password} onChange={(e) => setPassword(e.target.value)} />
            <span id="pw-help" className="text-[13px] font-medium text-fg-3">{t("At least 8 characters.")}</span>
          </label>
          <button type="submit" className="btn" disabled={busy || code.length !== 6}>{busy ? t("Saving…") : t("Set new password")}</button>
        </form>
      )}
      {step === "done" && (
        <p role="status" className="mt-4 text-fg-2">{t("Your password is changed. Sign in with the new one.")}</p>
      )}
      <p className="mt-6 text-sm text-fg-2">
        <Link href="/login" className="font-bold text-deep underline">{t("Back to sign in")}</Link>
      </p>
    </AuthCard>
  );
}
