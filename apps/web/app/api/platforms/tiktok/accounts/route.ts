import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { connectTikTokAccount, listTikTokAccounts, membershipOf } from "@/lib/platforms/tiktok-accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authenticated() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return { response: NextResponse.json({ error: "Требуется авторизация." }, { status: 401 }) };
  }
  return { supabase, user };
}

export async function GET(request: Request) {
  const auth = await authenticated();
  if ("response" in auth) return auth.response;
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  if (!organizationId) return NextResponse.json({ error: "Не указано рабочее пространство." }, { status: 400 });

  const { data: membership } = await membershipOf(auth.supabase, auth.user.id, organizationId);
  if (!membership) return NextResponse.json({ error: "Нет доступа к этому рабочему пространству." }, { status: 403 });

  try {
    return NextResponse.json({ accounts: await listTikTokAccounts(auth.supabase, organizationId) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось загрузить аккаунты.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await authenticated();
  if ("response" in auth) return auth.response;

  let body: { organizationId?: string; cookies?: string; label?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 });
  }
  const organizationId = body.organizationId ?? "";
  const cookies = typeof body.cookies === "string" ? body.cookies : "";
  if (!organizationId) return NextResponse.json({ error: "Не указано рабочее пространство." }, { status: 400 });
  if (!cookies.trim()) return NextResponse.json({ error: "Вставьте cookies сессии TikTok." }, { status: 422 });

  const { data: membership } = await membershipOf(auth.supabase, auth.user.id, organizationId);
  if (!membership) return NextResponse.json({ error: "Нет доступа к этому рабочему пространству." }, { status: 403 });
  if (!["owner", "admin"].includes(membership.role)) {
    return NextResponse.json({ error: "Для подключения аккаунтов нужны права владельца или администратора." }, { status: 403 });
  }

  const result = await connectTikTokAccount(auth.supabase, {
    organizationId,
    cookies,
    label: typeof body.label === "string" ? body.label : "",
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ account: result.value }, { status: 201 });
}
