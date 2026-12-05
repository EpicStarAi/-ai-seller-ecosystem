"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, Plus, RefreshCw, Trash2, RadioTower, ShieldAlert } from "lucide-react";

type Channel = { id: string; title: string; username: string | null; chat_id: string; can_post_messages: boolean };
type Flow = { id: string; name: string; channel_id: string; source_type: string };
type Donor = { id: string; chat_id: string; username: string | null; title: string; access_status: string; bot_can_receive_posts: boolean; last_checked_at: string | null };

const LAST_CHANNEL_KEY = "donorManager.lastChannelId";
const DEFAULT_FLOW_PROMPT = "Кратко перескажи материал источника: сохрани факты и смысл, убери рекламу, повторы и ссылки на сторонние каналы.";

const telegramFlowFor = (flows: Flow[], channelId: string) =>
  flows.find((f) => f.channel_id === channelId && f.source_type === "telegram_channels");

export default function DonorManagerPanel() {
  const [organizationId, setOrganizationId] = useState("");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [flows, setFlows] = useState<Flow[]>([]);
  const [channelId, setChannelId] = useState("");
  const [flowId, setFlowId] = useState("");
  const [donors, setDonors] = useState<Donor[]>([]);
  const [chat, setChat] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadDonors = useCallback(async (org: string, flow: string) => {
    if (!flow) { setDonors([]); return; }
    const response = await fetch(`/api/autoposting/donors?organizationId=${encodeURIComponent(org)}&flowId=${encodeURIComponent(flow)}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось загрузить доноров.");
    setDonors(data.donors || []);
  }, []);

  const selectChannel = useCallback(async (org: string, allFlows: Flow[], id: string) => {
    setChannelId(id);
    setError(""); setNotice("");
    try { window.localStorage.setItem(LAST_CHANNEL_KEY, id); } catch { /* localStorage may be unavailable */ }
    const flow = telegramFlowFor(allFlows, id);
    setFlowId(flow?.id ?? "");
    if (!flow) { setDonors([]); return; }
    try { await loadDonors(org, flow.id); }
    catch (e) { setError(e instanceof Error ? e.message : "Ошибка загрузки."); }
  }, [loadDonors]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const response = await fetch("/api/bootstrap", { method: "POST", cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Не удалось определить рабочее пространство.");
        const org = String(data.organizationId);
        const [channelsResponse, flowsResponse] = await Promise.all([
          fetch(`/api/telegram/channels?organizationId=${encodeURIComponent(org)}`, { cache: "no-store" }),
          fetch(`/api/autoposting/flows?organizationId=${encodeURIComponent(org)}`, { cache: "no-store" }),
        ]);
        const channelsData = await channelsResponse.json();
        const flowsData = await flowsResponse.json();
        if (!channelsResponse.ok) throw new Error(channelsData.error || "Не удалось загрузить каналы.");
        if (!flowsResponse.ok) throw new Error(flowsData.error || "Не удалось загрузить потоки.");
        if (!alive) return;
        const channelList: Channel[] = channelsData.channels || [];
        const flowList: Flow[] = flowsData.flows || [];
        setOrganizationId(org);
        setChannels(channelList);
        setFlows(flowList);
        let remembered = "";
        try { remembered = window.localStorage.getItem(LAST_CHANNEL_KEY) || ""; } catch { remembered = ""; }
        const initial = channelList.find((c) => c.id === remembered)
          ?? channelList.find((c) => telegramFlowFor(flowList, c.id))
          ?? channelList[0];
        if (initial) await selectChannel(org, flowList, initial.id);
      } catch (e) { if (alive) setError(e instanceof Error ? e.message : "Ошибка загрузки."); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [selectChannel]);

  const selectedChannel = useMemo(() => channels.find((c) => c.id === channelId), [channels, channelId]);
  const selectedFlow = useMemo(() => flows.find((f) => f.id === flowId) ?? telegramFlowFor(flows, channelId), [flows, flowId, channelId]);

  async function createFlow(channel: Channel) {
    const response = await fetch("/api/autoposting/flows", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationId, name: channel.title, channelId: channel.id,
        sourceType: "telegram_channels", aiPrompt: DEFAULT_FLOW_PROMPT,
        scheduleMode: "interval", intervalMinutes: 60,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось создать Telegram-поток.");
    const flow: Flow = {
      id: String(data.flow.id), name: String(data.flow.name ?? channel.title),
      channel_id: channel.id, source_type: "telegram_channels",
    };
    setFlows((current) => [flow, ...current]);
    setFlowId(flow.id);
    await loadDonors(organizationId, flow.id);
    return flow;
  }

  async function add(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      let targetFlowId = selectedFlow?.id ?? "";
      if (!targetFlowId) {
        if (!selectedChannel) throw new Error("Выберите канал.");
        const created = await createFlow(selectedChannel);
        targetFlowId = created.id;
      }
      const response = await fetch(`/api/autoposting/donors?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ flowId: targetFlowId, chat }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось добавить источник.");
      setChat(""); await loadDonors(organizationId, targetFlowId); setNotice(data.message || "Источник добавлен.");
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка добавления."); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!flowId) return;
    if (!window.confirm("Удалить этот источник из канала?")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/autoposting/donors?organizationId=${encodeURIComponent(organizationId)}&flowId=${encodeURIComponent(flowId)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Не удалось удалить источник."); }
      await loadDonors(organizationId, flowId); setNotice("Источник удалён.");
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка удаления."); }
    finally { setBusy(false); }
  }

  if (loading) return <section className="panel integration-loading"><LoaderCircle className="spin" size={20}/> Загрузка Donor Manager…</section>;
  return <div className="autoposting-layout">
    <section className="panel">
      <div className="panel-head"><div><h2>Donor Manager</h2><p>Реестр Telegram-каналов — источников контента для выбранного канала.</p></div><span className="pill warning">MVP</span></div>
      {error && <div className="integration-alert error"><AlertCircle size={16}/><span>{error}</span></div>}
      {notice && <div className="integration-alert success"><CheckCircle2 size={16}/><span>{notice}</span></div>}
      {channels.length === 0 ? <div className="activity-empty">Подключённых Telegram-каналов пока нет. Добавьте канал в разделе Telegram Workspace.</div> :
        <>
          <div className="autoposting-form">
            <label>Канал
              <select value={channelId} onChange={(e) => { void selectChannel(organizationId, flows, e.target.value); }}>
                {channels.map((c) => <option key={c.id} value={c.id}>{c.title}{c.username ? " · @" + c.username : ""}</option>)}
              </select>
              <small>Список содержит все каналы, добавленные в Telegram Workspace.{selectedFlow ? ` Поток канала: «${selectedFlow.name}».` : " Для канала будет создан отдельный Telegram-поток при добавлении первого донора."}</small>
            </label>
          </div>
          <form className="integration-connect-form autoposting-form" onSubmit={add}>
            <label>Telegram-канал-донор
              <input value={chat} onChange={(e) => setChat(e.target.value)} placeholder="@channel_name, https://t.me/channel_name или -1001234567890" required/>
              <small>Можно указать @username, публичную ссылку t.me или числовой Telegram Chat ID (например, -1001234567890). Этот канал-источник будет читаться для выбранного канала «{selectedChannel?.title ?? "—"}».</small>
            </label>
            <button className="primary" type="submit" disabled={busy || !chat.trim() || !channelId}>{busy ? <><LoaderCircle className="spin" size={14}/> Проверяем…</> : <><Plus size={14}/> Проверить и добавить источник</>}</button>
          </form>
        </>}
    </section>
    <section className="panel">
      <div className="panel-head"><div><h2>Источники канала</h2><p>{donors.length} добавленных каналов{selectedChannel ? ` · ${selectedChannel.title}` : ""}</p></div><button className="secondary" onClick={() => { void loadDonors(organizationId, flowId); }} disabled={busy || !flowId}><RefreshCw size={14}/> Обновить</button></div>
      {!channelId ? <div className="activity-empty">Выберите канал.</div> : !flowId ? <div className="activity-empty"><RadioTower size={20}/> У канала «{selectedChannel?.title ?? "—"}» ещё нет Telegram-потока. Добавьте первый канал-донор — поток создастся автоматически.</div> : donors.length === 0 ? <div className="activity-empty"><RadioTower size={20}/> Добавьте первый канал-донор.</div> :
        <div className="autoposting-flow-list">{donors.map(d => <article className="autoposting-flow" key={d.id}>
          <div className="autoposting-flow-head"><div><b>{d.title}</b><small>{d.username ? "@" + d.username : d.chat_id}</small></div><span className="pill success">Сохранён</span></div>
          <div className="autoposting-flow-meta">Канал сохранён. Мониторинг публикаций идёт через пользовательский аккаунт Telegram, а не через бота. Для публичных каналов добавлять бота администратором не нужно.</div>
          <div className="autoposting-flow-actions"><button className="text-button danger" onClick={() => remove(d.id)} disabled={busy}><Trash2 size={13}/> Удалить</button></div>
        </article>)}</div>}
      <div className="integration-alert"><ShieldAlert size={16}/><span>Публикации читает пользовательский аккаунт Telegram, подключённый к слушателю. Для публичных каналов добавлять бота администратором не нужно.</span></div>
    </section>
  </div>;
}
