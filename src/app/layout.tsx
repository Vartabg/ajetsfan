import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Telemetry from "@/components/Telemetry";
import { indexableSite, siteOrigin } from "@/lib/site";
import { focusFonts } from "./focus-fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteOrigin(),
  applicationName: "ajetsfan",
  title: "ajetsfan · the Jets, one thing at a time",
  description:
    "Checked Jets results, sourced team news, player statistics, and game-by-game win-probability charts. Independent coverage with visible dates, samples, and methods.",
  robots: { index: indexableSite(), follow: indexableSite() },
  openGraph: { siteName: "ajetsfan", locale: "en_US", type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f4f0" },
    { media: "(prefers-color-scheme: dark)", color: "#0e2a20" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const websiteJsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "ajetsfan",
    url: siteOrigin()?.origin ?? "https://ajetsfan.com",
    description: metadata.description,
    inLanguage: "en-US",
  }).replace(/</g, "\\u003c");

  return (
    <html
      lang="en"
      className={focusFonts}
    >
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: websiteJsonLd }} />
        <a className="skip-link" href="#main">Skip to content</a>
        {children}
        <Telemetry />
      </body>
    </html>
  );
}
