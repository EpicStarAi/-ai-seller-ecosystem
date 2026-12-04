import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QUEUE_STATUSES = ["pending_review", "approved", "publishing", "failed"] as const;

async function access(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: NextResponse.json({ error: "Требуется авторизация." }, { status: 401 }) };
  const organizationId = new URL(request.url).searchParams.get("organizationId") || "";
  if (!organizationId) return { response: NextResponse.json({ error: "Не указан organizationId." }, { status: 400 }) };
  const { data: membership, error } = await supabase.from("memberships").select("role")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (error || !membership) {
    return { response: NextResponse.json({ error: "Недостаточно прав для просмотра очереди публикаций." }, { status: 403 }) };
  }
  return { supabase, user, organizationId };
}

type FlowRow = {
  id: string;
  name: string;
  channel_id: string;
  status: string;
  moderation_enabled: boolean;
  auto_publish_enabled: boolean;
  auto_publish_mode: string | null;
  auto_publish_interval_minutes: number | null;
  auto_publish_slots: unknown;
  auto_publish_timezone: string | null;
  auto_publish_last_at: string | null;
};

type PostRow = {
  id: string;
  flow_id: string;
  status: string;
  draft_text: string;
  last_error: string | null;
  created_at: string;
  published_at: string | null;
};

const EMPTY_COUNTS = { pending_review: 0, approved: 0, publishing: 0, failed: 0, published: 0 };

export async function GET(request: Request) {
  const ctx = await access(request);
  if ("response" in ctx) return ctx.response;

  const [channelsResult, flowsResult, postsResult, publishedCountResult] = await Promise.all([
    ctx.supabase.from("telegram_channels")
      .select("id,title,username,chat_id,chat_type,can_post_messages")
      .eq("organization_id", ctx.organizationId)
      .order("created_at", { ascending: true }),
    ctx.supabase.from("autoposting_flows")
      .select("id,name,channel_id,status,moderation_enabled,auto_publish_enabled,auto_publish_mode,auto_publish_interval_minutes,auto_publish_slots,auto_publish_timezone,auto_publish_last_at")
      .eq("organization_id", ctx.organizationId),
    ctx.supabase.from("autoposting_posts")
      .select("id,flow_id,status,draft_text,last_error,created_at,published_at")
      .eq("organization_id", ctx.organizationId)
      .in("status", [...QUEUE_STATUSES, "published"])
      .order("created_at", { ascending: false })
      .limit(400),
    ctx.supabase.from("autoposting_posts")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", ctx.organizationId)
      .eq("status", "published"),
  ]);

  if (channelsResult.error || flowsResult.error || postsResult.error || publishedCountResult.error) {
    return NextResponse.json({ error: "Не удалось загрузить очередь публикаций." }, { status: 500 });
  }

  const channels = channelsResult.data ?? [];
  const flows = (flowsResult.data ?? []) as FlowRow[];
  const posts = (postsResult.data ?? []) as PostRow[];

  const postsByFlow = new Map<string, PostRow[]>();
  for (const post of posts) {
    const list = postsByFlow.get(post.flow_id) ?? [];
    list.push(post);
    postsByFlow.set(post.flow_id, list);
  }
  const flowsByChannel = new Map<string, FlowRow[]>();
  for (const flow of flows) {
    const list = flowsByChannel.get(flow.channel_id) ?? [];
    list.push(flow);
    flowsByChannel.set(flow.channel_id, list);
  }

  const buildFlow = (flow: FlowRow) => {
    const rows = postsByFlow.get(flow.id) ?? [];
    const counts = { ...EMPTY_COUNTS };
    for (const row of rows) {
      if (row.status in counts) counts[row.status as keyof typeof counts] += 1;
    }
    const next = rows
      .filter((row) => row.status === "approved")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .slice(0, 3)
      .map((row) => ({
        id: row.id,
        status: row.status,
        preview: (row.draft_text || "").trim().slice(0, 140) || "Пустой черновик",
        createdAt: row.created_at,
      }));
    const lastFailedRow = rows.find((row) => row.status === "failed");
    const lastFailed = lastFailedRow
      ? { id: lastFailedRow.id, error: lastFailedRow.last_error || "Публикация не удалась.", createdAt: lastFailedRow.created_at }
      : null;
    const published = rows
      .filter((row) => row.status === "published")
      .sort((a, b) => (b.published_at || b.created_at).localeCompare(a.published_at || a.created_at))[0];
    const slots = Array.isArray(flow.auto_publish_slots)
      ? flow.auto_publish_slots.filter((slot): slot is string => typeof slot === "string")
      : [];
    return {
      id: flow.id,
      name: flow.name,
      scheduleMode: flow.auto_publish_mode === "slots" ? "slots" : "interval",
      intervalMinutes: Number(flow.auto_publish_interval_minutes) || 60,
      slots,
      timezone: flow.auto_publish_timezone || "Europe/Kyiv",
      autoPublish: flow.auto_publish_enabled === true,
      moderation: flow.moderation_enabled === true,
      lastPublishedAt: flow.auto_publish_last_at || (published?.published_at ?? null),
      counts,
      next,
      lastFailed,
    };
  };

  const channelIds = new Set(channels.map((channel) => channel.id));
  const cards = channels.map((channel) => {
    const channelFlows = (flowsByChannel.get(channel.id) ?? []).map(buildFlow);
    const totals = { ...EMPTY_COUNTS };
    for (const flow of channelFlows) {
      for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += flow.counts[key];
    }
    return {
      id: channel.id,
      title: channel.title,
      username: channel.username,
      chatId: channel.chat_id,
      chatType: channel.chat_type,
      canPost: channel.can_post_messages === true,
      flows: channelFlows,
      totals,
    };
  });

  const orphanFlows = flows.filter((flow) => !channelIds.has(flow.channel_id));
  if (orphanFlows.length) {
    const channelFlows = orphanFlows.map(buildFlow);
    const totals = { ...EMPTY_COUNTS };
    for (const flow of channelFlows) {
      for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += flow.counts[key];
    }
    cards.push({
      id: "orphan",
      title: "Без привязанного канала",
      username: null,
      chatId: "",
      chatType: "unknown",
      canPost: false,
      flows: channelFlows,
      totals,
    });
  }

  const totals = cards.reduce((acc, card) => {
      for (const key of Object.keys(acc) as (keyof typeof acc)[]) acc[key] += card.totals[key];
      return acc;
    }, { ...EMPTY_COUNTS });

  return NextResponse.json({
    channels: cards,
    totals: { ...totals, published: publishedCountResult.count ?? totals.published },
    generatedAt: new Date().toISOString(),
  });
}
