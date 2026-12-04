import "server-only";

import { NextResponse } from "next/server";
import { resolveRequestAuth } from "@/lib/auth/request-auth";

export type TelegramContext = {
  supabase: any;
  organizationId: string;
  userId: string;
};

export async function telegramContext(request: Request): Promise<{ ok: TelegramContext } | { response: NextResponse }> {
  const auth = await resolveRequestAuth(request);
  if (!auth) return { response: NextResponse.json({ error: "Требуется авторизация." }, { status: 401 }) };

  const organizationId = new URL(request.url).searchParams.get("organizationId") || "";
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) {
    return { response: NextResponse.json({ error: "Не указано рабочее пространство." }, { status: 400 }) };
  }

  const { data: membership } = await auth.supabase
    .from("memberships")
    .select("role")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (!membership) return { response: NextResponse.json({ error: "Нет доступа к рабочему пространству." }, { status: 403 }) };
  if (!["owner", "admin"].includes(String(membership.role))) {
    return { response: NextResponse.json({ error: "Настраивать Telegram API может только владелец или администратор." }, { status: 403 }) };
  }

  return { ok: { supabase: auth.supabase, organizationId, userId: auth.user.id } };
}
