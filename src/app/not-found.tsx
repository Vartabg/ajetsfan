"use client";

import { lazy } from "react";

// Keep the fallback available to the server without shipping a second copy of
// the navigation and directory to every successful page.
const MissingPage = lazy(() => import("@/components/MissingPage"));

export default function NotFound() {
  return <MissingPage />;
}
