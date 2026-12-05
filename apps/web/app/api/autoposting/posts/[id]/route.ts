import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { decryptIntegrationSecret } from "@/lib/integrations/crypto";
import { channelSignature, chatProviderOrder, ensureChannelSignature, generateText, hostedChatProviders, rewriteSystemPrompt, type ChatProvider } from "@/lib/ai/generate";
import { buildPostReplyMarkup } from "@/lib/telegram/post-buttons";
import { MEDIA_CAPTION_LIMIT, parsePostMedia, planPublish } from "@/lib/autoposting/media";
import { readMediaFile } from "@/lib/autoposting/media-server";
import { maybeIllustrate } from "@/lib/autoposting/illustrate";
import { consumeModerationAction } from "@/lib/autoposting/moderation-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function access(request: Request, write = false) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: NextResponse.json({ error: "Требуется авторизация." }, { status: 401 }) };
  const organizationId = new URL(request.url).searchParams.get("organizationId") || "";
  if (!organizationId) return { response: NextResponse.json({ error: "Не указан organizationId." }, { status: 400 }) };
  const { data: membership, error } = await supabase.from("memberships").select("role")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (error || !membership || (write && !["owner", "admin"].includes(membership.role))) {
    return { response: NextResponse.json({ error: "Недостаточно прав для модерации публикаций." }, { status: 403 }) };
  }
  return { supabase, user, organizationId };
}

async function loadPost(ctx: { supabase: Awaited<ReturnType<typeof createClient>>; organizationId: string }, id: string) {
  const { data, error } = await ctx.supabase.from("autoposting_posts")
    .select("id,flow_id,content_item_id,status,original_text,draft_text,source_url,media,last_error")
    .eq("id", id).eq("organization_id", ctx.organizationId).maybeSingle();
  if (error || !data) return null;
  return data;
}

async function resolveSecret(supabase: Awaited<ReturnType<typeof createClient>>, organizationId: string, kind: ChatProvider) {
  const { data: integration } = await supabase.from("integrations")
    .select("id").eq("organization_id", organizationId).eq("kind", kind).eq("status", "connected").maybeSingle();
  if (!integration) return null;
  const { data: secret } = await supabase.from("integration_secrets")
    .select("nonce,ciphertext").eq("integration_id", integration.id).maybeSingle();
  if (!secret) return null;
  return decryptIntegrationSecret(secret.nonce, secret.ciphertext, organizationId, kind);
}

async function resolveProviders(supabase: Awaited<ReturnType<typeof createClient>>, organizationId: string) {
  const providers: { provider: ChatProvider; secret?: string }[] = [];
  for (const kind of chatProviderOrder) {
    if (!(hostedChatProviders as readonly string[]).includes(kind)) {
      providers.push({ provider: kind });
      continue;
    }
    try {
      const secret = await resolveSecret(supabase, organizationId, kind);
      if (secret) providers.push({ provider: kind, secret });
    } catch {
      continue;
    }
  }
  return providers;
}

async function generateWithFallback(
  providers: { provider: ChatProvider; secret?: string }[],
  systemPrompt: string,
  userText: string,
) {
  let lastError: unknown = new Error("Провайдеры недоступны.");
  for (const candidate of providers) {
    try {
      return await generateText({ provider: candidate.provider, secret: candidate.secret, systemPrompt, userText });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Провайдеры недоступны.");
}

async function sendTelegram(token: string, method: string, payload: Record<string, unknown>, files?: { field: string; filename: string; bytes: Buffer; mime: string }[]) {
  let lastError = "Telegram не принял публикацию.";
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let response: Response;
    if (files && files.length) {
      const form = new FormData();
      for (const [key, value] of Object.entries(payload)) {
        if (value == null) continue;
        form.append(key, typeof value === "string" ? value : JSON.stringify(value));
      }
      for (const file of files) {
        form.append(file.field, new Blob([new Uint8Array(file.bytes)], { type: file.mime }), file.filename);
      }
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        body: form,
        cache: "no-store",
        signal: AbortSignal.timeout(60000),
      });
    } else {
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
    }
    const result = await response.json() as Record<string, any>;
    if (response.ok && result.ok) return result;
    const retryAfter = Number(result?.parameters?.retry_after ?? 0);
    if ((response.status === 429 || result?.error_code === 429) && retryAfter > 0 && attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, (retryAfter + 0.5) * 1000));
      continue;
    }
    lastError = typeof result?.description === "string" ? result.description : lastError;
    break;
  }
  throw new Error(lastError);
}

