import { NextResponse } from "next/server";
import { telegramContext } from "@/lib/telegram/api-context";
import { LoginError, startLogin } from "@/lib/telegram/login-manager";
import { loadStoredCredentials } from "@/lib/telegram/persist-credentials";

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

  let apiId = String(body.apiId || "").trim();
  let apiHash = String(body.apiHash || "").trim().toLowerCase();
  let phone = String(body.phone || "").trim();

  if (!apiId || !apiHash || !phone) {
    const stored = await loadStoredCredentials(ctx.ok.supabase, ctx.ok.organizationId);
    apiId = apiId || String(stored?.credentials?.apiId || "");
    apiHash = apiHash || String(stored?.credentials?.apiHash || "");
    phone = phone || String(stored?.credentials?.phone || "");
  }

  if (!/^\d{5,10}$/.test(apiId)) return NextResponse.json({ error: "API ID должен содержать от 5 до 10 цифр." }, { status: 422 });
  if (!/^[a-f0-9]{32}$/.test(apiHash)) return NextResponse.json({ error: "Введите API Hash из 32 символов (hex) — он нужен для входа по коду." }, { status: 422 });
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return NextResponse.json({ error: "Укажите телефон в международном формате, например +380XXXXXXXXX." }, { status: 422 });

  try {
    const result = await startLogin({
      apiId,
      apiHash,
      phone,
      organizationId: ctx.ok.organizationId,
      userId: ctx.ok.userId,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof LoginError) return NextResponse.json({ error: error.message, code: error.code }, { status: 422 });
    return NextResponse.json({ error: "Не удалось отправить код в Telegram. Попробуйте ещё раз." }, { status: 502 });
  }
}
