import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { loadBotSecret } from "@/lib/bot-replies/secrets";
import { telegramSendMessage } from "@/lib/bot-replies/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_STATUSES = ["draft", "queued", "paused", "running"];

async function context(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: NextResponse.json({ error: "Требуется авторизация." }, { status: 401 }) };
  let body: any;
  try { body = await request.json(); } catch { return { response: NextResponse.json({ error: "Некорректный JSON." }, { status: 400 }) }; }
  const organizationId = typeof body.organizationId === "string" ? body.organizationId : "";
  const broadcastId = typeof body.broadcastId === "string" ? body.broadcastId : "";
  if (!organizationId || !broadcastId) return { response: NextResponse.json({ error: "Не указаны organizationId или broadcastId." }, { status: 400 }) };
  const { data: membership, error } = await supabase.from("memberships").select("role")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (error || !membership || !["owner", "admin"].includes(membership.role)) {
    return { response: NextResponse.json({ error: "Недостаточно прав." }, { status: 403 }) };
  }
  return { supabase, user, organizationId, broadcastId, body };
}

export async function POST(request: Request) {
  const ctx = await context(request);
  if ("response" in ctx) return ctx.response;
  const { supabase, organizationId, broadcastId, body } = ctx;
  const service = createServiceClient();

  const { data: broadcast, error: bErr } = await service.from("broadcasts")
    .select("id,organization_id,kind,status,message_text,inline_buttons,delay_seconds,total_recipients,sent_count,failed_count,channel_id")
    .eq("id", broadcastId).eq("organization_id", organizationId).maybeSingle();
  if (bErr || !broadcast) return NextResponse.json({ error: "Рассылка не найдена." }, { status: 404 });
  if (broadcast.kind !== "dm_subscribers") return NextResponse.json({ error: "Этот вид рассылки пока не поддерживается исполнителем." }, { status: 422 });
  if (!ALLOWED_STATUSES.includes(broadcast.status)) return NextResponse.json({ error: "Рассылка не в состоянии запуска." }, { status: 409 });

  const delaySeconds = Math.max(0, Math.min(10, Number(broadcast.delay_seconds) || 0));
  const messageText = String(broadcast.message_text || "").trim();
  const inlineButtons = Array.isArray(broadcast.inline_buttons) ? broadcast.inline_buttons : [];
  const replyMarkup = inlineButtons.length
    ? { inline_keyboard: [inlineButtons.map((b: any) => ({ text: String(b?.text || ""), url: b?.url ? String(b.url) : undefined, callback_data: b?.callback_data ? String(b.callback_data) : undefined })) ] }
    : undefined;

  const startedAt = new Date().toISOString();
  await service.from("broadcasts").update({ status: "running", started_at: startedAt, updated_at: startedAt })
    .eq("id", broadcastId).eq("organization_id", organizationId);
  const { data: run } = await service.from("broadcast_runs").insert({
    broadcast_id: broadcastId, organization_id: organizationId, status: "running", started_at: startedAt,
  }).select("id").maybeSingle();
  const runId = run?.id;

  const { data: bots } = await service.from("bot_autoreplies")
    .select("id").eq("organization_id", organizationId);
  const botIds = (bots || []).map((b: any) => b.id);
  const tokenByBot = new Map<string, string>();
  for (const bid of botIds) {
    try {
      const secret = await loadBotSecret(bid, organizationId);
      if (secret?.token) tokenByBot.set(bid, secret.token);
    } catch { /* skip */ }
  }

  let usersQuery = service.from("bot_autoreply_users")
    .select("id,bot_id,telegram_chat_id,telegram_user_id")
    .eq("organization_id", organizationId);
  if (body.botId) usersQuery = usersQuery.eq("bot_id", body.botId);
  const { data: users } = await usersQuery;
  const subscribers = users || [];

  const chatToBot = new Map<string, string>();
  for (const u of subscribers) {
    const chat = String((u as any).telegram_chat_id);
    if (!chatToBot.has(chat)) chatToBot.set(chat, String((u as any).bot_id));
  }

  const recipientKeys = subscribers.map((u: any) => String(u.telegram_chat_id));
  const { data: existingRecs } = await service.from("broadcast_recipients")
    .select("recipient_key,status").eq("broadcast_id", broadcastId);
  const existingMap = new Map<string, string>();
  for (const r of existingRecs || []) existingMap.set(String((r as any).recipient_key), String((r as any).status));

  const toInsert: any[] = [];
  for (const key of recipientKeys) {
    if (!existingMap.has(key)) {
      toInsert.push({ broadcast_id: broadcastId, organization_id: organizationId, recipient_key: key, recipient_type: "telegram_user", status: "pending" });
    }
  }
  if (toInsert.length) {
    await service.from("broadcast_recipients").insert(toInsert);
  }

  const { data: allRecs } = await service.from("broadcast_recipients")
    .select("id,recipient_key,status").eq("broadcast_id", broadcastId);
  const recipients = allRecs || [];

  let sentCount = Number(broadcast.sent_count) || 0;
  let failedCount = Number(broadcast.failed_count) || 0;
  const total = recipients.length;
  await service.from("broadcasts").update({ total_recipients: total, updated_at: new Date().toISOString() })
    .eq("id", broadcastId).eq("organization_id", organizationId);

  const startTime = Date.now();
  const MAX_MS = 50000;

  for (const rec of recipients) {
    if (Date.now() - startTime > MAX_MS) break;
    const status = String((rec as any).status);
    if (status === "sent" || status === "skipped") continue;
    const recId = (rec as any).id;
    const chatId = String((rec as any).recipient_key);
    const botId = chatToBot.get(chatId);
    const token = botId ? tokenByBot.get(botId) : undefined;

    if (!token) {
      await service.from("broadcast_recipients").update({ status: "failed", error: "Нет токена бота для отправки." })
        .eq("id", recId);
      failedCount++;
      continue;
    }

    try {
      await telegramSendMessage(token, chatId, messageText, replyMarkup ? { reply_markup: replyMarkup } : {});
      await service.from("broadcast_recipients").update({ status: "sent", sent_at: new Date().toISOString() })
        .eq("id", recId);
      sentCount++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Ошибка отправки.";
      await service.from("broadcast_recipients").update({ status: "failed", error: msg.slice(0, 500) })
        .eq("id", recId);
      failedCount++;
    }

    if (delaySeconds > 0) {
      await new Promise((r) => setTimeout(r, delaySeconds * 1000));
    }
  }

  const finishedAt = new Date().toISOString();
  const { data: pendingLeft } = await service.from("broadcast_recipients")
    .select("id", { count: "exact", head: true }).eq("broadcast_id", broadcastId).eq("status", "pending");
  const hasPending = Array.isArray(pendingLeft) ? pendingLeft.length > 0 : false;

  const finalStatus = hasPending ? "paused" : "completed";
  await service.from("broadcasts").update({
    status: finalStatus, sent_count: sentCount, failed_count: failedCount,
    finished_at: hasPending ? null : finishedAt, updated_at: finishedAt,
  }).eq("id", broadcastId).eq("organization_id", organizationId);

  if (runId) {
    await service.from("broadcast_runs").update({
      status: finalStatus === "completed" ? "completed" : "paused",
      finished_at: hasPending ? null : finishedAt,
      error: null,
    }).eq("id", runId);
  }

  return NextResponse.json({
    ok: true, broadcastId, status: finalStatus, sent: sentCount, failed: failedCount,
    total, hasPending,
  });
}
