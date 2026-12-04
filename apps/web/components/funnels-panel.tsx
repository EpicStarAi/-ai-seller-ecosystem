"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, GitBranch, LoaderCircle, Plus, RefreshCw, Trash2 } from "lucide-react";

type Funnel = { id: string; name: string; slug: string; status: string; voice_enabled: boolean; created_at: string };
type Step = { id: string; position: number; title: string; message_text: string; delay_seconds: number };

export default function FunnelsPanel() {
  const [org, setOrg] = useState("");
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [steps, setSteps] = useState<Step[]>([]);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [stepTitle, setStepTitle] = useState("");
  const [stepText, setStepText] = useState("");
  const [stepDelay, setStepDelay] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (organizationId: string) => {
    const r = await fetch(`/api/funnels?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Не удалось загрузить воронки.");
    setFunnels(d.funnels || []);
  }, []);

  const loadSteps = useCallback(async (organizationId: string, funnelId: string) => {
    const r = await fetch(`/api/funnels?organizationId=${encodeURIComponent(organizationId)}&funnelId=${encodeURIComponent(funnelId)}`, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Не удалось загрузить шаги.");
    setSteps(d.steps || []);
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

  useEffect(() => {
    if (org && selected) loadSteps(org, selected).catch(e => setError(e instanceof Error ? e.message : "Ошибка загрузки шагов."));
  }, [org, selected, loadSteps]);

  async function createFunnel(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const r = await fetch(`/api/funnels?organizationId=${encodeURIComponent(org)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, aiPrompt, voiceEnabled }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось сохранить воронку.");
      setName(""); setSlug(""); setAiPrompt(""); setVoiceEnabled(false); setShowForm(false);
      setNotice("Воронка сохранена как черновик.");
      await load(org);
      setSelected(d.funnel.id);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка сохранения."); }
    finally { setBusy(false); }
  }

  async function addStep(e: React.FormEvent) {
    e.preventDefault(); if (!selected) return;
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/funnels/steps?organizationId=${encodeURIComponent(org)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ funnelId: selected, title: stepTitle, messageText: stepText, delaySeconds: stepDelay, position: steps.length }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось добавить шаг.");
      setStepTitle(""); setStepText(""); setStepDelay(0);
      await loadSteps(org, selected);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка добавления шага."); }
    finally { setBusy(false); }
  }

  async function removeFunnel(id: string) {
    if (!confirm("Удалить воронку и все шаги?")) return;
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/funnels?organizationId=${encodeURIComponent(org)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось удалить воронку.");
      if (selected === id) { setSelected(""); setSteps([]); }
      await load(org);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка удаления."); }
    finally { setBusy(false); }
  }

  async function removeStep(id: string) {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/funnels/steps?organizationId=${encodeURIComponent(org)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось удалить шаг.");
      if (selected) await loadSteps(org, selected);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка удаления."); }
    finally { setBusy(false); }
  }

  async function setStatus(id: string, status: string) {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/funnels?organizationId=${encodeURIComponent(org)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Не удалось обновить статус.");
      await load(org);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка обновления."); }
    finally { setBusy(false); }
  }

  return <section className="panel">
    <div className="panel-head">
      <div><h2>Автоворонки (Отклик AI)</h2><p>Шаги, capture-формы, AI-лендинги, broadcast по подписчикам, голос.</p></div>
      <button className="primary" onClick={() => setShowForm(v => !v)}><Plus size={15}/> Новая воронка</button>
    </div>
    {error && <div className="integration-alert error"><AlertCircle size={16}/><span>{error}</span></div>}
    {notice && <div className="integration-alert success"><CheckCircle2 size={16}/><span>{notice}</span></div>}
    {showForm && <form className="integration-connect-form autoposting-form" onSubmit={createFunnel} style={{marginTop:18}}>
      <label>Название<input value={name} onChange={e=>setName(e.target.value)} maxLength={120} placeholder="Например: Воронка прогрева" required/></label>
      <label>Slug (URL)<input value={slug} onChange={e=>setSlug(e.target.value)} maxLength={64} placeholder="warmup-funnel" required/></label>
      <label>AI-промпт для генерации шагов (опционально)<textarea value={aiPrompt} onChange={e=>setAiPrompt(e.target.value)} rows={4} maxLength={4000} placeholder="Опиши продукт и целевую аудиторию — AI сгенерирует шаги."/></label>
      <label style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" checked={voiceEnabled} onChange={e=>setVoiceEnabled(e.target.checked)}/> Голосовые сообщения (ElevenLabs)</label>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <button className="primary" type="submit" disabled={busy || !name.trim() || !slug.trim()}>{busy ? <><LoaderCircle className="spin" size={14}/> Сохраняем…</> : "Сохранить воронку"}</button>
        <button className="secondary" type="button" onClick={()=>setShowForm(false)}>Отмена</button>
      </div>
    </form>}
    <div className="panel-head" style={{marginTop:22}}><div><h2>Список воронок</h2><p>{funnels.length} записей</p></div><button className="secondary" onClick={()=>load(org)} disabled={busy || !org}><RefreshCw size={14}/> Обновить</button></div>
    {!funnels.length ? <div className="activity-empty">Воронок пока нет. Создайте первую.</div> : <div className="autoposting-flow-list">{funnels.map(f=><article className="autoposting-flow" key={f.id}>
      <div className="autoposting-flow-head"><div><b>{f.name}</b><small>/{f.slug} · {new Date(f.created_at).toLocaleString("ru-RU")}</small></div><span className="pill warning">{f.status}</span></div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}>
        <button className="secondary" onClick={()=>setSelected(f.id)} disabled={busy}>Шаги</button>
        {f.status === "draft" && <button className="secondary" onClick={()=>setStatus(f.id,"active")} disabled={busy}>Активировать</button>}
        <button className="secondary" onClick={()=>removeFunnel(f.id)} disabled={busy}><Trash2 size={14}/> Удалить</button>
      </div>
    </article>)}</div>}
    {selected && <div style={{marginTop:24}}>
      <h3 style={{marginBottom:8}}>Шаги воронки</h3>
      {!steps.length ? <div className="activity-empty">Шагов пока нет. Добавьте первый.</div> : <div className="autoposting-flow-list">{steps.map(s=><article className="autoposting-flow" key={s.id}>
        <div className="autoposting-flow-head"><div><b>{s.title || `Шаг ${s.position+1}`}</b><small>задержка {s.delay_seconds}с</small></div></div>
        <div className="autoposting-flow-meta" style={{whiteSpace:"pre-wrap"}}>{s.message_text}</div>
        <button className="secondary" onClick={()=>removeStep(s.id)} disabled={busy} style={{marginTop:8}}><Trash2 size={14}/> Удалить шаг</button>
      </article>)}</div>}
      <form className="integration-connect-form autoposting-form" onSubmit={addStep} style={{marginTop:18}}>
        <label>Заголовок шага<input value={stepTitle} onChange={e=>setStepTitle(e.target.value)} maxLength={200} placeholder="Шаг 1"/></label>
        <label>Текст сообщения<textarea value={stepText} onChange={e=>setStepText(e.target.value)} rows={4} maxLength={4096} placeholder="Текст шага…"/></label>
        <label>Задержка (сек)<input type="number" min={0} max={86400} value={stepDelay} onChange={e=>setStepDelay(Number(e.target.value)||0)}/></label>
        <button className="primary" type="submit" disabled={busy || !selected}>{busy ? <><LoaderCircle className="spin" size={14}/> Добавляем…</> : "Добавить шаг"}</button>
      </form>
    </div>}
  </section>;
}
