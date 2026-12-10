import createMiddleware from "next-intl/middleware";
import type { NextRequest } from "next/server";
import { routing } from "./i18n/routing";

const handleI18nRouting = createMiddleware(routing);

const PREVIEW_HOST_SUFFIXES = [".workers.dev", ".pages.dev", ".vercel.app"];

export default function middleware(request: NextRequest) {
  const response = handleI18nRouting(request);
  const host = (request.headers.get("host") || "").split(":")[0].toLowerCase();

  if (PREVIEW_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!api|_next|_vercel|robots\\.txt|sitemap\\.xml|.*\\..*).*)",
  ],
};
