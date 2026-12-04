"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, ClipboardCheck, LoaderCircle, Megaphone, RefreshCw, Send, Users } from "lucide-react";

type QueueCounts = { pending_review: number; approved: number; publishing: number; failed: number; published: number };

type QueueFlow = {
  id: string;
  name: string;
  scheduleMode: "interval" | "slots";
  intervalMinutes: number;
  slots: string[];
  timezone: string;
  autoPublish: boolean;
  moderation: boolean;
  lastPublishedAt: string | null;
  counts: QueueCounts;
  next: { id: string; status: string; preview: string; createdAt: string }[];
  lastFailed: { id: string; error: string; createdAt: string } | null;
};

type QueueChannel = {
  id: string;
  title: string;
  username: string | null;
  chatId: string;
  chatType: string;
  canPost: boolean;
  flows: QueueFlow[];
  totals: QueueCounts;
};

const STATUS_LABEL: Record<string, string> = {
  pending_review: "Ожидает проверки",
  approved: "В очереди",
  publishing: "Отправляется",
  failed: "Ошибка",
  published: "Опубликовано",
};

function formatDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ru-RU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function scheduleLabel(flow: QueueFlow) {
  if (!flow.autoPublish) return "Автопубликация выключена";
  if (flow.scheduleMode === "slots" && flow.slots.length) {
    return `Слоты ${flow.slots.slice(0, 4).join(", ")}${flow.slots.length > 4 ? "…" : ""} · ${flow.timezone}`;
  }
  const minutes = Math.max(5, flow.intervalMinutes);
  const human = minutes % 60 === 0 ? `${minutes / 60} ч` : `${minutes} мин`;
  return `Случайный пост, пауза от ${human} · ${flow.timezone}`;
}

