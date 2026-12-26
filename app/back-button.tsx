"use client";

import { Suspense } from "react";
import { usePathname, useRouter } from "next/navigation";

function BackButtonContent() {
  const pathname = usePathname();
  const router = useRouter();

  // Hide the floating back button on pages that already have their own navigation.
  if (
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/reset-password" ||
    pathname === "/forgot-password"
  ) {
    return null;
  }

  return (
    <div className="cp-back-bar print:hidden">
      <button
        type="button"
        onClick={() => router.back()}
        aria-label="Go back"
        className="cp-back-btn"
      >
        <span aria-hidden="true">←</span>
        <span>Back</span>
      </button>
    </div>
  );
}

export default function BackButton() {
  return (
    <Suspense fallback={null}>
      <BackButtonContent />
    </Suspense>
  );
}