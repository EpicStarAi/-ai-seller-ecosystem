import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/service";
import { decryptIntegrationSecret } from "@/lib/integrations/crypto";
import { authCookieOptions } from "@/lib/supabase/cookie-options";
import { verifyInitData, type VerifiedInitData } from "@/lib/telegram/init-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AllowedIdentity = { telegramId: number; email: string | null };

type Challenge = {
  organizationId: string;
  integrationId: string;
  verified: VerifiedInitData;
};

// TELEGRAM_WEBAPP_ALLOWED_IDS="798537475:owner@example.com,123456"
// Only listed Telegram user ids may open a workspace session through the mini app.
function parseAllowList(raw: string | undefined): AllowedIdentity[] {
  if (!raw) return [];
  const entries: AllowedIdentity[] = [];
  for (const chunk of raw.split(",")) {
    const entry = chunk.trim();
    if (!entry) continue;
    const [idPart, emailPart] = entry.split(":");
    const telegramId = Number((idPart ?? "").trim());
    if (!Number.isInteger(telegramId) || telegramId <= 0) continue;
    const email = (emailPart ?? "").trim().toLowerCase();
    entries.push({ telegramId, email: email || null });
  }
  return entries;
}

async function resolveChallenge(initData: string): Promise<Challenge | null> {
  const service = createServiceClient();
  const { data: integrations } = await service
    .from("integrations")
    .select("id,organization_id")
    .eq("kind", "telegram")
    .eq("status", "connected");
  if (!integrations?.length) return null;

  const { data: secrets } = await service
    .from("integration_secrets")
    .select("integration_id,nonce,ciphertext")
    .in("integration_id", integrations.map((row) => row.id));
  if (!secrets?.length) return null;

  for (const integration of integrations) {
    const secret = secrets.find((row) => row.integration_id === integration.id);
    if (!secret) continue;
    let token = "";
    try {
      token = decryptIntegrationSecret(secret.nonce, secret.ciphertext, integration.organization_id, "telegram");
    } catch {
      continue;
    }
    const verified = verifyInitData(initData, token);
    if (verified) {
      return {
        organizationId: integration.organization_id as string,
        integrationId: integration.id as string,
        verified,
      };
    }
  }
  return null;
}

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return NextResponse.json({ error: "Сервис авторизации не настроен." }, { status: 503 });
  }

  let body: { initData?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 });
  }
  const initData = typeof body.initData === "string" ? body.initData.trim() : "";
  if (!initData) {
    return NextResponse.json({ error: "Не передан Telegram initData." }, { status: 400 });
  }

  const challenge = await resolveChallenge(initData);
  if (!challenge) {
    return NextResponse.json(
      { error: "Подпись Telegram не совпала: mini app открыт не через подключённого бота или данные устарели." },
      { status: 401 },
    );
  }

  const telegramUser = challenge.verified.user;
  const allowed = parseAllowList(process.env.TELEGRAM_WEBAPP_ALLOWED_IDS);
  const identity = allowed.find((entry) => entry.telegramId === telegramUser.id);
  if (!identity) {
    return NextResponse.json(
      {
        error:
          "Этот Telegram-аккаунт не привязан к рабочему пространству. Добавьте его ID в TELEGRAM_WEBAPP_ALLOWED_IDS на сервере.",
      },
      { status: 403 },
    );
  }

  const service = createServiceClient();
  const email = identity.email ?? `tg${telegramUser.id}@telegram.local`;
  const telegramMetadata = {
    telegram_id: String(telegramUser.id),
    telegram_username: telegramUser.username ?? null,
    telegram_first_name: telegramUser.first_name ?? null,
    telegram_last_name: telegramUser.last_name ?? null,
  };

  if (!identity.email) {
    // Generated placeholder mailbox: no mail is ever sent, the account only exists
    // so Supabase Auth can issue a session for this Telegram user.
    const { error: createError } = await service.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: telegramMetadata,
    });
    if (createError && !/already|registered|exists/i.test(createError.message)) {
      return NextResponse.json({ error: "Не удалось создать аккаунт для Telegram-пользователя." }, { status: 500 });
    }
  }

  const { data: link, error: linkError } = await service.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { data: telegramMetadata },
  });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    return NextResponse.json({ error: "Не удалось выпустить сессию для Telegram-входа." }, { status: 500 });
  }

  const response = NextResponse.json({ ok: true, redirect: "/" });
  const supabase = createServerClient(url, key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([header, headerValue]) => response.headers.set(header, headerValue));
      },
    },
  });

  const { data: otp, error: otpError } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (otpError || !otp.session) {
    return NextResponse.json({ error: "Не удалось завершить вход через Telegram." }, { status: 401 });
  }

  const userId = otp.session.user.id;
  const { data: membership } = await service
    .from("memberships")
    .select("role")
    .eq("organization_id", challenge.organizationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!membership) {
    const { error: membershipError } = await service.from("memberships").insert({
      organization_id: challenge.organizationId,
      user_id: userId,
      role: "admin",
    });
    if (membershipError) {
      return NextResponse.json({ error: "Сессия создана, но доступ к рабочему пространству не выдан." }, { status: 500 });
    }
  }

  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}
