import type { NextRequest } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Routes that authenticate without the session cookie, so a cross-site request
 * cannot borrow a victim's session there:
 * - Telegram bot webhooks (secret token inside the URL path);
 * - Telegram mini-app login (initData HMAC signature, no cookie auth).
 */
const CSRF_EXEMPT_PREFIXES = ["/api/bot-replies/hook/", "/api/auth/telegram"];

export function isMutatingMethod(method: string): boolean {
  return MUTATING_METHODS.has(method.toUpperCase());
}

export function isCsrfExempt(pathname: string): boolean {
  return CSRF_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function firstHeaderValue(value: string | null): string {
  return (value ?? "").split(",")[0].trim();
}

function requestOrigin(request: NextRequest): string {
  const proto = firstHeaderValue(request.headers.get("x-forwarded-proto")) || request.nextUrl.protocol.replace(":", "");
  const host = firstHeaderValue(request.headers.get("x-forwarded-host")) || request.headers.get("host") || request.nextUrl.host;
  return `${proto}://${host}`.toLowerCase();
}

function allowedOrigins(request: NextRequest): Set<string> {
  const origins = new Set<string>([requestOrigin(request)]);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (siteUrl) {
    try {
      origins.add(new URL(siteUrl).origin.toLowerCase());
    } catch {
      // Ignore a malformed configuration value: the request origin still works.
    }
  }
  return origins;
}

function originFromReferer(referer: string | null): string {
  if (!referer) return "";
  try {
    return new URL(referer).origin;
  } catch {
    return "";
  }
}

/**
 * Session cookies use SameSite=None so they survive the Telegram Web mini-app
 * iframe. That also means the browser attaches them to cross-site requests, so
 * every mutating API call must prove it was issued by this origin.
 * Origin is authoritative; Referer is only a fallback for clients that omit it.
 */
export function isSameOriginRequest(request: NextRequest): boolean {
  const supplied = request.headers.get("origin") ?? originFromReferer(request.headers.get("referer"));
  const normalized = (supplied ?? "").toLowerCase();
  if (!normalized) return false;
  return allowedOrigins(request).has(normalized);
}
