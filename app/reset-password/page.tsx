"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

export default function ResetPasswordPage() {
  const router = useRouter();

  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [checkingLink, setCheckingLink] = useState(true);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("campuspass-theme");
    const initialTheme = savedTheme === "light" ? "light" : "dark";
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;
  }, []);

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("campuspass-theme", nextTheme);
  }

  useEffect(() => {
    let isMounted = true;
    let fallbackTimer: number | undefined;

    // Supabase fires PASSWORD_RECOVERY when the user opens a reset link from email.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
        setHasRecoverySession(true);
        setCheckingLink(false);
      }
    });

    async function verifyRecoverySession() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!isMounted) return;

      if (session) {
        setHasRecoverySession(true);
        setCheckingLink(false);
        return;
      }

      // Allow a short moment for Supabase to finish reading URL hash/code tokens.
      fallbackTimer = window.setTimeout(() => {
        if (isMounted) {
          setCheckingLink(false);
        }
      }, 1500);
    }

    void verifyRecoverySession();

    return () => {
      isMounted = false;
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match. Please enter the same password twice.");
      return;
    }

    setSubmitting(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        setError(updateError.message);
        return;
      }

      setSuccess("Password updated successfully! Taking you to Sign in...");
      await supabase.auth.signOut();

      window.setTimeout(() => {
        router.replace("/login");
      }, 1600);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update your password. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-glow auth-glow-one" aria-hidden="true" />
      <div className="auth-glow auth-glow-two" aria-hidden="true" />

      <section className="auth-card">
        <div className="auth-header">
          <Link href="/" className="brand">
            <span className="brand-icon">c.</span>
            campus<span>pass</span>
          </Link>

          <button
            type="button"
            className="auth-theme-btn"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
          >
            {theme === "dark" ? "☀ Light" : "☾ Dark"}
          </button>
        </div>

        <h1 className="auth-title">Reset your password</h1>
        <p className="auth-subtitle">
          Choose a strong new password for your CampusPass account.
        </p>

        {checkingLink ? (
          <div role="status" className="auth-alert is-neutral">
            Verifying your reset link...
          </div>
        ) : !hasRecoverySession ? (
          <div className="auth-form">
            <div role="alert" className="auth-alert is-error">
              This password reset link is missing, invalid, or expired. Request
              a fresh reset email and open the link directly.
            </div>
            <Link href="/login?mode=forgot" className="primary-button auth-submit">
              Request a new reset link ↗
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="auth-field">
              <label htmlFor="new-password">New password</label>
              <div className="auth-password-wrap">
                <input
                  id="new-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="At least 6 characters"
                  className="auth-input auth-input-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="auth-password-toggle"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <div className="auth-field">
              <label htmlFor="confirm-password">Confirm new password</label>
              <input
                id="confirm-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={6}
                placeholder="Re-enter your new password"
                className="auth-input"
              />
            </div>

            {error && (
              <div role="alert" className="auth-alert is-error">
                {error}
              </div>
            )}

            {success && (
              <div role="status" className="auth-alert is-success">
                {success}
              </div>
            )}

            <button
              type="submit"
              className="primary-button auth-submit"
              disabled={submitting || Boolean(success)}
            >
              {submitting ? "Updating password..." : "Update password ↗"}
            </button>
          </form>
        )}

        <div className="auth-footer-links">
          <Link href="/login" className="auth-home-link">
            ← Back to Sign in
          </Link>
        </div>
      </section>
    </main>
  );
}
