"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AuthCard from "@/components/AuthCard";
import { login } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { afterAuthPath } from "@/lib/return";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { setAuth } = useAuth();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const resp = await login(email, password);
      setAuth(resp.token, resp.user);
      router.push(afterAuthPath(resp.user.email_verified));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard>
      <h1 className="text-2xl font-extrabold tracking-tight">Sign in</h1>
      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
        {error && <p role="alert" className="notice-err">{error}</p>}
        <label className="field">
          Email
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          Password
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="submit" className="btn" disabled={loading}>
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="mt-6 text-sm text-fg-2">
        No account?{" "}
        <Link href="/register" className="font-bold text-deep underline">
          Create one
        </Link>
        <span aria-hidden="true"> · </span>
        <Link href="/forgot" className="font-bold text-deep underline">
          Forgot password
        </Link>
      </p>
    </AuthCard>
  );
}
