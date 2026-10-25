"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type Mode = "login" | "register";

export default function AuthForm() {
  const [mode, setMode] = useState<Mode>("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const response = await fetch(`/api/auth/${mode === "login" ? "login" : "register"}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || "We couldn’t complete that request.");
      const hasLegacyBrowserData = Boolean(localStorage.getItem("habitual-workspaces-v1") || localStorage.getItem("habitual-state-v1"));
      const accountStoreKey = `habitual-workspaces-v2-${result.user.id}`;
      if (hasLegacyBrowserData && !localStorage.getItem("habitual-legacy-source-claimed-v1") && !localStorage.getItem(accountStoreKey) && window.confirm("Import this browser’s previous Habitual data into this account?")) {
        sessionStorage.setItem("habitual-migrate-local", "yes");
        localStorage.setItem("habitual-legacy-source-claimed-v1", result.user.id);
      }
      router.replace("/");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "We couldn’t connect. Please try again.");
    } finally { setBusy(false); }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-title">
        <Link className="auth-brand" href="/" aria-label="Habitual home"><span className="auth-brand-mark">h.</span> habitual</Link>
        <div className="auth-eyebrow">A LITTLE BETTER, EVERY DAY</div>
        <h1 id="auth-title">{mode === "login" ? "Welcome back" : "Start your next chapter"}</h1>
        <p className="auth-subtitle">{mode === "login" ? "Sign in to pick up where your habits left off." : "Create an account to keep your routines in sync."}</p>
        <form className="auth-form" onSubmit={submit}>
          {mode === "register" && <label>Your name<input name="name" autoComplete="name" maxLength={80} required /></label>}
          <label>Email address<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
          <label>
            Password
            <div className="auth-password-wrap">
              <input
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={mode === "register" ? 12 : 1}
                maxLength={128}
                required
              />
              <button
                type="button"
                className="auth-password-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                    <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                    <line x1="2" y1="2" x2="22" y2="22" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
            {mode === "register" && <small>Use at least 12 characters.</small>}
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}<span aria-hidden="true">→</span></button>
        </form>
        <p className="auth-switch">{mode === "login" ? "New to Habitual?" : "Already have an account?"} <button type="button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); setShowPassword(false); }}>{mode === "login" ? "Create an account" : "Sign in"}</button></p>
        <p className="auth-local-note"><span>✳</span> Your habits stay saved on this device while syncing securely.</p>
      </section>
    </main>
  );
}
