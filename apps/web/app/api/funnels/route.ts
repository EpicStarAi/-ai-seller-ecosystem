import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const funnelId = new URL(request.url).searchParams.get("funnelId");
  if (funnelId) {
    const [{ data: funnel, error: fErr }, { data: steps, error: sErr }] = await Promise.all([
      ctx.supabase.from("funnels").select("*").eq("id", funnelId).eq("organization_id", ctx.organizationId).maybeSingle(),
      ctx.supabase.from("funnel_steps").select("*").eq("funnel_id", funnelId).eq("organization_id", ctx.organizationId).order("position", { ascending: true }),
    ]);
    if (fErr || sErr) return NextResponse.json({ error: "Не удалось загрузить воронку." }, { status: 500 });
    if (!funnel) return NextResponse.json({ error: "Воронка не найдена." }, { status: 404 });
    return NextResponse.json({ funnel, steps: steps ?? [] });
  }
  const { data, error } = await ctx.supabase.from("funnels")
    .select("id,name,slug,status,voice_enabled,created_at,updated_at").eq("organization_id", ctx.organizationId)
    .order("created_at", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: "Не удалось загрузить воронки." }, { status: 500 });
  return NextResponse.json({ funnels: data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 }); }
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const slugRaw = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
  const slug = slugRaw.replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
  if (!name) return NextResponse.json({ error: "Укажите название воронки." }, { status: 422 });
  if (!slug) return NextResponse.json({ error: "Укажите корректный slug." }, { status: 422 });
  const { data, error } = await ctx.supabase.from("funnels").insert({
    organization_id: ctx.organizationId, name, slug,
    description: typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "",
    status: "draft", ai_prompt: typeof body.aiPrompt === "string" ? body.aiPrompt.trim().slice(0, 4000) : "",
    voice_enabled: body.voiceEnabled === true, created_by: ctx.user.id,
  }).select("id,name,slug,status,created_at").single();
  if (error) return NextResponse.json({ error: "Не удалось сохранить воронку." }, { status: 500 });
  return NextResponse.json({ funnel: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 }); }
  const id = typeof body.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Не указан id воронки." }, { status: 400 });
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.name === "string") patch.name = body.name.trim().slice(0, 120);
  if (typeof body.description === "string") patch.description = body.description.trim().slice(0, 2000);
  if (typeof body.status === "string" && ["draft","active","paused","archived"].includes(body.status)) patch.status = body.status;
  if (typeof body.aiPrompt === "string") patch.ai_prompt = body.aiPrompt.trim().slice(0, 4000);
  if (typeof body.voiceEnabled === "boolean") patch.voice_enabled = body.voiceEnabled;
  if (typeof body.landingHtml === "string") patch.landing_html = body.landingHtml.slice(0, 200000);
  const { data, error } = await ctx.supabase.from("funnels").update(patch)
    .eq("id", id).eq("organization_id", ctx.organizationId).select("id,name,slug,status,updated_at").single();
  if (error) return NextResponse.json({ error: "Не удалось обновить воронку." }, { status: 500 });
  return NextResponse.json({ funnel: data });
}

export async function DELETE(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Не указан id воронки." }, { status: 400 });
  const { error } = await ctx.supabase.from("funnels").delete().eq("id", id).eq("organization_id", ctx.organizationId);
  if (error) return NextResponse.json({ error: "Не удалось удалить воронку." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
