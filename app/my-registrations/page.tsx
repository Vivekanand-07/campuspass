"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { supabase } from "../lib/supabase";

type EventTicket = {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  venue: string | null;
  starts_at: string;
  ends_at: string | null;
  ticketId: string;
  ticketQuantity: number;
  checkedIn: boolean;
  checkedInAt: string | null;
};

type RegistrationRow = {
  id: string;
  event_id: string;
  ticket_quantity: number | null;
  checked_in?: boolean | null;
  checked_in_at?: string | null;
};

export default function MyRegistrationsPage() {
  const router = useRouter();

  const [events, setEvents] = useState<EventTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [ticketToPrint, setTicketToPrint] = useState<string | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [qrOrigin, setQrOrigin] = useState("");

  // Reuse the same saved theme preference as the homepage Settings menu
  // and compute the public origin safely on the client (no hydration mismatch).
  useEffect(() => {
    const savedTheme = window.localStorage.getItem("campuspass-theme");
    const initialTheme = savedTheme === "light" ? "light" : "dark";
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;

    const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    const resolvedOrigin = (
      configuredOrigin || window.location.origin
    ).replace(/\/$/, "");
    setQrOrigin(resolvedOrigin);
  }, []);

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("campuspass-theme", nextTheme);
  }

  useEffect(() => {
    let active = true;

    async function loadRegistrations() {
      setLoading(true);
      setErrorMessage("");

      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (!active) return;

      if (sessionError || !sessionData.session) {
        router.replace("/login");
        return;
      }

      const user = sessionData.session.user;
      setUserEmail(user.email ?? "");

      // Read registration rows including check-in status for digital QR tickets.
      const { data: registrations, error: registrationsError } =
        await supabase
          .from("registrations")
          .select("id, event_id, ticket_quantity, checked_in, checked_in_at")
          .eq("student_id", user.id);

      if (!active) return;

      let allRegistrations: RegistrationRow[] = [];

      if (registrationsError) {
        // Fallback if check-in columns are not readable or not yet present.
        const { data: basicRegistrations, error: basicError } = await supabase
          .from("registrations")
          .select("id, event_id, ticket_quantity")
          .eq("student_id", user.id);

        if (!active) return;

        if (basicError) {
          console.error("Could not load registrations:", basicError);
          setErrorMessage(
            "We couldn't load your registrations. Please try again."
          );
          setLoading(false);
          return;
        }

        allRegistrations = (basicRegistrations ?? []) as RegistrationRow[];
      } else {
        allRegistrations = (registrations ?? []) as RegistrationRow[];
      }

      // Keep every registration row. Each booking gets its own QR ticket.
      const eventIds = [...new Set(allRegistrations.map((item) => item.event_id))];

      if (allRegistrations.length === 0 || eventIds.length === 0) {
        setEvents([]);
        setLoading(false);
        return;
      }

      const { data: registeredEvents, error: eventsError } = await supabase
        .from("events")
        .select("id, title, description, category, venue, starts_at, ends_at")
        .in("id", eventIds);

      if (!active) return;

      if (eventsError) {
        console.error("Could not load registered event details:", eventsError);
        setErrorMessage(
          "Your registrations were found, but we couldn't load the event details."
        );
      } else {
        const eventById = new Map(
          (registeredEvents ?? []).map((event) => [event.id, event])
        );

        const eventTickets = allRegistrations
          .map((registration) => {
            const event = eventById.get(registration.event_id);
            if (!event) return null;

            return {
              ...(event as Omit<
                EventTicket,
                "ticketId" | "ticketQuantity" | "checkedIn" | "checkedInAt"
              >),
              ticketId: registration.id,
              ticketQuantity: Math.max(
                1,
                Number(registration.ticket_quantity) || 1
              ),
              checkedIn: Boolean(registration.checked_in),
              checkedInAt: registration.checked_in_at ?? null,
            };
          })
          .filter((ticket): ticket is EventTicket => {
            if (!ticket) return false;
            const expiryTime = ticket.ends_at
              ? new Date(ticket.ends_at).getTime()
              : new Date(ticket.starts_at).getTime();
            return Number.isFinite(expiryTime) && expiryTime > Date.now();
          })
          .sort(
            (a, b) =>
              new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()
          );

        setEvents(eventTickets);
      }

      setLoading(false);
    }

    void loadRegistrations();

    return () => {
      active = false;
    };
  }, [router]);

  async function handleSignOut() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      setErrorMessage("Couldn't sign out. Please try again.");
      return;
    }

    router.replace("/login");
  }

  function formatDate(date: string) {
    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
      return "Date to be announced";
    }

    return parsedDate.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function formatTicketId(id: string) {
    if (id === "Unavailable") return id;
    return `CP-${id.replace(/-/g, "").toUpperCase()}`;
  }

  function getTicketPath(ticket: EventTicket) {
    return `/ticket/${encodeURIComponent(ticket.ticketId)}?eventId=${encodeURIComponent(ticket.id)}&ticketQuantity=${ticket.ticketQuantity}`;
  }

  function printTicket(ticketId: string) {
    setTicketToPrint(ticketId);
  }

  // Hide tickets shortly after their event end time without deleting database rows.
  useEffect(() => {
    const removeExpiredTickets = () => {
      const now = Date.now();
      setEvents((currentEvents) =>
        currentEvents.filter((ticket) => {
          const expiryTime = ticket.ends_at
            ? new Date(ticket.ends_at).getTime()
            : new Date(ticket.starts_at).getTime();
          return Number.isFinite(expiryTime) && expiryTime > now;
        })
      );
    };

    const intervalId = window.setInterval(removeExpiredTickets, 5000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!ticketToPrint) return;

    const previousTitle = document.title;
    document.title = `CampusPass-${formatTicketId(ticketToPrint)}`;

    const restoreAfterPrint = () => {
      document.title = previousTitle;
      setTicketToPrint(null);
    };

    window.addEventListener("afterprint", restoreAfterPrint, { once: true });
    requestAnimationFrame(() => window.print());

    return () => {
      window.removeEventListener("afterprint", restoreAfterPrint);
      document.title = previousTitle;
    };
  }, [ticketToPrint]);

  const totalTickets = events.reduce(
    (total, event) => total + event.ticketQuantity,
    0
  );

  return (
    <main
      data-theme={theme}
      className="campuspass-registrations min-h-screen w-full overflow-x-hidden bg-[#f7f6fc] text-[#242238]"
    >
      <header className="border-b border-slate-200/80 bg-white/95 backdrop-blur-md print:hidden">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-5">
          <Link href="/" className="brand w-fit">
            <span className="brand-icon">c.</span>
            campus<span>pass</span>
          </Link>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-10 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold transition hover:border-violet-400"
            >
              {theme === "dark" ? "☀ Light" : "☾ Dark"}
            </button>

            <Link
              href="/"
              className="min-h-10 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-center text-sm font-semibold transition hover:border-violet-400 sm:flex-none sm:px-4"
            >
              Browse events
            </Link>

            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-10 flex-1 rounded-xl bg-[#a99bff] px-3 py-2 text-sm font-bold text-[#141222] transition hover:brightness-105 sm:flex-none sm:px-4"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <section className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-5 sm:py-12">
        <div className="mb-6 sm:mb-8 print:hidden">
          <p className="mb-2 text-xs font-extrabold uppercase tracking-[0.2em] text-violet-600">
            Your CampusPass account
          </p>

          <h1 className="break-words text-3xl font-black tracking-tight sm:text-5xl">
            My Registrations
          </h1>

          <p className="mt-3 text-slate-600">
            Your upcoming event bookings and scan-ready QR tickets, all in one
            place.
          </p>

          {userEmail && (
            <p className="mt-2 text-sm text-slate-500">{userEmail}</p>
          )}
        </div>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-slate-600">
            Loading your registrations...
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-700 print:hidden"
          >
            <p>{errorMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold hover:bg-red-100"
            >
              Try again
            </button>
          </div>
        ) : events.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center print:hidden">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-100 text-2xl">
              🎟️
            </div>

            <h2 className="text-xl font-bold">No upcoming registrations</h2>

            <p className="mx-auto mt-2 max-w-md text-slate-600">
              Explore campus events and register for the ones you like. Your QR
              tickets will appear right here.
            </p>

            <Link
              href="/"
              className="mt-6 inline-flex rounded-xl bg-[#a99bff] px-5 py-3 font-bold text-[#141222] transition hover:brightness-105"
            >
              Explore events ↗
            </Link>
          </div>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
              <h2 className="text-lg font-bold">Your event tickets</h2>
              <span className="rounded-full bg-violet-100 px-3.5 py-1 text-sm font-semibold text-violet-700">
                {totalTickets} {totalTickets === 1 ? "ticket" : "tickets"}
              </span>
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 print:block">
              {events.map((event) => {
                const ticketPath = getTicketPath(event);
                const qrValue = qrOrigin ? `${qrOrigin}${ticketPath}` : "";

                return (
                  <article
                    key={event.ticketId}
                    data-ticket-id={event.ticketId}
                    data-print-selected={
                      ticketToPrint === event.ticketId ? "true" : "false"
                    }
                    className="campuspass-ticket flex min-w-0 flex-col overflow-hidden rounded-2xl border border-violet-200 bg-white shadow-lg shadow-slate-200/70 transition hover:-translate-y-0.5 print:mb-6 print:break-inside-avoid print:border-black print:bg-white print:text-black print:shadow-none"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-slate-200 bg-violet-100 px-4 py-4 sm:px-5 print:border-black/30 print:bg-white">
                      <span className="min-w-0 max-w-[62%] break-words text-xs font-black uppercase tracking-[0.14em] text-violet-700 print:text-black">
                        CampusPass · QR Pass
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold print:border print:border-black print:bg-white print:text-black ${
                          event.checkedIn
                            ? "bg-emerald-200 text-emerald-900"
                            : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {event.checkedIn ? "✓ Checked in" : "✓ Ready for entry"}
                      </span>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col p-4 sm:p-5">
                      <span className="mb-3 w-fit rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-slate-700 print:border print:border-black/20 print:bg-white print:text-black">
                        {event.category || "Campus event"}
                      </span>

                      <h3 className="break-words text-xl font-black leading-tight sm:text-2xl print:text-black">
                        {event.title}
                      </h3>

                      <p className="mt-2.5 break-words text-sm leading-6 text-slate-600 sm:line-clamp-2 print:text-black">
                        {event.description || "No event description provided."}
                      </p>

                      <div className="mt-4 space-y-2 break-words text-sm text-slate-700 print:text-black">
                        <p>
                          <span className="mr-2">📅</span>
                          Starts: {formatDate(event.starts_at)}
                        </p>
                        {event.ends_at && (
                          <p>
                            <span className="mr-2">⏰</span>
                            Ends: {formatDate(event.ends_at)}
                          </p>
                        )}
                        <p>
                          <span className="mr-2">📍</span>
                          {event.venue || "Venue to be announced"}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center gap-3.5 rounded-2xl border border-violet-200 bg-violet-50/70 p-3.5 print:border-black print:bg-white">
                        <div className="qr-frame shrink-0 rounded-xl bg-white p-2 shadow-sm">
                          {qrValue ? (
                            <QRCodeSVG
                              value={qrValue}
                              size={96}
                              level="M"
                              includeMargin={false}
                              bgColor="#FFFFFF"
                              fgColor="#11101D"
                              title={`QR code for ${event.title}`}
                            />
                          ) : (
                            <div className="flex h-24 w-24 items-center justify-center text-[11px] text-slate-500">
                              Loading QR...
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] font-black uppercase tracking-[0.14em] text-violet-700 print:text-black">
                            Scan-ready ticket
                          </p>
                          <p className="mt-1 text-sm font-bold leading-snug text-slate-900 print:text-black">
                            {event.ticketQuantity}{" "}
                            {event.ticketQuantity === 1 ? "Ticket" : "Tickets"}{" "}
                            Booked
                          </p>
                          <p className="mt-1 text-xs leading-4 text-slate-600 print:text-black">
                            {event.checkedIn && event.checkedInAt
                              ? `Used ${formatDate(event.checkedInAt)}`
                              : "Show this QR code to the organizer at the gate."}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3.5 min-w-0 rounded-xl border border-dashed border-violet-300 bg-violet-50 p-3 print:border-black print:bg-white">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-600 print:text-black">
                          Booking / ticket ID
                        </p>
                        <p className="mt-1.5 break-all font-mono text-xs font-bold text-violet-700 print:text-black">
                          {formatTicketId(event.ticketId)}
                        </p>
                      </div>

                      <div className="mt-auto grid grid-cols-2 gap-2.5 pt-4 print:hidden">
                        <Link
                          href={ticketPath}
                          className="ticket-open-btn flex min-h-11 items-center justify-center rounded-xl border border-violet-300 bg-transparent px-3 py-2.5 text-center text-xs font-bold text-violet-700 transition hover:bg-violet-50"
                        >
                          Open ticket ↗
                        </Link>
                        <button
                          type="button"
                          onClick={() => printTicket(event.ticketId)}
                          className="ticket-print-btn min-h-11 rounded-xl bg-[#a99bff] px-3 py-2.5 text-center text-xs font-bold text-[#141222] transition hover:brightness-105"
                        >
                          🖨️ Print QR
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      <style jsx global>{`
        .campuspass-registrations[data-theme="dark"] {
          background: #0b0c16 !important;
          color: #f7f6ff !important;
        }
        .campuspass-registrations[data-theme="dark"] header {
          background: rgba(14, 15, 27, 0.96) !important;
          border-color: rgba(255, 255, 255, 0.1) !important;
        }
        .campuspass-registrations[data-theme="dark"] header a,
        .campuspass-registrations[data-theme="dark"] header button {
          color: #f7f6ff !important;
          border-color: rgba(255, 255, 255, 0.16) !important;
        }
        .campuspass-registrations[data-theme="dark"] header button:last-child {
          background: #a99bff !important;
          color: #141222 !important;
          border-color: transparent !important;
        }
        .campuspass-registrations[data-theme="dark"] .text-slate-900,
        .campuspass-registrations[data-theme="dark"] .text-slate-700,
        .campuspass-registrations[data-theme="dark"] .text-slate-600 {
          color: #d8d6e8 !important;
        }
        .campuspass-registrations[data-theme="dark"] .text-slate-500 {
          color: #9e9bb6 !important;
        }
        .campuspass-registrations[data-theme="dark"] .bg-white {
          background: #141526 !important;
        }
        .campuspass-registrations[data-theme="dark"] .qr-frame {
          background: #ffffff !important;
        }
        .campuspass-registrations[data-theme="dark"] .bg-violet-100,
        .campuspass-registrations[data-theme="dark"] .bg-violet-50,
        .campuspass-registrations[data-theme="dark"] .bg-violet-50\\/70 {
          background: rgba(169, 155, 255, 0.11) !important;
        }
        .campuspass-registrations[data-theme="dark"] .border-slate-200,
        .campuspass-registrations[data-theme="dark"] .border-violet-200,
        .campuspass-registrations[data-theme="dark"] .border-violet-300 {
          border-color: rgba(169, 155, 255, 0.25) !important;
        }
        .campuspass-registrations[data-theme="dark"] .campuspass-ticket {
          background: #141526 !important;
          color: #f7f6ff !important;
          border-color: rgba(169, 155, 255, 0.28) !important;
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.34) !important;
        }
        .campuspass-registrations[data-theme="dark"] .text-violet-700,
        .campuspass-registrations[data-theme="dark"] .text-violet-600 {
          color: #beb2ff !important;
        }
        .campuspass-registrations[data-theme="dark"] .ticket-open-btn {
          color: #d7cfff !important;
          border-color: rgba(169, 155, 255, 0.35) !important;
          background: rgba(169, 155, 255, 0.06) !important;
        }
        .campuspass-registrations[data-theme="dark"] .ticket-open-btn:hover {
          background: rgba(169, 155, 255, 0.14) !important;
        }
        .campuspass-registrations[data-theme="dark"] .ticket-print-btn {
          background: #a99bff !important;
          color: #141222 !important;
        }
        @media print {
          body {
            background: white !important;
          }
          body * {
            visibility: hidden !important;
          }
          .campuspass-ticket[data-print-selected="true"],
          .campuspass-ticket[data-print-selected="true"] * {
            visibility: visible !important;
          }
          .campuspass-ticket[data-print-selected="true"] {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            color: black !important;
            border-color: black !important;
            background: white !important;
            box-shadow: none !important;
          }
          .campuspass-ticket[data-print-selected="true"] * {
            color: black !important;
            background: white !important;
          }
          .campuspass-ticket[data-print-selected="false"] {
            display: none !important;
          }
          @page {
            margin: 12mm;
          }
        }
      `}</style>
    </main>
  );
}
