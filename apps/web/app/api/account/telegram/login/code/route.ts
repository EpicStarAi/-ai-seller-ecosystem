import { NextResponse } from "next/server";
import { telegramContext } from "@/lib/telegram/api-context";
import { LoginError, submitLoginCode } from "@/lib/telegram/login-manager";
import { saveTelegramCredentials } from "@/lib/telegram/persist-credentials";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const ctx = await telegramContext(request);
  if ("response" in ctx) return ctx.response;

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 });
  }

  const loginId = String(body.loginId || "").trim();
  const code = String(body.code || "").replace(/\s+/g, "");

  if (!/^[0-9a-f-]{36}$/i.test(loginId)) return NextResponse.json({ error: "Вход устарел. Запросите код заново." }, { status: 422 });
  if (!/^\d{4,8}$/.test(code)) return NextResponse.json({ error: "Код из Telegram состоит из 5 цифр." }, { status: 422 });

  try {
    const result = await submitLoginCode(loginId, { organizationId: ctx.ok.organizationId, userId: ctx.ok.userId }, code);

    if ("needsPassword" in result) {
      return NextResponse.json({ ok: true, needsPassword: true });
    }

    const saved = await saveTelegramCredentials(ctx.ok.supabase, ctx.ok.organizationId, {
      apiId: result.apiId,
      apiHash: result.apiHash,
      phone: result.phone,
      username: result.username,
      sessionString: result.sessionString,
      profile: result.profile,
    });

    return NextResponse.json({
      ok: true,
      profile: result.profile,
      saved: saved.ok,
      ...(result.profile ? {} : { profileWarning: "Сессия сохранена. Карточку аккаунта загрузим отдельным запросом." }),
      ...(saved.ok ? {} : { warning: `Аккаунт подключён, но сессия не сохранилась: ${saved.error}` }),
    });
  } catch (error) {
    if (error instanceof LoginError) return NextResponse.json({ error: error.message, code: error.code }, { status: 422 });
    return NextResponse.json({ error: "Не удалось подтвердить код. Попробуйте ещё раз." }, { status: 502 });
  }
}
