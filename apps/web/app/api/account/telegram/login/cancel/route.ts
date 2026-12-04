import { NextResponse } from "next/server";
import { telegramContext } from "@/lib/telegram/api-context";
import { cancelLogin } from "@/lib/telegram/login-manager";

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
  if (!/^[0-9a-f-]{36}$/i.test(loginId)) return NextResponse.json({ ok: true });

  await cancelLogin(loginId, { organizationId: ctx.ok.organizationId, userId: ctx.ok.userId });
  return NextResponse.json({ ok: true });
}