function firstMessageId(result: Record<string, any>): string | null {
  const body = result?.result;
  if (Array.isArray(body) && body[0]?.message_id != null) return String(body[0].message_id);
  if (body?.message_id != null) return String(body.message_id);
  return null;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const ctx = await access(request, true);
  if ("response" in ctx) return ctx.response;
  const { id } = await context.params;
  let body: { action?: string; draftText?: string; publishNow?: boolean } = {};
  try { body = await request.json(); } catch { body = {}; }
  const action = body.action;
  const post = await loadPost(ctx, id);
  if (!post) return NextResponse.json({ error: "Черновик не найден." }, { status: 404 });
  if (action === "approve" || action === "publish" || action === "reject") {
    const limit = consumeModerationAction(ctx.organizationId, ctx.user.id);
    if (!limit.allowed) {
      return NextResponse.json({ error: limit.message }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
    }
  }
  const now = new Date().toISOString();

  if (action === "reject") {
    if (!["pending_review", "failed", "approved"].includes(post.status)) {
      return NextResponse.json({ error: "Этот черновик нельзя отклонить." }, { status: 409 });
    }
    const { error } = await ctx.supabase.from("autoposting_posts").update({
      status: "rejected", reviewed_by: ctx.user.id, reviewed_at: now, updated_at: now, last_error: null,
    }).eq("id", post.id).eq("organization_id", ctx.organizationId);
    if (error) return NextResponse.json({ error: "Не удалось отклонить черновик." }, { status: 500 });
    return NextResponse.json({ ok: true, status: "rejected" });
  }

  if (action === "rewrite") {
    if (!["pending_review", "failed"].includes(post.status)) {
      return NextResponse.json({ error: "Этот черновик нельзя переписать." }, { status: 409 });
    }
    const { data: flow } = await ctx.supabase.from("autoposting_flows")
      .select("ai_prompt,prompt_id,generate_image,channel_id").eq("id", post.flow_id).eq("organization_id", ctx.organizationId).maybeSingle();
    if (!flow) return NextResponse.json({ error: "Поток не найден." }, { status: 404 });
    try {
      let promptText = flow.ai_prompt || "";
      if (flow.prompt_id) {
        const { data: saved } = await ctx.supabase.from("user_prompts")
          .select("prompt_text").eq("id", flow.prompt_id).eq("organization_id", ctx.organizationId).maybeSingle();
        if (saved?.prompt_text) promptText = saved.prompt_text;
      }
      const { data: channel } = flow.channel_id
        ? await ctx.supabase.from("telegram_channels").select("title,username")
            .eq("id", flow.channel_id).eq("organization_id", ctx.organizationId).maybeSingle()
        : { data: null };
      const signature = channelSignature(channel);
      const generated = await generateWithFallback(
        await resolveProviders(ctx.supabase, ctx.organizationId),
        rewriteSystemPrompt(promptText, signature),
        post.original_text || "[Публикация без текста]",
      );
      const draftText = ensureChannelSignature(generated.text, signature);
      let media = parsePostMedia(post.media);
      if (flow.generate_image) {
        const openaiSecret = await resolveSecret(ctx.supabase, ctx.organizationId, "openai");
        media = await maybeIllustrate({
          generateImage: true,
          openaiSecret,
          draftText,
          contentItemId: post.content_item_id,
          media,
        });
      }
      const { error } = await ctx.supabase.from("autoposting_posts").update({
        draft_text: draftText, provider: generated.provider, model: generated.model,
        media, status: "pending_review", last_error: null, updated_at: now,
      }).eq("id", post.id).eq("organization_id", ctx.organizationId);
      if (error) return NextResponse.json({ error: "Не удалось сохранить новый текст." }, { status: 500 });
      return NextResponse.json({
        ok: true,
        status: "pending_review",
        draftText,
        provider: generated.provider,
        model: generated.model,
        illustration: media.illustration || null,
      });
    } catch (error) {
      const status = typeof error === "object" && error && "status" in error ? Number((error as { status?: number }).status) || 502 : 502;
      const message = error instanceof Error ? error.message : "Не удалось переписать текст.";
      return NextResponse.json({ error: message }, { status });
    }
  }

  if (action === "approve") {
    if (!["pending_review", "failed"].includes(post.status)) {
      return NextResponse.json({ error: "Этот черновик нельзя поставить в очередь." }, { status: 409 });
    }
    const { data: flow } = await ctx.supabase.from("autoposting_flows")
      .select("auto_publish_enabled").eq("id", post.flow_id).eq("organization_id", ctx.organizationId).maybeSingle();
    if (!flow?.auto_publish_enabled) {
      return NextResponse.json({ error: "Очередь автопубликации для этого потока выключена. Используйте «Опубликовать»." }, { status: 409 });
    }
    const draftText = typeof body.draftText === "string" && body.draftText.trim()
      ? body.draftText.trim().slice(0, 4096)
      : (post.draft_text || "").trim();
    const { error } = await ctx.supabase.from("autoposting_posts").update({
      status: "approved", draft_text: draftText, reviewed_by: ctx.user.id, reviewed_at: now, updated_at: now, last_error: null,
    }).eq("id", post.id).eq("organization_id", ctx.organizationId);
    if (error) return NextResponse.json({ error: "Не удалось поставить черновик в очередь." }, { status: 500 });
    return NextResponse.json({ ok: true, status: "approved" });
  }

  if (action === "publish") {
    if (!["pending_review", "failed", "approved"].includes(post.status)) {
      return NextResponse.json({ error: "Этот черновик уже обработан." }, { status: 409 });
    }
    const draftText = typeof body.draftText === "string" && body.draftText.trim()
      ? body.draftText.trim().slice(0, 4096)
      : (post.draft_text || "").trim();
    const preparedMedia = parsePostMedia(post.media);
    if (!draftText && preparedMedia.items.length === 0) return NextResponse.json({ error: "Пустой текст нельзя опубликовать." }, { status: 422 });
    const { data: flow } = await ctx.supabase.from("autoposting_flows")
      .select("id,channel_id,moderation_enabled,post_buttons,auto_publish_enabled")
      .eq("id", post.flow_id).eq("organization_id", ctx.organizationId).maybeSingle();
    if (!flow) return NextResponse.json({ error: "Поток не найден." }, { status: 404 });
    // With the queue on, "Опубликовать" enqueues instead of sending immediately, so the channel
    // keeps its schedule. An already-queued post ("Опубликовать сейчас") or an explicit
    // publishNow still goes out right away.
    if (flow.auto_publish_enabled === true && post.status !== "approved" && body.publishNow !== true) {
      const { error: queueError } = await ctx.supabase.from("autoposting_posts").update({
        status: "approved", draft_text: draftText, reviewed_by: ctx.user.id, reviewed_at: now, updated_at: now, last_error: null,
      }).eq("id", post.id).eq("organization_id", ctx.organizationId);
      if (queueError) return NextResponse.json({ error: "Не удалось поставить черновик в очередь." }, { status: 500 });
      return NextResponse.json({ ok: true, status: "approved", queued: true });
    }
    const { data: channel } = await ctx.supabase.from("telegram_channels")
      .select("id,chat_id,integration_id,can_post_messages,username")
      .eq("id", flow.channel_id).eq("organization_id", ctx.organizationId).maybeSingle();
    if (!channel?.can_post_messages || !channel.chat_id) {
      return NextResponse.json({ error: "Канал публикации не подтверждён или бот не имеет права постить." }, { status: 409 });
    }
    const { data: stored, error: secretError } = await ctx.supabase.from("integration_secrets")
      .select("nonce,ciphertext").eq("integration_id", channel.integration_id).maybeSingle();
    if (secretError || !stored) return NextResponse.json({ error: "Не найден Telegram credential бота." }, { status: 409 });
    let token: string;
    try { token = decryptIntegrationSecret(stored.nonce, stored.ciphertext, ctx.organizationId, "telegram"); }
    catch { return NextResponse.json({ error: "Не удалось расшифровать Telegram credential." }, { status: 500 }); }
    const replyMarkup = buildPostReplyMarkup(flow.post_buttons, { source_url: post.source_url });
    const media = preparedMedia;
    const steps = planPublish(draftText, media, Boolean(replyMarkup));
    const { data: activeClaim } = await ctx.supabase.from("autoposting_posts")
      .select("id").eq("organization_id", ctx.organizationId).eq("flow_id", post.flow_id)
      .eq("status", "publishing").limit(1).maybeSingle();
    if (activeClaim && activeClaim.id !== post.id) {
      return NextResponse.json({ error: "Another publication in this flow is still unresolved." }, { status: 409 });
    }
    const { data: claim, error: claimError } = await ctx.supabase.from("autoposting_posts")
      .update({ status: "publishing", publishing_started_at: now, last_error: null, updated_at: now })
      .eq("id", post.id).eq("organization_id", ctx.organizationId).eq("status", post.status)
      .select("id").maybeSingle();
    if (claimError) return NextResponse.json({ error: "Could not reserve publication." }, { status: 500 });
    if (!claim) return NextResponse.json({ error: "Publication is already being processed." }, { status: 409 });
    try {
      let messageId: string | null = null;
      for (const step of steps) {
        if (step.method === "sendMessage") {
          const payload: Record<string, unknown> = { chat_id: channel.chat_id, text: draftText || " ", disable_web_page_preview: true };
          if (step.buttons && replyMarkup) payload.reply_markup = replyMarkup;
          const result = await sendTelegram(token, "sendMessage", payload);
          if (!messageId) messageId = firstMessageId(result);
          continue;
        }
        if (step.method === "sendMediaGroup") {
          // Telegram cloud Bot API limits each multipart request to 50 MB.
          // Keep headroom for multipart boundaries and send oversized albums in ordered batches.
          const maxBatchBytes = 45 * 1024 * 1024;
          const batches: typeof media.items[] = [];
          let batch: typeof media.items = [];
          let batchBytes = 0;
          for (const item of media.items) {
            const nextBytes = Number(item.bytes) || 0;
            if (batch.length && (batch.length >= 10 || batchBytes + nextBytes > maxBatchBytes)) {
              batches.push(batch);
              batch = [];
              batchBytes = 0;
            }
            batch.push(item);
            batchBytes += nextBytes;
          }
          if (batch.length) batches.push(batch);
          // The album caption belongs to the first item of the first batch only.
          let albumCaption = step.caption ? draftText.slice(0, MEDIA_CAPTION_LIMIT) : "";
          for (const batchItems of batches) {
            if (batchItems.length === 1) {
              const item = batchItems[0];
              const file = readMediaFile(item.relpath);
              if (!file) throw new Error(`Не удалось прочитать медиафайл: ${item.relpath}`);
              const field = item.kind === "video" ? "video" : "photo";
              const payload: Record<string, unknown> = { chat_id: channel.chat_id };
              if (albumCaption) { payload.caption = albumCaption; albumCaption = ""; }
              const result = await sendTelegram(token, item.kind === "video" ? "sendVideo" : "sendPhoto",
                payload, [{ field, filename: item.relpath.split("/").pop() || field, bytes: file.bytes, mime: item.mime }]);
              if (!messageId) messageId = firstMessageId(result);
              continue;
            }
            const files: { field: string; filename: string; bytes: Buffer; mime: string }[] = [];
            const group: Record<string, unknown>[] = [];
            for (const [i, item] of batchItems.entries()) {
              const file = readMediaFile(item.relpath);
              if (!file) throw new Error(`Не удалось прочитать медиафайл: ${item.relpath}`);
              const field = `file${i}`;
              files.push({ field, filename: item.relpath.split("/").pop() || `${field}`, bytes: file.bytes, mime: item.mime });
              const entry: Record<string, unknown> = { type: item.kind === "video" ? "video" : "photo", media: `attach://${field}` };
              if (i === 0 && albumCaption) { entry.caption = albumCaption; albumCaption = ""; }
              group.push(entry);
            }
            const result = await sendTelegram(token, "sendMediaGroup", { chat_id: channel.chat_id, media: group }, files);
            if (!messageId) messageId = firstMessageId(result);
          }
          continue;
        }
        const item = media.items[0];
        const file = item ? readMediaFile(item.relpath) : null;
        if (!file || !item) throw new Error("Не удалось прочитать медиафайл.");
        const field = step.method === "sendVideo" ? "video" : "photo";
        const payload: Record<string, unknown> = { chat_id: channel.chat_id };
        if (step.caption && draftText) payload.caption = draftText.slice(0, MEDIA_CAPTION_LIMIT);
        if (step.buttons && replyMarkup) payload.reply_markup = replyMarkup;
        const result = await sendTelegram(token, step.method, payload, [{ field, filename: item.relpath.split("/").pop() || field, bytes: file.bytes, mime: item.mime }]);
        if (!messageId) messageId = firstMessageId(result);
      }
      const { error } = await ctx.supabase.from("autoposting_posts").update({
        status: "published",
        publishing_started_at: null,
        draft_text: draftText,
        published_message_id: messageId,
        published_chat_id: channel.chat_id,
        published_at: now,
        reviewed_by: ctx.user.id,
        reviewed_at: now,
        last_error: null,
        updated_at: now,
      }).eq("id", post.id).eq("organization_id", ctx.organizationId).eq("status", "publishing");
      if (error) return NextResponse.json({ error: "Пост отправлен, но не удалось обновить статус черновика." }, { status: 500 });
      return NextResponse.json({ ok: true, status: "published", messageId });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : "Ошибка публикации в Telegram.";
      await ctx.supabase.from("autoposting_posts").update({
        last_error: message, draft_text: draftText, updated_at: now,
      }).eq("id", post.id).eq("organization_id", ctx.organizationId).eq("status", "publishing");
      return NextResponse.json({ error: message }, { status: 502 });
    }
  }

  return NextResponse.json({ error: "Неизвестное действие." }, { status: 400 });
}
