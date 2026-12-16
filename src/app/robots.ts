import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site-url";

// The bots that draw a shared link's preview card in a chat or feed. They read only the page they're
// given, so they keep the preview images (opengraph-image) every other crawler is kept from below.
const LINK_PREVIEW_BOTS = ["Twitterbot", "facebookexternalhit", "LinkedInBot", "Slackbot", "Discordbot", "WhatsApp", "TelegramBot", "Pinterestbot"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          // A dated day or week links to the one before and after it, so a crawler could walk the
          // calendar forever, each page a server render. The plain /day and /week stay open, and the
          // dated ones name them as their canonical page anyway.
          "/day?",
          "/week?",
          // Redirects to Google Calendar and Outlook, or to sign-in: nothing for a search to find.
          "/events/*/add/",
          // Preview images: each is drawn on the server, and search results don't need them.
          "/*opengraph-image",
        ],
      },
      { userAgent: LINK_PREVIEW_BOTS, allow: "/", disallow: "/admin" },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
