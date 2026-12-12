"use client";

import Link from "next/link";
import { useState } from "react";
import AuthCard from "@/components/AuthCard";
import { forgotPassword, resetPassword } from "@/lib/api";

export default function ForgotPage() {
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
      setError("The request could not be sent. Try again shortly.");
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
      setError(msg.includes("password") ? "The password must be 8 to 72 characters." : "That code is not valid or has expired.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard>
      <h1 className="text-2xl font-extrabold tracking-tight">Reset password</h1>
      {step === "email" && (
        <form onSubmit={request} className="mt-6 flex flex-col gap-4">
          {error && <p role="alert" className="notice-err">{error}</p>}
          <label className="field">
            Email
            <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={busy}>{busy ? "Sending…" : "Send reset code"}</button>
        </form>
      )}
      {step === "code" && (
        <form onSubmit={reset} className="mt-4 flex flex-col gap-4">
          <p className="text-fg-2">
            If <strong className="font-bold text-ink">{email}</strong> has an account, a 6-digit code is on its way. It expires in 15 minutes.
          </p>
          {error && <p role="alert" className="notice-err">{error}</p>}
          <label className="field">
            Code
            <input className="input text-center font-mono text-xl font-bold tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </label>
          <label className="field">
            New password
            <input className="input" type="password" autoComplete="new-password" required minLength={8} maxLength={72} aria-describedby="pw-help" value={password} onChange={(e) => setPassword(e.target.value)} />
            <span id="pw-help" className="text-[13px] font-medium text-fg-3">At least 8 characters.</span>
          </label>
          <button type="submit" className="btn" disabled={busy || code.length !== 6}>{busy ? "Saving…" : "Set new password"}</button>
        </form>
      )}
      {step === "done" && (
        <p role="status" className="mt-4 text-fg-2">Your password is changed. Sign in with the new one.</p>
      )}
      <p className="mt-6 text-sm text-fg-2">
        <Link href="/login" className="font-bold text-deep underline">Back to sign in</Link>
      </p>
    </AuthCard>
  );
}
