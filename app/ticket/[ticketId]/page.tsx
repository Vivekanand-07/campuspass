"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { supabase } from "../../lib/supabase";

type TicketEvent = {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  venue: string | null;
  starts_at: string;
  organizer_id: string | null;
};

type Booking = {
  id: string;
  event_id: string;
  ticket_quantity: number;
  checked_in: boolean;
  checked_in_at: string | null;
};

type CheckInResult = {
  status: "checked_in" | "already_checked_in";
  event_title: string;
  ticket_quantity: number;
  checked_in_at: string | null;
};

type TicketPageProps = {
  params: Promise<{ ticketId: string }>;
};

const REQUEST_TIMEOUT_MS = 10000;

function withTimeout<T>(
  request: PromiseLike<T>,
  label: string
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  return Promise.race([
    Promise.resolve(request),
    new Promise<T>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(`${label} timed out after 10 seconds`));
      }, REQUEST_TIMEOUT_MS);
    }),
  ]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });
}

export default function TicketPage({ params }: TicketPageProps) {
  const { ticketId } = use(params);

  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [qrOrigin, setQrOrigin] = useState("");
  const [event, setEvent] = useState<TicketEvent | null>(null);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [ticketQuantity, setTicketQuantity] = useState(1);
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);
  const [isAssignedOrganizer, setIsAssignedOrganizer] = useState(false);
  const [message, setMessage] = useState("");
  const [checkInMessage, setCheckInMessage] = useState("");
  const [checkInError, setCheckInError] = useState(false);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("campuspass-theme");
    const initialTheme = savedTheme === "light" ? "light" : "dark";
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;

    const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    setQrOrigin((configuredOrigin || window.location.origin).replace(/\/$/, ""));
  }, []);

  useEffect(() => {
    let active = true;
    let completed = false;

    const finishWithError = (text: string) => {
      if (!active || completed) return;
      completed = true;
      setMessage(text);
      setLoading(false);
    };

    const failSafe = window.setTimeout(() => {
      finishWithError(
        "Ticket loading exceeded 15 seconds. Check your connection and reload. If the problem continues, the event database request may be blocked or unavailable."
      );
    }, 15000);

    async function loadTicket() {
      setLoading(true);
      setMessage("");
      setEvent(null);
      setBooking(null);
      setTicketQuantity(1);
      setIsAssignedOrganizer(false);
      setCheckInMessage("");
      setCheckInError(false);

      if (!ticketId || ticketId === "Unavailable") {
        finishWithError("This ticket link is incomplete or invalid.");
        return;
      }

      try {
        const urlParams = new URLSearchParams(window.location.search);
        const eventIdFromUrl = urlParams.get("eventId");
        const quantityFromUrl = Number(urlParams.get("ticketQuantity"));

        if (Number.isFinite(quantityFromUrl) && quantityFromUrl > 0) {
          setTicketQuantity(Math.floor(quantityFromUrl));
        }

        let loadedBooking: Booking | null = null;
        let eventId = eventIdFromUrl;

        // If eventId is missing from the QR, try finding the booking first.
        if (!eventId) {
          const { data, error } = await withTimeout(
            supabase
              .from("registrations")
              .select(
                "id, event_id, ticket_quantity, checked_in, checked_in_at"
              )
              .eq("id", ticketId)
              .maybeSingle(),
            "Booking lookup"
          );

          if (!active || completed) return;

          if (error) {
            finishWithError(`Booking lookup failed: ${error.message}`);
            return;
          }

          if (!data) {
            finishWithError(
              "We couldn't find this booking. Open My Registrations and scan its current QR code."
            );
            return;
          }

          loadedBooking = data as Booking;
          eventId = loadedBooking.event_id;
        }

        if (!eventId) {
          finishWithError("This QR code does not contain a valid event ID.");
          return;
        }

        const { data: eventData, error: eventError } = await withTimeout(
          supabase
            .from("events")
            .select(
              "id, title, description, category, venue, starts_at, organizer_id"
            )
            .eq("id", eventId)
            .maybeSingle(),
          "Event details lookup"
        );

        if (!active || completed) return;

        if (eventError) {
          finishWithError(
            `We couldn't load the event: ${eventError.message}. Check the events table permissions and your Supabase connection.`
          );
          return;
        }

        if (!eventData) {
          finishWithError(
            "No event was found for this QR code. The event ID may be incorrect, or the event may not be publicly readable."
          );
          return;
        }

        const loadedEvent = eventData as TicketEvent;

        setEvent(loadedEvent);
        completed = true;
        setLoading(false);

        // Booking details are loaded separately so students & guests still see event info.
        if (!loadedBooking) {
          try {
            const { data, error } = await withTimeout(
              supabase
                .from("registrations")
                .select(
                  "id, event_id, ticket_quantity, checked_in, checked_in_at"
                )
                .eq("id", ticketId)
                .maybeSingle(),
              "Booking details lookup"
            );

            if (!active) return;

            if (!error && data) {
              loadedBooking = data as Booking;
            }
          } catch (err) {
            console.warn(
              "[CampusPass ticket] Booking lookup did not finish:",
              err
            );
          }
        }

        if (active && loadedBooking) {
          setBooking(loadedBooking);
          setTicketQuantity(
            Math.max(1, Number(loadedBooking.ticket_quantity) || 1)
          );
        }

        // Verify whether the signed-in user is the assigned organizer for this event.
        try {
          const {
            data: { user },
            error: authError,
          } = await withTimeout(
            supabase.auth.getUser(),
            "Organizer authentication lookup"
          );

          if (
            !active ||
            authError ||
            !user ||
            loadedEvent.organizer_id !== user.id
          ) {
            return;
          }

          const { data: profile, error: profileError } = await withTimeout(
            supabase
              .from("profiles")
              .select("role")
              .eq("id", user.id)
              .maybeSingle(),
            "Organizer profile lookup"
          );

          if (active && !profileError && profile?.role === "organizer") {
            setIsAssignedOrganizer(true);
          }
        } catch (err) {
          console.warn(
            "[CampusPass ticket] Organizer verification unavailable:",
            err
          );
        }
      } catch (err) {
        finishWithError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred while loading this ticket."
        );
      }
    }

    void loadTicket();

    return () => {
      active = false;
      window.clearTimeout(failSafe);
    };
  }, [ticketId]);

  async function handleCheckIn() {
    if (!booking || !isAssignedOrganizer || checkingIn) return;

    setCheckingIn(true);
    setCheckInMessage("");
    setCheckInError(false);

    try {
      const { data, error } = await withTimeout(
        supabase.rpc("check_in_booking", {
          p_registration_id: booking.id,
        }),
        "Check-in request"
      );

      if (error) throw new Error(error.message);

      const result = data as CheckInResult;

      if (
        result.status !== "checked_in" &&
        result.status !== "already_checked_in"
      ) {
        throw new Error("Unexpected check-in response from the server.");
      }

      setBooking((previous) =>
        previous
          ? {
              ...previous,
              checked_in: true,
              checked_in_at: result.checked_in_at ?? previous.checked_in_at,
            }
          : previous
      );

      setTicketQuantity(Math.max(1, Number(result.ticket_quantity) || 1));

      setCheckInMessage(
        result.status === "already_checked_in"
          ? "This booking has already been checked in."
          : `Check-in successful! ${result.ticket_quantity} ticket(s) checked in for ${result.event_title}.`
      );
    } catch (err) {
      setCheckInError(true);
      setCheckInMessage(
        err instanceof Error
          ? err.message.includes("assigned event organizer")
            ? "Access denied. Only the assigned event organizer can check in this booking."
            : err.message.includes("sign in")
              ? "Please sign in with the assigned organizer account."
              : `Check-in failed: ${err.message}`
          : "Check-in failed. Please try again."
      );
    } finally {
      setCheckingIn(false);
    }
  }

  function formatDate(value: string) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Date to be announced";
    }

    return date.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function formatTicketId(id: string) {
    return `CP-${id.replace(/-/g, "").toUpperCase()}`;
  }

  const qrValue =
    qrOrigin && event
      ? `${qrOrigin}/ticket/${encodeURIComponent(ticketId)}?eventId=${encodeURIComponent(event.id)}&ticketQuantity=${ticketQuantity}`
      : "";

  const isLight = theme === "light";

  return (
    <main
      className={`min-h-screen px-4 py-8 sm:px-5 sm:py-10 ${
        isLight ? "bg-[#f7f6fc] text-[#242238]" : "bg-[#0b0c16] text-white"
      }`}
    >
      <div className="mx-auto max-w-xl">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="brand">
            <span className="brand-icon">c.</span>
            campus<span>pass</span>
          </Link>

          <Link
            href="/my-registrations"
            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition print:hidden ${
              isLight
                ? "border-slate-300 text-slate-700 hover:border-violet-400"
                : "border-white/15 text-slate-200 hover:border-[#a99bff]"
            }`}
          >
            My Registrations
          </Link>
        </div>

        <p
          className={`mt-5 text-xs font-extrabold uppercase tracking-[0.2em] ${
            isLight ? "text-[#7867c7]" : "text-[#a99bff]"
          }`}
        >
          Digital event ticket
        </p>

        {loading ? (
          <div
            role="status"
            className={`mt-6 rounded-2xl border p-6 ${
              isLight
                ? "border-slate-200 bg-white text-slate-600"
                : "border-white/10 bg-white/5 text-slate-300"
            }`}
          >
            Loading ticket details...
          </div>
        ) : message ? (
          <div
            role="alert"
            className={`mt-6 rounded-2xl border p-6 ${
              isLight
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : "border-amber-300/30 bg-amber-300/10 text-amber-100"
            }`}
          >
            <h1 className="text-xl font-bold">Ticket could not be loaded</h1>
            <p className="mt-3 break-words">{message}</p>

            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-[#a99bff] px-5 py-2.5 text-sm font-bold text-[#141222]"
              >
                Retry
              </button>

              <Link
                href="/my-registrations"
                className={`inline-flex rounded-xl border px-5 py-2.5 text-sm font-bold ${
                  isLight
                    ? "border-slate-300 text-slate-800"
                    : "border-white/20 text-white"
                }`}
              >
                My Registrations
              </Link>
            </div>
          </div>
        ) : event ? (
          <article
            className={`campuspass-ticket mt-6 overflow-hidden rounded-3xl border shadow-2xl ${
              isLight
                ? "border-violet-200 bg-white shadow-violet-900/10"
                : "border-[#a99bff]/35 bg-[#141526] shadow-black/50"
            }`}
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-3 border-b border-dashed px-6 py-5 ${
                isLight
                  ? "border-violet-200 bg-violet-50"
                  : "border-white/15 bg-[#a99bff]/10"
              }`}
            >
              <span
                className={`text-xs font-black uppercase tracking-[0.18em] ${
                  isLight ? "text-[#6b59bd]" : "text-[#c4b8ff]"
                }`}
              >
                CampusPass · Digital Ticket
              </span>

              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  booking?.checked_in
                    ? isLight
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-emerald-400/15 text-emerald-300"
                    : isLight
                      ? "bg-violet-100 text-violet-800"
                      : "bg-white/10 text-slate-200"
                }`}
              >
                {booking?.checked_in ? "✓ Checked in" : "✓ Ready for entry"}
              </span>
            </div>

            <div className="p-6">
              <span
                className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                  isLight
                    ? "bg-violet-100 text-violet-800"
                    : "bg-white/10 text-slate-200"
                }`}
              >
                {event.category || "Campus event"}
              </span>

              <h1 className="mt-4 text-3xl font-black tracking-tight">
                {event.title}
              </h1>

              <p
                className={`mt-3 text-sm leading-6 ${
                  isLight ? "text-slate-600" : "text-slate-300"
                }`}
              >
                {event.description || "No event description provided."}
              </p>

              <div
                className={`mt-5 space-y-2.5 text-sm ${
                  isLight ? "text-slate-700" : "text-slate-200"
                }`}
              >
                <p>📅 {formatDate(event.starts_at)}</p>
                <p>📍 {event.venue || "Venue to be announced"}</p>
              </div>

              <div
                className={`mt-6 flex flex-col items-center gap-4 rounded-2xl border p-5 sm:flex-row ${
                  isLight
                    ? "border-violet-200 bg-violet-50/70"
                    : "border-[#a99bff]/30 bg-[#0d0e1a]"
                }`}
              >
                <div className="shrink-0 rounded-2xl bg-white p-3 shadow-md">
                  {qrValue ? (
                    <QRCodeSVG
                      value={qrValue}
                      size={140}
                      level="M"
                      includeMargin={false}
                      bgColor="#FFFFFF"
                      fgColor="#11101D"
                      title={`QR code for ${event.title}`}
                    />
                  ) : (
                    <div className="flex h-[140px] w-[140px] items-center justify-center text-xs text-slate-500">
                      Loading QR...
                    </div>
                  )}
                </div>

                <div className="min-w-0 text-center sm:text-left">
                  <p
                    className={`text-xs font-semibold uppercase tracking-[0.16em] ${
                      isLight ? "text-[#6b59bd]" : "text-[#a99bff]"
                    }`}
                  >
                    Booking quantity
                  </p>
                  <p className="mt-1 text-2xl font-black">
                    {ticketQuantity}{" "}
                    <span className="text-base font-semibold opacity-80">
                      {ticketQuantity === 1 ? "ticket" : "tickets"}
                    </span>
                  </p>
                  <p
                    className={`mt-2 text-xs leading-5 ${
                      isLight ? "text-slate-600" : "text-slate-400"
                    }`}
                  >
                    One QR pass covers this entire booking quantity. Only the
                    assigned event organizer can mark it checked in.
                  </p>
                </div>
              </div>

              <div
                className={`mt-4 rounded-2xl border border-dashed p-4 ${
                  isLight
                    ? "border-violet-300 bg-violet-50"
                    : "border-[#a99bff]/35 bg-[#0b0c16]/80"
                }`}
              >
                <p
                  className={`text-xs font-semibold uppercase tracking-[0.16em] ${
                    isLight ? "text-slate-600" : "text-slate-400"
                  }`}
                >
                  Unique ticket ID
                </p>
                <p
                  className={`mt-1.5 break-all font-mono text-sm font-bold tracking-wide ${
                    isLight ? "text-[#6b59bd]" : "text-[#c4b8ff]"
                  }`}
                >
                  {formatTicketId(ticketId)}
                </p>
              </div>

              {booking?.checked_in && (
                <div
                  className={`mt-5 rounded-xl border p-4 ${
                    isLight
                      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                      : "border-emerald-300/30 bg-emerald-400/10 text-emerald-200"
                  }`}
                >
                  <p className="font-bold">
                    This booking has already been checked in.
                  </p>
                  {booking.checked_in_at && (
                    <p className="mt-1 text-sm opacity-85">
                      Checked in at: {formatDate(booking.checked_in_at)}
                    </p>
                  )}
                </div>
              )}

              {checkInMessage && (
                <div
                  role="status"
                  className={`mt-5 rounded-xl border p-4 text-sm ${
                    checkInError
                      ? isLight
                        ? "border-red-300 bg-red-50 text-red-800"
                        : "border-red-300/30 bg-red-400/10 text-red-200"
                      : isLight
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                        : "border-emerald-300/30 bg-emerald-400/10 text-emerald-200"
                  }`}
                >
                  {checkInMessage}
                </div>
              )}

              {isAssignedOrganizer && booking && (
                <div className="mt-6 print:hidden">
                  <p
                    className={`mb-2.5 text-xs font-bold uppercase tracking-[0.16em] ${
                      isLight ? "text-slate-500" : "text-slate-400"
                    }`}
                  >
                    Organizer check-in controls
                  </p>
                  <button
                    type="button"
                    onClick={handleCheckIn}
                    disabled={checkingIn || booking.checked_in}
                    className="w-full rounded-xl bg-emerald-400 px-4 py-3 font-bold text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {checkingIn
                      ? "Checking in..."
                      : booking.checked_in
                        ? "Already checked in"
                        : "✓ Check in this booking"}
                  </button>
                  <p
                    className={`mt-2 text-xs ${
                      isLight ? "text-slate-500" : "text-slate-400"
                    }`}
                  >
                    This atomically marks the entire booking as checked in to
                    prevent duplicate entry.
                  </p>
                </div>
              )}

              {!isAssignedOrganizer && (
                <p
                  className={`mt-5 text-xs leading-5 ${
                    isLight ? "text-slate-500" : "text-slate-400"
                  }`}
                >
                  Keep this ticket ready at the entrance. Only the assigned
                  event organizer can verify and check in this booking.
                </p>
              )}

              <button
                type="button"
                onClick={() => window.print()}
                className="mt-6 w-full rounded-xl bg-[#a99bff] px-4 py-3 font-bold text-[#141222] transition hover:brightness-105 print:hidden"
              >
                🖨️ Print QR ticket
              </button>
            </div>
          </article>
        ) : (
          <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-6 text-slate-300">
            No ticket details are available.
          </div>
        )}

        <p
          className={`mt-6 text-center text-xs ${
            isLight ? "text-slate-500" : "text-slate-500"
          }`}
        >
          CampusPass · Keep campus events connected.
        </p>
      </div>

      <style jsx global>{`
        @media print {
          body {
            background: white !important;
          }
          body * {
            visibility: hidden !important;
          }
          .campuspass-ticket,
          .campuspass-ticket * {
            visibility: visible !important;
          }
          .campuspass-ticket {
            position: absolute !important;
            inset: 0 auto auto 0 !important;
            width: 100% !important;
            color: black !important;
            background: white !important;
            box-shadow: none !important;
            border-color: black !important;
          }
        }
      `}</style>
    </main>
  );
}
