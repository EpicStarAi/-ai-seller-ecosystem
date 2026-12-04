import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BROADCAST_KINDS = [
  "dm_subscribers","chat_groups","inviting","neuro_commenting","reactions",
  "story_views","voice_listens","geo","audience_parse","chat_join",
  "test_send","own_stories","prepared_messages","private_groups",
  "direct_no_base","bot_repost","by_username",
] as const;

async function context(request: Request, write = false) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: NextResponse.json({ error: "Требуется авторизация." }, { status: 401 }) };
  const organizationId = new URL(request.url).searchParams.get("organizationId");
  if (!organizationId) return { response: NextResponse.json({ error: "Не указано рабочее пространство." }, { status: 400 }) };
  const { data: membership, error } = await supabase.from("memberships").select("role")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (error || !membership || (write && !["owner","admin"].includes(membership.role))) {
    return { response: NextResponse.json({ error: "Недостаточно прав." }, { status: 403 }) };
  }
  return { supabase, user, organizationId };
}

export async function GET(request: Request) {
  const ctx = await context(request);
  if ("response" in ctx) return ctx.response;
  const { data, error } = await ctx.supabase.from("broadcasts")
    .select("id,name,kind,status,total_recipients,sent_count,failed_count,scheduled_at,created_at,updated_at,channel_id")
    .eq("organization_id", ctx.organizationId).order("created_at", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: "Не удалось загрузить рассылки." }, { status: 500 });
  return NextResponse.json({ broadcasts: data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 }); }
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const kind = typeof body.kind === "string" ? body.kind : "";
  if (!name) return NextResponse.json({ error: "Укажите название рассылки." }, { status: 422 });
  if (!BROADCAST_KINDS.includes(kind as any)) return NextResponse.json({ error: "Неизвестный вид рассылки." }, { status: 422 });
  const messageText = typeof body.messageText === "string" ? body.messageText.trim().slice(0, 4096) : "";
  const channelId = typeof body.channelId === "string" && body.channelId ? body.channelId : null;
  const delaySeconds = Number.isFinite(body.delaySeconds) ? Math.max(0, Math.min(86400, Math.floor(body.delaySeconds))) : 0;
  const { data, error } = await ctx.supabase.from("broadcasts").insert({
    organization_id: ctx.organizationId, name, kind, channel_id: channelId,
    message_text: messageText, delay_seconds: delaySeconds, created_by: ctx.user.id,
    status: "draft",
  }).select("id,name,kind,status,created_at").single();
  if (error) return NextResponse.json({ error: "Не удалось сохранить рассылку." }, { status: 500 });
  return NextResponse.json({ broadcast: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 }); }
  const id = typeof body.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Не указан id рассылки." }, { status: 400 });
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.name === "string") patch.name = body.name.trim().slice(0, 120);
  if (typeof body.messageText === "string") patch.message_text = body.messageText.trim().slice(0, 4096);
  if (typeof body.status === "string" && ["draft","queued","paused","cancelled"].includes(body.status)) patch.status = body.status;
  if (Number.isFinite(body.delaySeconds)) patch.delay_seconds = Math.max(0, Math.min(86400, Math.floor(body.delaySeconds)));
  const { data, error } = await ctx.supabase.from("broadcasts").update(patch)
    .eq("id", id).eq("organization_id", ctx.organizationId).select("id,name,kind,status,updated_at").single();
  if (error) return NextResponse.json({ error: "Не удалось обновить рассылку." }, { status: 500 });
  return NextResponse.json({ broadcast: data });
}

export async function DELETE(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Не указан id рассылки." }, { status: 400 });
  const { error } = await ctx.supabase.from("broadcasts").delete()
    .eq("id", id).eq("organization_id", ctx.organizationId).eq("status", "draft");
  if (error) return NextResponse.json({ error: "Не удалось удалить черновик." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