export default function PublicationQueuePanel() {
  const [organizationId, setOrganizationId] = useState("");
  const [channels, setChannels] = useState<QueueChannel[]>([]);
  const [publishedTotal, setPublishedTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (org: string) => {
    const response = await fetch(`/api/autoposting/queue?organizationId=${encodeURIComponent(org)}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось загрузить очередь публикаций.");
    setChannels((data.channels || []) as QueueChannel[]);
    setPublishedTotal(Number(data.totals?.published) || 0);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch("/api/bootstrap", { method: "POST", cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Не удалось определить рабочее пространство.");
        if (!active) return;
        setOrganizationId(data.organizationId);
        await load(data.organizationId);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Ошибка загрузки очереди.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [load]);

  useEffect(() => {
    if (!organizationId) return;
    const timer = setInterval(() => { load(organizationId).catch(() => {}); }, 60000);
    return () => clearInterval(timer);
  }, [organizationId, load]);

  async function refresh() {
    if (!organizationId) return;
    setRefreshing(true); setError("");
    try { await load(organizationId); }
    catch (e) { setError(e instanceof Error ? e.message : "Ошибка обновления очереди."); }
    finally { setRefreshing(false); }
  }

  if (loading) return <section className="panel integration-loading"><LoaderCircle className="spin" size={20}/> Загрузка очереди публикаций…</section>;

  const totals = channels.reduce(
    (acc, channel) => {
      for (const key of Object.keys(acc) as (keyof QueueCounts)[]) acc[key] += channel.totals[key];
      return acc;
    },
    { pending_review: 0, approved: 0, publishing: 0, failed: 0, published: 0 } as QueueCounts,
  );

  return <section className="panel settings-panel">
    <div className="settings-panel-head">
      <span className="settings-icon"><ClipboardCheck/></span>
      <div><h2>Очередь публикаций</h2><p>Карточки каналов: что ждёт проверки, что стоит в очереди автопубликации. Следующий пост выбирается случайно, минимальный интервал — 5 минут.</p></div>
      <button className="secondary" style={{ marginLeft: "auto" }} disabled={refreshing || !organizationId} onClick={refresh}>
        <RefreshCw size={14} className={refreshing ? "spin" : undefined}/> Обновить
      </button>
    </div>

    {error && <div className="integration-alert error"><AlertCircle size={16}/><span>{error}</span></div>}

    <div className="queue-stats">
      <div className="queue-stat"><b>{totals.pending_review}</b><small>Ожидают проверки</small></div>
      <div className="queue-stat"><b>{totals.approved}</b><small>В очереди</small></div>
      <div className="queue-stat"><b>{totals.publishing}</b><small>Отправляется</small></div>
      <div className="queue-stat"><b>{totals.failed}</b><small>Ошибки</small></div>
      <div className="queue-stat"><b>{publishedTotal}</b><small>Опубликовано</small></div>
    </div>

    {channels.length === 0
      ? <div className="activity-empty">Каналы пока не подключены — добавьте бота-администратора и канал в блоке выше.</div>
      : <div className="queue-grid" style={{ marginTop: 16 }}>{channels.map(channel => <article className="queue-card" key={channel.id}>
          <div className="queue-card-head">
            <div className="flow-symbol" style={{ flexShrink: 0 }}>{channel.chatType === "channel" ? <Megaphone size={17}/> : <Users size={17}/>}</div>
            <div>
              <b>{channel.title}</b>
              <small>{channel.username ? `@${channel.username} · ` : ""}{channel.chatId || "нет chat_id"} · {channel.chatType === "channel" ? "канал" : "группа"}</small>
            </div>
            <span className={channel.canPost ? "pill success" : "pill warning"}>{channel.canPost ? "Можно публиковать" : "Нет права публикации"}</span>
          </div>

          <div className="queue-stats">
            <div className="queue-stat"><b>{channel.totals.pending_review}</b><small>Проверка</small></div>
            <div className="queue-stat"><b>{channel.totals.approved}</b><small>В очереди</small></div>
            <div className="queue-stat"><b>{channel.totals.publishing}</b><small>Отправляется</small></div>
            <div className="queue-stat"><b>{channel.totals.failed}</b><small>Ошибки</small></div>
          </div>

          {channel.flows.length === 0
            ? <div className="queue-empty">Нет потоков автопостинга для этого канала. Создайте поток в разделе «AI Автопостинг».</div>
            : channel.flows.map(flow => <div className="queue-flow" key={flow.id}>
                <div className="queue-flow-head">
                  <b>{flow.name}</b>
                  <small>{scheduleLabel(flow)}</small>
                  <span className="pill muted">{flow.moderation ? "Модерация вкл." : "Авто-одобрение"}</span>
                </div>
                {flow.next.length === 0
                  ? <div className="queue-empty">В очереди автопубликации пусто{flow.counts.pending_review ? ` · ${flow.counts.pending_review} ждут проверки` : ""}.</div>
                  : flow.next.map(post => <div className="queue-post" key={post.id}>
                      <span className="pill muted">{STATUS_LABEL[post.status] || post.status}</span>
                      <span>{post.preview}</span>
                      <time>{formatDate(post.createdAt)}</time>
                    </div>)}
                {flow.lastFailed && <div className="queue-post"><span className="pill warning">Ошибка</span><span>{flow.lastFailed.error}</span><time>{formatDate(flow.lastFailed.createdAt)}</time></div>}
                {flow.lastPublishedAt && <div className="queue-post"><CheckCircle2 size={13} style={{ color: "#75d9b5", marginTop: 1 }}/><span>Последняя публикация: {formatDate(flow.lastPublishedAt)}</span></div>}
              </div>)}
        </article>)}</div>}

    <div className="queue-foot">
      <a className="secondary-button" href="/?section=moderation" style={{ display: "inline-flex", alignItems: "center", gap: 7, textDecoration: "none" }}><ClipboardCheck size={14}/> Открыть модерацию</a>
      <a className="secondary-button" href="/?section=autoposting" style={{ display: "inline-flex", alignItems: "center", gap: 7, textDecoration: "none" }}><Send size={14}/> Настроить автопостинг</a>
      <small>Очередь обновляется автоматически раз в минуту. Посты отправляет autoposting-worker по расписанию потока: случайный одобренный пост, но не чаще одного раза в 5 минут.</small>
    </div>
  </section>;
}
