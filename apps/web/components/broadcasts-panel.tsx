"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, Megaphone, Plus, RefreshCw, Trash2 } from "lucide-react";

const KINDS = [
  { value: "dm_subscribers", label: "В ЛС по базе подписчиков" },
  { value: "chat_groups", label: "По чатам/группам" },
  { value: "inviting", label: "Инвайтинг" },
  { value: "neuro_commenting", label: "Нейрокомментинг" },
  { value: "reactions", label: "Реакции (эмодзи)" },
  { value: "story_views", label: "Просмотры сторис" },
  { value: "voice_listens", label: "Прослушивания голосовых" },
  { value: "geo", label: "Геолокация" },
  { value: "audience_parse", label: "Парсинг аудитории" },
  { value: "chat_join", label: "Вступления в чаты" },
  { value: "test_send", label: "Тестовая отправка себе" },
  { value: "own_stories", label: "Свои сторис" },
  { value: "prepared_messages", label: "Подготовленные сообщения" },
  { value: "private_groups", label: "Приватные (закрытые группы)" },
  { value: "direct_no_base", label: "Прямые (без базы)" },
  { value: "bot_repost", label: "Репост через бота (inline)" },
  { value: "by_username", label: "По username / по аккаунтам" },
];

type Broadcast = { id: string; name: string; kind: string; status: string; total_recipients: number; sent_count: number; failed_count: number; created_at: string };

export default function BroadcastsPanel() {
  const [org, setOrg] = useState("");
  const [items, setItems] = useState<Broadcast[]>([]);
  const [kind, setKind] = useState(KINDS[0].value);
  const [name, setName] = useState("");
  const [messageText, setMessageText] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (organizationId: string) => {
    const r = await fetch(`/api/broadcasts?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Не удалось загрузить рассылки.");
    setItems(d.broadcasts || []);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetch("/api/bootstrap", { method: "POST", cache: "no-store" });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Не удалось определить рабочее пространство.");
        if (!alive) return;
        setOrg(d.organizationId);
        await load(d.organizationId);
      } catch (e) { if (alive) setError(e instanceof Error ? e.message : "Ошибка загрузки."); }
    })();
    return () => { alive = false; };
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const r = await fetch(`/api/broadcasts?organizationId=${encodeURIComponent(org)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, kind, messageText }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось сохранить рассылку.");
      setName(""); setMessageText(""); setShowForm(false);
      setNotice("Рассылка сохранена как черновик.");
      await load(org);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка сохранения."); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!confirm("Удалить этот черновик рассылки?")) return;
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/broadcasts?organizationId=${encodeURIComponent(org)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось удалить черновик.");
      await load(org);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка удаления."); }
    finally { setBusy(false); }
  }

  async function setStatus(id: string, status: string) {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/broadcasts?organizationId=${encodeURIComponent(org)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось обновить статус.");
      await load(org);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка обновления."); }
    finally { setBusy(false); }
  }

  async function runBroadcast(id: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const r = await fetch(`/api/broadcasts/run`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId: org, broadcastId: id }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось запустить рассылку.");
      setNotice(`Рассылка: отправлено ${d.sent || 0}, ошибок ${d.failed || 0}. Статус: ${d.status}.`);
      await load(org);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка запуска."); }
    finally { setBusy(false); }
  }

  return <section className="panel">
    <div className="panel-head">
      <div><h2>Рассылки (17 видов)</h2><p>Управление рассылками через Telegram user-аккаунты. Черновики и запуск.</p></div>
      <button className="primary" onClick={() => setShowForm(v => !v)}><Plus size={15}/> Новая рассылка</button>
    </div>
    {error && <div className="integration-alert error"><AlertCircle size={16}/><span>{error}</span></div>}
    {notice && <div className="integration-alert success"><CheckCircle2 size={16}/><span>{notice}</span></div>}
    {showForm && <form className="integration-connect-form autoposting-form" onSubmit={create} style={{marginTop:18}}>
      <label>Название<input value={name} onChange={e=>setName(e.target.value)} maxLength={120} placeholder="Например: Рассылка по базе" required/></label>
      <label>Вид рассылки<select value={kind} onChange={e=>setKind(e.target.value)}>
        {KINDS.map(k=><option key={k.value} value={k.value}>{k.label}</option>)}
      </select></label>
      <label>Текст сообщения<textarea value={messageText} onChange={e=>setMessageText(e.target.value)} rows={6} maxLength={4096} placeholder="Текст рассылки…"/></label>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <button className="primary" type="submit" disabled={busy || !name.trim()}>{busy ? <><LoaderCircle className="spin" size={14}/> Сохраняем…</> : "Сохранить черновик"}</button>
        <button className="secondary" type="button" onClick={()=>setShowForm(false)}>Отмена</button>
      </div>
    </form>}
    <div className="panel-head" style={{marginTop:22}}><div><h2>Список рассылок</h2><p>{items.length} записей</p></div><button className="secondary" onClick={()=>load(org)} disabled={busy || !org}><RefreshCw size={14}/> Обновить</button></div>
    {!items.length ? <div className="activity-empty">Рассылок пока нет. Создайте первую.</div> : <div className="autoposting-flow-list">{items.map(b=><article className="autoposting-flow" key={b.id}>
      <div className="autoposting-flow-head"><div><b>{b.name}</b><small>{KINDS.find(k=>k.value===b.kind)?.label || b.kind} · {new Date(b.created_at).toLocaleString("ru-RU")}</small></div><span className="pill warning">{b.status}</span></div>
      <div className="autoposting-flow-meta">Отправлено: {b.sent_count}/{b.total_recipients} · Ошибок: {b.failed_count}</div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}>
        {b.status === "draft" && <button className="secondary" onClick={()=>setStatus(b.id,"queued")} disabled={busy}>В очередь</button>}
        {(b.status === "queued" || b.status === "paused" || b.status === "draft") && <button className="primary" onClick={()=>runBroadcast(b.id)} disabled={busy}>Запустить</button>}
        {b.status === "queued" && <button className="secondary" onClick={()=>setStatus(b.id,"paused")} disabled={busy}>Пауза</button>}
        {(b.status === "draft" || b.status === "queued") && <button className="secondary" onClick={()=>remove(b.id)} disabled={busy}><Trash2 size={14}/> Удалить</button>}
      </div>
    </article>)}</div>}
  </section>;
}
