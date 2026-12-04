"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, Plus, RefreshCw, Trash2, RadioTower, ShieldAlert } from "lucide-react";

type Flow = { id: string; name: string; source_type: string; status: string };
type Donor = { id: string; chat_id: string; username: string | null; title: string; access_status: string; bot_can_receive_posts: boolean; last_checked_at: string | null };

const LAST_FLOW_KEY = "donorManager.lastFlowId";
const SOURCE_LABELS: Record<string, string> = {
  telegram_channels: "Telegram-каналы",
  web_search: "Поиск по интернету",
};
const sourceLabel = (sourceType: string) => SOURCE_LABELS[sourceType] ?? sourceType;

export default function DonorManagerPanel() {
  const [organizationId, setOrganizationId] = useState("");
  const [flows, setFlows] = useState<Flow[]>([]);
  const [flowId, setFlowId] = useState("");
  const [donors, setDonors] = useState<Donor[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [chat, setChat] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadCounts = useCallback(async (org: string) => {
    const response = await fetch(`/api/autoposting/donors?organizationId=${encodeURIComponent(org)}&counts=1`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось загрузить источники.");
    const next: Record<string, number> = {};
    for (const [key, value] of Object.entries(data.counts || {})) next[key] = Number(value) || 0;
    setCounts(next);
    return next;
  }, []);

  const loadDonors = useCallback(async (org: string, flow: string) => {
    if (!flow) { setDonors([]); return; }
    const response = await fetch(`/api/autoposting/donors?organizationId=${encodeURIComponent(org)}&flowId=${encodeURIComponent(flow)}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось загрузить доноров.");
    setDonors(data.donors || []);
  }, []);

  const rememberFlow = useCallback((id: string) => {
    try { window.localStorage.setItem(LAST_FLOW_KEY, id); } catch { /* localStorage may be unavailable */ }
  }, []);

  const selectFlow = useCallback(async (org: string, id: string) => {
    setFlowId(id);
    rememberFlow(id);
    setError("");
    setNotice("");
    try { await loadDonors(org, id); }
    catch (e) { setError(e instanceof Error ? e.message : "Ошибка загрузки."); }
  }, [loadDonors, rememberFlow]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const response = await fetch("/api/bootstrap", { method: "POST", cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Не удалось определить рабочее пространство.");
        const flowResponse = await fetch(`/api/autoposting/flows?organizationId=${encodeURIComponent(data.organizationId)}`, { cache: "no-store" });
        const flowData = await flowResponse.json();
        if (!flowResponse.ok) throw new Error(flowData.error || "Не удалось загрузить потоки.");
        if (!alive) return;
        const allFlows: Flow[] = flowData.flows || [];
        setOrganizationId(data.organizationId);
        setFlows(allFlows);
        await loadCounts(data.organizationId);
        if (!alive) return;
        let remembered = "";
        try { remembered = window.localStorage.getItem(LAST_FLOW_KEY) || ""; } catch { remembered = ""; }
        const initial = allFlows.find((f) => f.id === remembered)
          ?? allFlows.find((f) => f.source_type === "telegram_channels")
          ?? allFlows[0];
        if (initial) {
          setFlowId(initial.id);
          rememberFlow(initial.id);
          await loadDonors(data.organizationId, initial.id);
        }
      } catch (e) { if (alive) setError(e instanceof Error ? e.message : "Ошибка загрузки."); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [loadCounts, loadDonors, rememberFlow]);

  const selectedFlow = flows.find((f) => f.id === flowId);
  const isTelegramFlow = selectedFlow?.source_type === "telegram_channels";

  const otherFlows = useMemo(
    () => flows
      .filter((f) => f.id !== flowId && (counts[f.id] ?? 0) > 0)
      .map((f) => ({ name: f.name, count: counts[f.id] ?? 0 })),
    [flows, flowId, counts],
  );
  const otherTotal = otherFlows.reduce((sum, f) => sum + f.count, 0);
  const otherSummary = otherFlows.map((f) => `«${f.name}» — ${f.count}`).join(", ");

  async function add(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/autoposting/donors?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ flowId, chat }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось добавить источник.");
      setChat(""); await loadDonors(organizationId, flowId); await loadCounts(organizationId); setNotice(data.message || "Источник добавлен.");
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка добавления."); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!window.confirm("Удалить этот источник из потока?")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/autoposting/donors?organizationId=${encodeURIComponent(organizationId)}&flowId=${encodeURIComponent(flowId)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Не удалось удалить источник."); }
      await loadDonors(organizationId, flowId); await loadCounts(organizationId); setNotice("Источник удалён.");
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка удаления."); }
    finally { setBusy(false); }
  }

  if (loading) return <section className="panel integration-loading"><LoaderCircle className="spin" size={20}/> Загрузка Donor Manager…</section>;
  return <div className="autoposting-layout">
    <section className="panel">
      <div className="panel-head"><div><h2>Donor Manager</h2><p>Реестр Telegram-каналов — источников контента для выбранного потока.</p></div><span className="pill warning">MVP</span></div>
      {error && <div className="integration-alert error"><AlertCircle size={16}/><span>{error}</span></div>}
      {notice && <div className="integration-alert success"><CheckCircle2 size={16}/><span>{notice}</span></div>}
      {flows.length === 0 ? <div className="activity-empty">Потоков пока нет. Создайте поток в разделе AI Автопостинг.</div> :
        <>
          <div className="autoposting-form">
            <label>Поток автопостинга
              <select value={flowId} onChange={(e) => { void selectFlow(organizationId, e.target.value); }}>
                {flows.map(f => <option key={f.id} value={f.id}>{f.name} · {sourceLabel(f.source_type)}</option>)}
              </select>
              {selectedFlow && <small>Источник потока: {sourceLabel(selectedFlow.source_type)}.</small>}
            </label>
          </div>
          {!isTelegramFlow ? <div className="activity-empty">У этого потока источник «{selectedFlow ? sourceLabel(selectedFlow.source_type) : "—"}». Каналы-доноры задаются только для потоков с источником «Telegram-каналы» — выберите такой поток в списке выше.</div> :
            <form className="integration-connect-form autoposting-form" onSubmit={add}>
              <label>Telegram-канал-донор
                <input value={chat} onChange={e => setChat(e.target.value)} placeholder="@channel_name, https://t.me/channel_name или -1001234567890" required/>
                <small>Можно указать @username, публичную ссылку t.me или числовой Telegram Chat ID (например, -1001234567890). Мониторинг идёт через пользовательский аккаунт Telegram; для публичных каналов добавлять бота администратором не нужно.</small>
              </label>
              <button className="primary" type="submit" disabled={busy || !chat.trim()}>{busy ? <><LoaderCircle className="spin" size={14}/> Проверяем…</> : <><Plus size={14}/> Проверить и добавить источник</>}</button>
            </form>}
        </>
      }
    </section>
    <section className="panel">
      <div className="panel-head"><div><h2>Источники потока</h2><p>{donors.length} добавленных каналов</p></div><button className="secondary" onClick={() => { void loadDonors(organizationId, flowId); void loadCounts(organizationId); }} disabled={busy || !flowId}><RefreshCw size={14}/> Обновить</button></div>
      {!flowId ? <div className="activity-empty">Выберите поток.</div> : donors.length === 0 ? <div className="activity-empty"><RadioTower size={20}/> {otherTotal > 0
        ? <span>В этом потоке пока нет источников. В других потоках — {otherTotal}: {otherSummary}.</span>
        : <span>Добавьте первый канал-донор.</span>}</div> :
        <div className="autoposting-flow-list">{donors.map(d => <article className="autoposting-flow" key={d.id}>
          <div className="autoposting-flow-head"><div><b>{d.title}</b><small>{d.username ? "@" + d.username : d.chat_id}</small></div><span className="pill success">Сохранён</span></div>
          <div className="autoposting-flow-meta">Канал сохранён. Мониторинг публикаций идёт через пользовательский аккаунт Telegram, а не через бота. Для публичных каналов добавлять бота администратором не нужно.</div>
          <div className="autoposting-flow-actions"><button className="text-button danger" onClick={() => remove(d.id)} disabled={busy}><Trash2 size={13}/> Удалить</button></div>
        </article>)}</div>}
      <div className="integration-alert"><ShieldAlert size={16}/><span>Публикации читает пользовательский аккаунт Telegram, подключённый к слушателю. Для публичных каналов добавлять бота администратором не нужно.</span></div>
    </section>
  </div>;
}
