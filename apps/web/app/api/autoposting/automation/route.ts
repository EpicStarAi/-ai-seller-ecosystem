import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SessionUser = { id: string; email?: string | null; user_metadata?: Record<string, unknown> | null };

function actorName(user: SessionUser) {
  const meta = user.user_metadata ?? {};
  const full = typeof meta.full_name === "string" ? meta.full_name.trim() : "";
  if (full) return full;
  const name = typeof meta.name === "string" ? meta.name.trim() : "";
  if (name) return name;
  return user.email?.split("@")[0] || "Аккаунт";
}

function readAutoPublishBy(metadata: Record<string, unknown> | null) {
  const value = metadata?.auto_publish_by;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const id = typeof record.id === "string" ? record.id : "";
    if (name || id) return { id: id || null, name: name || null };
  }
  return null;
}

async function context(request: Request, adminOnly = false) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: NextResponse.json({ error: "Требуется авторизация." }, { status: 401 }) };
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId") || "";
  if (!organizationId) return { response: NextResponse.json({ error: "Не указан organizationId." }, { status: 400 }) };
  const { data: membership, error } = await supabase.from("memberships").select("role")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (error || !membership || (adminOnly && !["owner", "admin"].includes(membership.role))) {
    return { response: NextResponse.json({ error: "Недостаточно прав для управления автоматизацией." }, { status: 403 }) };
  }
  return { supabase, user: user as SessionUser, organizationId };
}

export async function GET(request: Request) {
  const ctx = await context(request);
  if ("response" in ctx) return ctx.response;
  const [{ data: flows }, { data: donors, error }] = await Promise.all([
    ctx.supabase.from("autoposting_flows").select("id,name").eq("organization_id", ctx.organizationId),
    ctx.supabase.from("autoposting_donors")
      .select("id,flow_id,title,username,chat_id,metadata")
      .eq("organization_id", ctx.organizationId).order("title", { ascending: true }),
  ]);
  if (error) return NextResponse.json({ error: "Не удалось загрузить источники." }, { status: 500 });
  const flowNames = new Map((flows ?? []).map((flow) => [flow.id, flow.name]));
  return NextResponse.json({
    donors: (donors ?? []).map((donor) => {
      const metadata = (donor.metadata as Record<string, unknown> | null) ?? null;
      const actor = readAutoPublishBy(metadata);
      return {
        id: donor.id,
        flowId: donor.flow_id,
        flowName: flowNames.get(donor.flow_id) || "Поток",
        title: donor.title,
        username: donor.username,
        chatId: donor.chat_id,
        autoPublish: metadata?.auto_publish === true,
        autoPublishBy: actor?.name ?? null,
        autoPublishById: actor?.id ?? null,
        autoPublishAt: typeof metadata?.auto_publish_at === "string" ? metadata.auto_publish_at : null,
      };
    }),
  });
}

export async function POST(request: Request) {
  const ctx = await context(request, true);
  if ("response" in ctx) return ctx.response;
  let body: { donorId?: string; enabled?: boolean };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некорректный JSON." }, { status: 400 }); }
  const donorId = typeof body.donorId === "string" ? body.donorId : "";
  if (!donorId || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "Укажите источник и значение автопостинга." }, { status: 422 });
  }
  const { data: donor, error: loadError } = await ctx.supabase.from("autoposting_donors")
    .select("id,metadata").eq("id", donorId).eq("organization_id", ctx.organizationId).maybeSingle();
  if (loadError) return NextResponse.json({ error: "Не удалось загрузить источник." }, { status: 500 });
  if (!donor) return NextResponse.json({ error: "Источник не найден." }, { status: 404 });
  const previous = (donor.metadata as Record<string, unknown> | null) ?? {};
  const autoPublishBy = body.enabled ? { id: ctx.user.id, name: actorName(ctx.user) } : null;
  const autoPublishAt = body.enabled ? new Date().toISOString() : null;
  const metadata = { ...previous, auto_publish: body.enabled, auto_publish_by: autoPublishBy, auto_publish_at: autoPublishAt };
  const { error } = await ctx.supabase.from("autoposting_donors")
    .update({ metadata, updated_at: new Date().toISOString() })
    .eq("id", donorId).eq("organization_id", ctx.organizationId);
  if (error) return NextResponse.json({ error: "Не удалось сохранить настройку автоматизации." }, { status: 500 });
  return NextResponse.json({
    ok: true,
    donorId,
    autoPublish: body.enabled,
    autoPublishBy: autoPublishBy?.name ?? null,
    autoPublishById: autoPublishBy?.id ?? null,
    autoPublishAt,
  });
}
