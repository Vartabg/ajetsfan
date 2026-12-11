import type { MetadataRoute } from "next";
import { indexableSite, siteOrigin } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  if (!indexableSite()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: "/api/" },
      {
        // One play links to many replay, comparison and study states. Keep the
        // indexes and /plays/opengraph-image open. Specific groups need /api/ too.
        userAgent: ["ClaudeBot", "meta-externalagent", "Amazonbot", "AhrefsBot"],
        disallow: ["/api/", "/plays/*/", "/replay/", "/plays?", "/replay?", "/find?"],
      },
    ],
    sitemap: new URL("/sitemap.xml", origin!).href,
  };
}
