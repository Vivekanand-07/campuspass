"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "../../lib/supabase";

type PaymentResult = {
  status: "checking" | "success" | "pending" | "failed";
  message: string;
  registrationId?: string;
};

function PaymentReturnContent() {
  const searchParams = useSearchParams();
  const orderId = searchParams.get("order_id");

  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<PaymentResult>({
    status: "checking",
    message: "Checking your payment status with Cashfree…",
  });

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("campuspass-theme");
    const initialTheme = savedTheme === "light" ? "light" : "dark";
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function checkPayment() {
      if (!orderId) {
        setResult({
          status: "failed",
          message:
            "The payment order ID is missing. We could not verify this payment.",
        });
        return;
      }

      setResult({
        status: "checking",
        message: "Checking your payment status with Cashfree…",
      });

      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError || !session?.access_token) {
          if (!cancelled) {
            setResult({
              status: "failed",
              message:
                "Please sign in again to verify your payment. If money was deducted, check your payment status before paying again.",
            });
          }
          return;
        }

        const response = await fetch(
          `/api/verify?order_id=${encodeURIComponent(orderId)}`,
          {
            method: "GET",
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${session.access_token}`,
            },
          }
        );

        const data = await response.json();

        if (cancelled) return;

        if (
          response.ok &&
          data.status === "paid" &&
          data.bookingStatus === "confirmed"
        ) {
          setResult({
            status: "success",
            message:
              "Payment verified server-side. Your booking and QR ticket are confirmed!",
            registrationId:
              typeof data.registrationId === "string"
                ? data.registrationId
                : undefined,
          });
        } else if (response.status === 202 || data.status === "pending") {
          setResult({
            status: "pending",
            message:
              "Your payment is still being processed. Wait a moment and tap Check again.",
          });
        } else if (response.ok && data.status === "paid") {
          setResult({
            status: "pending",
            message:
              "Payment was received, but your booking is still being confirmed. Please do not pay again.",
          });
        } else {
          setResult({
            status: "failed",
            message:
              data.error ||
              "We could not verify the payment. Your booking is not confirmed yet.",
          });
        }
      } catch {
        if (!cancelled) {
          setResult({
            status: "pending",
            message:
              "We couldn't reach the verification server right now. Please try again.",
          });
        }
      }
    }

    void checkPayment();

    return () => {
      cancelled = true;
    };
  }, [orderId, attempt]);

  const isSuccess = result.status === "success";
  const isPending =
    result.status === "pending" || result.status === "checking";

  const alertClass = isSuccess
    ? "is-success"
    : result.status === "failed"
      ? "is-error"
      : "is-neutral";

  return (
    <main className="auth-shell" data-theme={theme}>
      <div className="auth-glow auth-glow-one" aria-hidden="true" />
      <div className="auth-glow auth-glow-two" aria-hidden="true" />

      <section className="auth-card" style={{ textAlign: "center" }}>
        <div
          className="auth-header"
          style={{ justifyContent: "center", marginBottom: 18 }}
        >
          <Link href="/" className="brand">
            <span className="brand-icon">c.</span>
            campus<span>pass</span>
          </Link>
        </div>

        <div style={{ fontSize: 44, marginBottom: 10 }} aria-hidden="true">
          {result.status === "checking"
            ? "⏳"
            : isSuccess
              ? "✅"
              : isPending
                ? "⌛"
                : "⚠️"}
        </div>

        <p
          className="section-kicker"
          style={{ marginBottom: 8, letterSpacing: "0.18em" }}
        >
          PAYMENT VERIFICATION
        </p>

        <h1 className="auth-title" style={{ marginTop: 4 }}>
          {result.status === "checking"
            ? "Checking payment..."
            : isSuccess
              ? "Payment confirmed!"
              : isPending
                ? "Payment processing"
                : "Payment not confirmed"}
        </h1>

        <div
          role={result.status === "failed" ? "alert" : "status"}
          className={`auth-alert ${alertClass}`}
          style={{ marginTop: 18, textAlign: "left" }}
        >
          {result.message}
        </div>

        {orderId && (
          <p
            style={{
              marginTop: 16,
              fontSize: 12,
              opacity: 0.72,
              fontFamily: "var(--font-geist-mono), monospace",
              overflowWrap: "anywhere",
            }}
          >
            Order ID: {orderId}
          </p>
        )}

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10,
            marginTop: 22,
          }}
        >
          {result.status === "pending" && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => setAttempt((prev) => prev + 1)}
              style={{ width: "100%", justifyContent: "center" }}
            >
              Check again
            </button>
          )}

          {isSuccess && result.registrationId && (
            <Link
              href={`/ticket/${encodeURIComponent(result.registrationId)}`}
              className="primary-button auth-submit"
            >
              Open my QR ticket ↗
            </Link>
          )}

          <Link
            href={isSuccess ? "/my-registrations" : "/"}
            className={
              isSuccess && result.registrationId
                ? "secondary-button"
                : "primary-button auth-submit"
            }
            style={{ width: "100%", justifyContent: "center" }}
          >
            {isSuccess ? "View all registrations" : "Back to CampusPass"}
          </Link>
        </div>
      </section>
    </main>
  );
}

export default function PaymentReturnPage() {
  return (
    <Suspense
      fallback={
        <main className="auth-shell">
          <section className="auth-card" style={{ textAlign: "center" }}>
            <p className="auth-subtitle" style={{ margin: 0 }}>
              Checking payment…
            </p>
          </section>
        </main>
      }
    >
      <PaymentReturnContent />
    </Suspense>
  );
}