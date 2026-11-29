import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Требуется авторизация." }, { status: 401 });

  const url = new URL(request.url);
  const requestedOrg = url.searchParams.get("organizationId") || "";
  let organizationId = requestedOrg;
  if (!organizationId) {
    const { data: m } = await supabase.from("memberships").select("organization_id").eq("user_id", user.id).limit(1).maybeSingle();
    organizationId = m?.organization_id || "";
  }
  if (!organizationId) return NextResponse.json({ error: "Рабочее пространство не найдено." }, { status: 409 });

  const { data: membership } = await supabase.from("memberships").select("role").eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (!membership) return NextResponse.json({ error: "Нет доступа к рабочему пространству." }, { status: 403 });

  const { data: org } = await supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle();
  const organizationName = org?.name || "Personal Workspace";

  const [integrationsRes, channelsRes, agentsRes, contactsRes, flowsRes, donorsRes, funnelsRes] = await Promise.all([
    supabase.from("integrations").select("kind,status").eq("organization_id", organizationId),
    supabase.from("telegram_channels").select("title,username,chat_type,bot_status,can_post_messages").eq("organization_id", organizationId),
    supabase.from("agents").select("id,name,status,agent_versions(version,definition,created_at)").eq("organization_id", organizationId),
    supabase.from("contacts").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
    supabase.from("autoposting_flows").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
    supabase.from("autoposting_donors").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
    supabase.from("funnels").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
  ]);

  const integrations = (integrationsRes.data || []).map((i: any) => ({ kind: i.kind, status: i.status }));
  const telegramChannels = (channelsRes.data || []).map((c: any) => ({
    title: c.title, username: c.username, chatType: c.chat_type, botStatus: c.bot_status, canPost: c.can_post_messages,
  }));

  const agents = (agentsRes.data || []).map((a: any) => {
    const versions = [...(a.agent_versions || [])].sort((x: any, y: any) => (y.version || 0) - (x.version || 0));
    const def = versions[0]?.definition || {};
    return { name: a.name, role: def.role, provider: def.provider, model: def.model, category: def.category, status: a.status };
  });

  const contactsCount = contactsRes.count ?? 0;
  const autopostingFlows = flowsRes.count ?? 0;
  const donors = donorsRes.count ?? 0;
  const funnels = funnelsRes.count ?? 0;

  const lines: string[] = [];
  lines.push("Рабочее пространство: " + organizationName + " (" + organizationId + ").");
  lines.push("Подключённые интеграции (status connected): " + (integrations.filter(i => i.status === "connected").map(i => i.kind).join(", ") || "нет") + ".");
  lines.push("Все интеграции: " + (integrations.map(i => i.kind + "=" + i.status).join(", ") || "нет") + ".");
  lines.push("Telegram-каналы/чаты (" + telegramChannels.length + "): " + (telegramChannels.map(c => c.title + (c.username ? " @" + c.username : "") + " [" + (c.chatType || "?") + ", bot " + (c.botStatus || "?") + (c.canPost ? ", can post" : "") + "]").join("; ") || "нет") + ".");
  lines.push("AI-агенты (" + agents.length + "): " + (agents.map(a => a.name + " (" + (a.role || "без роли") + ", " + (a.provider || "?") + ", " + (a.category || "общий") + ")").join("; ") || "нет") + ".");
  lines.push("CRM контакты: " + contactsCount + ". Автопостинг-потоки: " + autopostingFlows + ". Доноры: " + donors + ". Воронки: " + funnels + ".");
  lines.push("Разделы приложения: Обзор, Telegram Workspace (боты/каналы/группы, очередь публикаций), Donor Manager (доноры, intake, Firecrawl), AI Автопостинг, Модерация, Промпты, Воронки (сценарии + автоворонки AI), Рассылки (17 видов), Кампании, CRM, Автоответы, Трафик, TIKTOK/INSTAGRAM/YOUTUBE/FACEBOOK/PINTEREST/GMAIL Workspace (платформенные рабочие пространства), AI (Assistant + Agent Studio), Инструменты, Интеграции, Настройки аккаунта.");

  const text = lines.join("\n");

  return NextResponse.json({ organizationId, organizationName, integrations, telegramChannels, agents, contactsCount, autopostingFlows, donors, funnels, text });
}
