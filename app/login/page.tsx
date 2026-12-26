"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

type UserRole = "student" | "organizer";
type AuthMode = "signin" | "signup" | "forgot";

function getSiteUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  return window.location.origin.replace(/\/$/, "");
}

export default function LoginPage() {
  const router = useRouter();

  const [selectedPortal, setSelectedPortal] = useState<UserRole | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [mode, setMode] = useState<AuthMode>("signin");
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  // Keep Light / Dark theme synced with the homepage Settings toggle.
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

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setMessage("");
    setIsError(false);
    setShowPassword(false);
  }

  useEffect(() => {
    let active = true;

    async function initializeLogin() {
      const params = new URLSearchParams(window.location.search);
      const roleParam = params.get("role");
      const modeParam = params.get("mode");

      const requestedPortal: UserRole | null =
        roleParam === "student" || roleParam === "organizer"
          ? roleParam
          : null;

      setSelectedPortal(requestedPortal);

      if (modeParam === "signup") {
        setMode("signup");
      } else if (modeParam === "forgot") {
        setMode("forgot");
      }

      try {
        const { data, error } = await supabase.auth.getSession();

        if (!active) return;

        if (error) {
          console.error("Session check failed:", error);
          setCheckingSession(false);
          return;
        }

        const user = data.session?.user;

        // No existing session: show the auth form.
        if (!user) {
          setCheckingSession(false);
          return;
        }

        // Existing session: verify that the CampusPass profile exists.
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle();

        if (!active) return;

        if (profileError || !profile) {
          setIsError(true);
          setMessage(
            profileError
              ? "We couldn't check your account profile. Please try again."
              : "Your CampusPass profile was not found. Please contact the administrator."
          );
          setCheckingSession(false);
          return;
        }

        const savedRole = profile.role;

        if (savedRole !== "student" && savedRole !== "organizer") {
          setIsError(true);
          setMessage(
            "Your account doesn't have a valid role. Please contact the administrator."
          );
          setCheckingSession(false);
          return;
        }

        const destination =
          requestedPortal === "organizer"
            ? "/organizer"
            : requestedPortal === "student"
              ? "/"
              : savedRole === "organizer"
                ? "/organizer"
                : "/";

        router.replace(destination);
        router.refresh();
      } catch (error: unknown) {
        console.error("Could not restore login session:", error);

        if (active) {
          setCheckingSession(false);
        }
      }
    }

    void initializeLogin();

    return () => {
      active = false;
    };
  }, [router]);

  async function redirectByRole(userId: string) {
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      throw new Error(
        "We couldn't check your account profile. Please try again."
      );
    }

    if (!profile) {
      throw new Error(
        "Your CampusPass profile was not found. Please contact the administrator."
      );
    }

    const role = profile.role as UserRole;

    if (role !== "student" && role !== "organizer") {
      throw new Error(
        "Your account doesn't have a valid role. Please contact the administrator."
      );
    }

    if (selectedPortal === "organizer") {
      router.replace("/organizer");
    } else if (selectedPortal === "student") {
      router.replace("/");
    } else if (role === "organizer") {
      router.replace("/organizer");
    } else {
      router.replace("/");
    }

    router.refresh();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    setIsError(false);

    const trimmedEmail = email.trim();

    try {
      if (mode === "forgot") {
        const redirectTo = `${getSiteUrl()}/reset-password`;
        const { error } = await supabase.auth.resetPasswordForEmail(
          trimmedEmail,
          { redirectTo }
        );

        if (error) throw error;

        setMessage(
          `If an account exists for ${trimmedEmail}, we've sent a password reset link. Check your inbox (and spam folder) and open the link on this device to set a new password.`
        );
        return;
      }

      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: `${getSiteUrl()}/login`,
          },
        });

        if (error) throw error;

        if (data.session && data.user) {
          await redirectByRole(data.user.id);
          return;
        }

        setMessage(
          "Account created! Check your email for a confirmation link, then sign in. Your CampusPass profile and role must be set up before you can access a portal."
        );
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) throw error;

        if (!data.user) {
          throw new Error("Login succeeded, but no user was returned.");
        }

        await redirectByRole(data.user.id);
        return;
      }
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : "Something went wrong.";

      setIsError(true);

      const lower = errorMessage.toLowerCase();

      if (lower.includes("invalid login credentials")) {
        setMessage(
          "Email or password is incorrect. You can reset it using Forgot password?, or choose Sign up if you're new."
        );
      } else if (lower.includes("already registered")) {
        setMessage(
          "This email already has an account. Choose Sign in instead."
        );
      } else if (lower.includes("rate limit") || lower.includes("too many")) {
        setMessage(
          "Too many email requests. Please wait a minute and try again."
        );
      } else {
        setMessage(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  }

  const portalName =
    selectedPortal === "student"
      ? "Student Portal"
      : selectedPortal === "organizer"
        ? "Organizer Portal"
        : "CampusPass";

  const heading =
    mode === "signup"
      ? "Create your account"
      : mode === "forgot"
        ? "Forgot your password?"
        : "Welcome back";

  const subtitle =
    mode === "forgot"
      ? "Enter the email linked to your account and we'll send you a secure reset link."
      : selectedPortal
        ? `${mode === "signup" ? "Create an account" : "Sign in"} to continue to the ${portalName}.`
        : mode === "signup"
          ? "Join CampusPass and discover campus events."
          : "Sign in to continue to CampusPass.";

  if (checkingSession) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="auth-header">
            <Link href="/" className="brand">
              <span className="brand-icon">c.</span>
              campus<span>pass</span>
            </Link>
          </div>
          <p className="auth-subtitle" style={{ marginTop: 28 }}>
            Checking your session...
          </p>
        </section>
      </main>
    );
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

        {selectedPortal && (
          <div className="auth-portal-pill">
            <span aria-hidden="true">
              {selectedPortal === "student" ? "🎓" : "🗓️"}
            </span>
            {portalName}
          </div>
        )}

        <h1 className="auth-title">{heading}</h1>
        <p className="auth-subtitle">{subtitle}</p>

        {mode !== "forgot" && (
          <div className="auth-mode-tabs" role="tablist" aria-label="Account mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signin"}
              className={mode === "signin" ? "active" : ""}
              onClick={() => switchMode("signin")}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              className={mode === "signup" ? "active" : ""}
              onClick={() => switchMode("signup")}
            >
              Sign up
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="auth-field">
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@college.edu"
              className="auth-input"
            />
          </div>

          {mode !== "forgot" && (
            <div className="auth-field">
              <div className="auth-label-row">
                <label htmlFor="password">Password</label>
                {mode === "signin" && (
                  <button
                    type="button"
                    className="auth-inline-link"
                    onClick={() => switchMode("forgot")}
                  >
                    Forgot password?
                  </button>
                )}
              </div>

              <div className="auth-password-wrap">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    mode === "signup" ? "new-password" : "current-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder={
                    mode === "signup"
                      ? "At least 6 characters"
                      : "Enter your password"
                  }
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
          )}

          {message && (
            <div
              role={isError ? "alert" : "status"}
              aria-live="polite"
              className={`auth-alert ${isError ? "is-error" : "is-success"}`}
            >
              {message}
            </div>
          )}

          <button
            type="submit"
            className="primary-button auth-submit"
            disabled={loading}
          >
            {loading
              ? "Please wait..."
              : mode === "forgot"
                ? "Send reset link ↗"
                : mode === "signup"
                  ? "Create account ↗"
                  : "Sign in ↗"}
          </button>
        </form>

        <div className="auth-footer-links">
          {mode === "forgot" ? (
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => switchMode("signin")}
            >
              ← Back to Sign in
            </button>
          ) : (
            <p className="auth-switch-text">
              {mode === "signup"
                ? "Already have an account?"
                : "New to CampusPass?"}{" "}
              <button
                type="button"
                className="auth-inline-link"
                onClick={() =>
                  switchMode(mode === "signup" ? "signin" : "signup")
                }
              >
                {mode === "signup" ? "Sign in" : "Sign up"}
              </button>
            </p>
          )}

          <Link href="/" className="auth-home-link">
            ← Back to CampusPass
          </Link>
        </div>
      </section>
    </main>
  );
}
