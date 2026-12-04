import { NextResponse } from "next/server";
import { resolveRequestAuth } from "@/lib/auth/request-auth";
import { decryptIntegrationSecret } from "@/lib/integrations/crypto";
import { fetchMtprotoProfile, TelegramSessionError } from "@/lib/telegram/mtproto-profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KIND = "telegram_user";

export async function POST(request: Request) {
  const auth = await resolveRequestAuth(request);
  if (!auth) return NextResponse.json({ error: "Требуется авторизация." }, { status: 401 });

  const organizationId = new URL(request.url).searchParams.get("organizationId") || "";
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) {
    return NextResponse.json({ error: "Не указано рабочее пространство." }, { status: 400 });
  }

  const { data: membership } = await auth.supabase
    .from("memberships")
    .select("role")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (!membership) return NextResponse.json({ error: "Нет доступа к рабочему пространству." }, { status: 403 });

  const { data: integration, error: integrationError } = await auth.supabase
    .from("integrations")
    .select("id,label,external_account_id,metadata")
    .eq("organization_id", organizationId)
    .eq("kind", KIND)
    .maybeSingle();
  if (integrationError) return NextResponse.json({ error: "Не удалось загрузить Telegram-настройки." }, { status: 500 });
  if (!integration) return NextResponse.json({ error: "Telegram ещё не подключён." }, { status: 404 });

  const { data: secret } = await auth.supabase
    .from("integration_secrets")
    .select("nonce,ciphertext")
    .eq("organization_id", organizationId)
    .eq("integration_id", integration.id)
    .maybeSingle();
  if (!secret) return NextResponse.json({ error: "Сохранённый Telegram credential не найден." }, { status: 409 });

  let stored: any = {};
  try {
    stored = JSON.parse(decryptIntegrationSecret(secret.nonce, secret.ciphertext, organizationId, KIND));
  } catch {
    return NextResponse.json({ error: "Не удалось расшифровать сохранённые данные. Проверьте ключ шифрования сервера." }, { status: 500 });
  }

  if (!stored.sessionString) {
    return NextResponse.json(
      {
        error: "Нет MTProto-сессии. Вставьте Session String и сохраните — карточка подтянется автоматически.",
        code: "session_missing",
      },
      { status: 409 },
    );
  }

  try {
    const profile = await fetchMtprotoProfile({
      apiId: String(stored.apiId || ""),
      apiHash: String(stored.apiHash || ""),
      session: String(stored.sessionString),
    });

    const now = new Date().toISOString();
    const label = profile.username
      ? `@${profile.username}`
      : [profile.firstName, profile.lastName].filter(Boolean).join(" ") || integration.label || "Telegram аккаунт";

    const { error: updateError } = await auth.supabase
      .from("integrations")
      .update({
        label,
        external_account_id: profile.phone || integration.external_account_id,
        status: "connected",
        last_tested_at: now,
        updated_at: now,
        metadata: {
          ...(integration.metadata || {}),
          apiId: String(stored.apiId || ""),
          username: profile.username || null,
          hasSession: true,
          credentialType: "telegram-mtproto",
          profile,
          profileSyncedAt: profile.syncedAt,
          sessionError: null,
        },
      })
      .eq("id", integration.id)
      .eq("organization_id", organizationId);

    if (updateError) {
      return NextResponse.json({ ok: true, profile, warning: "Профиль получен, но не сохранился в базе." });
    }

    return NextResponse.json({ ok: true, profile });
  } catch (error) {
    if (error instanceof TelegramSessionError) {
      await auth.supabase
        .from("integrations")
        .update({
          status: "error",
          updated_at: new Date().toISOString(),
          metadata: { ...(integration.metadata || {}), hasSession: true, sessionError: error.message },
        })
        .eq("id", integration.id)
        .eq("organization_id", organizationId);
      return NextResponse.json({ error: error.message, code: "session_invalid" }, { status: 409 });
    }
    return NextResponse.json({ error: "Не удалось получить профиль из Telegram. Попробуйте ещё раз." }, { status: 502 });
  }
}
