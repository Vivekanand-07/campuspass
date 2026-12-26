import { Suspense } from "react";

export default function TicketLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#0b0c16] px-5 py-10 text-white">
          <div className="mx-auto max-w-xl">
            <p className="brand">
              <span className="brand-icon">c.</span>
              campus<span>pass</span>
            </p>

            <p className="mt-5 text-xs font-extrabold uppercase tracking-[0.2em] text-[#a99bff]">
              Digital event ticket
            </p>

            <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-6 text-slate-300">
              Preparing your ticket...
            </div>
          </div>
        </main>
      }
    >
      {children}
    </Suspense>
  );
}