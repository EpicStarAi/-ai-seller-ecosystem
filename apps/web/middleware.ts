import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions } from "@/lib/supabase/cookie-options";
import { isCsrfExempt, isMutatingMethod, isSameOriginRequest } from "@/lib/security/csrf";

// API routes that don't require authentication
const PUBLIC_API_ROUTES = [
  "/api/bot-replies/hook/",
  "/api/auth/telegram",
  "/api/health",
  // Validates the Supabase session itself (cookie or Authorization: Bearer),
  // so mini-app webviews without third-party cookies still reach it.
  "/api/account/telegram",
];

function isPublicApiRoute(pathname: string): boolean {
  return PUBLIC_API_ROUTES.some((route) => pathname.startsWith(route));
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    // For API routes, return JSON error
    if (request.nextUrl.pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Сервис авторизации не настроен." },
        { status: 503 }
      );
    }
    return new NextResponse("Authentication service is not configured.", { status: 503 });
  }

  // Cross-site request forgery guard: with SameSite=None cookies a foreign page can
  // send the session cookie, so mutating API routes must come from this origin.
  if (request.nextUrl.pathname.startsWith("/api/") && isMutatingMethod(request.method) && !isCsrfExempt(request.nextUrl.pathname) && !isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "Запрос отклонён: Origin не совпадает с рабочим пространством." },
      { status: 403 },
    );
  }

  const supabase = createServerClient(url, key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Use getUser() for proper session refresh (writes updated cookies)
  const { data: { user }, error } = await supabase.auth.getUser();
  const authenticated = !error && Boolean(user);

  const pathname = request.nextUrl.pathname;
  const isLogin = pathname === "/login";
  const isAuthCallback = pathname.startsWith("/auth/callback");
  const isAuthSignout = pathname === "/auth/signout";
  const isApiRoute = pathname.startsWith("/api/");
  // Public marketing/tools pages: no session required, indexable by search engines.
  const isPublicPage = pathname === "/tools" || pathname.startsWith("/tools/") ||
    pathname === "/robots.txt" || pathname === "/sitemap.xml";

  // Allow public routes
  if (isLogin || isAuthCallback || isAuthSignout || isPublicPage || isPublicApiRoute(pathname)) {
    return response;
  }

  // Handle unauthenticated requests
  if (!authenticated) {
    // For API routes: return 401 JSON (never redirect)
    if (isApiRoute) {
      return NextResponse.json(
        { error: "Сессия истекла. Войдите снова." },
        { status: 401 }
      );
    }

    // For page routes: redirect to login (only for GET requests)
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin;
    const loginUrl = new URL("/login", siteUrl);
    // Only add next param for page routes
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

// Next.js internals and static files must bypass the auth redirect entirely:
// a 307 on /_next/static/* makes the browser parse the login HTML as JavaScript.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
