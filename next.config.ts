import path from "node:path";

import type { NextConfig } from "next";
import { HTML_LIMITED_BOT_UA_RE_STRING } from "next/dist/shared/lib/router/utils/is-bot";

// Winter break, until January 4: every public address shows this static page, which the CDN serves
// without running anything. Left working: admin and signing in to it (with a password reset), the
// calendar feeds people subscribe to, unsubscribe links, /api/me (the signed-in check), images and
// other files, and Next's own assets. The member-email job lands on the page too, so no emails go out.
// To end the break, delete WINTER_BREAK and the rewrites below.
const WINTER_BREAK = "/winter-break/index.html";
const KEEP_WORKING =
  "admin(?:/|$)|sign-in(?:/|$)|auth/|account/password(?:/|$)|unsubscribe(?:/|$)|api/me$|winter-break/|_next/|" +
  ".*\\.(?:png|jpg|jpeg|svg|ico|webp|gif|ics|txt|html)$";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Event pages stream their metadata into <body>, and it stays there once the page has run. Google only
  // accepts a canonical tag in <head>, so Googlebot joins the bots (Next's list) that get it there.
  htmlLimitedBots: new RegExp(`Googlebot|${HTML_LIMITED_BOT_UA_RE_STRING}`, "i"),
  // The old admin sign-in page: everyone signs in on /sign-in now, and old bookmarks still work.
  async redirects() {
    return [{ source: "/login", destination: "/sign-in?next=/admin", permanent: false }];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: WINTER_BREAK },
        { source: `/:path((?!${KEEP_WORKING}).*)`, destination: WINTER_BREAK },
      ],
    };
  },
  turbopack: {
    // Pin the root to this folder; a stray lockfile in the home directory
    // would otherwise be picked up as the workspace root.
    root: path.join(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
