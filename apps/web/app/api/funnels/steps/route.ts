import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function context(request: Request, write = false) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: NextResponse.json({ error: "Требуется авторизация." }, { status: 401 }) };
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId");
  if (!organizationId) return { response: NextResponse.json({ error: "Не указано рабочее пространство." }, { status: 400 }) };
  const { data: membership, error } = await supabase.from("memberships").select("role")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (error || !membership || (write && !["owner","admin"].includes(membership.role))) {
    return { response: NextResponse.json({ error: "Недостаточно прав." }, { status: 403 }) };
  }
  return { supabase, user, organizationId };
}

export async function POST(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 }); }
  const funnelId = typeof body.funnelId === "string" ? body.funnelId : "";
  if (!funnelId) return NextResponse.json({ error: "Не указан funnelId." }, { status: 400 });
  const { data: funnel } = await ctx.supabase.from("funnels").select("id").eq("id", funnelId).eq("organization_id", ctx.organizationId).maybeSingle();
  if (!funnel) return NextResponse.json({ error: "Воронка не найдена." }, { status: 404 });
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
  const messageText = typeof body.messageText === "string" ? body.messageText.trim().slice(0, 4096) : "";
  const position = Number.isFinite(body.position) ? Math.max(0, Math.floor(body.position)) : 0;
  const delaySeconds = Number.isFinite(body.delaySeconds) ? Math.max(0, Math.min(86400, Math.floor(body.delaySeconds))) : 0;
  const { data, error } = await ctx.supabase.from("funnel_steps").insert({
    funnel_id: funnelId, organization_id: ctx.organizationId, position, title, message_text: messageText,
    delay_seconds: delaySeconds, inline_buttons: Array.isArray(body.inlineButtons) ? body.inlineButtons : [],
    media_urls: Array.isArray(body.mediaUrls) ? body.mediaUrls : [],
    loop_to_step: Number.isFinite(body.loopToStep) ? body.loopToStep : null,
  }).select("id,position,title,message_text,delay_seconds").single();
  if (error) return NextResponse.json({ error: "Не удалось сохранить шаг." }, { status: 500 });
  return NextResponse.json({ step: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 }); }
  const id = typeof body.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Не указан id шага." }, { status: 400 });
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.title === "string") patch.title = body.title.trim().slice(0, 200);
  if (typeof body.messageText === "string") patch.message_text = body.messageText.trim().slice(0, 4096);
  if (Number.isFinite(body.position)) patch.position = Math.max(0, Math.floor(body.position));
  if (Number.isFinite(body.delaySeconds)) patch.delay_seconds = Math.max(0, Math.min(86400, Math.floor(body.delaySeconds)));
  if (Array.isArray(body.inlineButtons)) patch.inline_buttons = body.inlineButtons;
  if (Array.isArray(body.mediaUrls)) patch.media_urls = body.mediaUrls;
  if (body.loopToStep === null || Number.isFinite(body.loopToStep)) patch.loop_to_step = body.loopToStep;
  const { data, error } = await ctx.supabase.from("funnel_steps").update(patch)
    .eq("id", id).eq("organization_id", ctx.organizationId).select("id,position,title,message_text,delay_seconds").single();
  if (error) return NextResponse.json({ error: "Не удалось обновить шаг." }, { status: 500 });
  return NextResponse.json({ step: data });
}

export async function DELETE(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Не указан id шага." }, { status: 400 });
  const { error } = await ctx.supabase.from("funnel_steps").delete().eq("id", id).eq("organization_id", ctx.organizationId);
  if (error) return NextResponse.json({ error: "Не удалось удалить шаг." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
