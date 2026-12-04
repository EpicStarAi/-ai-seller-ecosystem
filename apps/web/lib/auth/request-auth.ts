import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authCookieOptions } from "@/lib/supabase/cookie-options";

type SupabaseServer = ReturnType<typeof createServerClient>;

export type RequestAuth = {
  user: { id: string; email?: string | null };
  supabase: SupabaseServer;
  via: "bearer" | "cookie";
};

function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase environment variables are not configured.");
  return { url, key };
}

/**
 * Resolves the caller from either an `Authorization: Bearer <access_token>` header
 * or the Supabase session cookies. The bearer path keeps the panel working inside
 * Telegram mini-app webviews and other contexts where cookies are dropped.
 */
export async function resolveRequestAuth(request: Request): Promise<RequestAuth | null> {
  const { url, key } = supabaseEnv();
  const header = request.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";

  if (token) {
    const supabase = createServerClient(url, key, {
      cookieOptions: authCookieOptions,
      cookies: { getAll: () => [], setAll: () => {} },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data.user) return { user: data.user, supabase, via: "bearer" };
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(url, key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies; middleware refreshes the session.
        }
      },
    },
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { user: data.user, supabase, via: "cookie" };
}
