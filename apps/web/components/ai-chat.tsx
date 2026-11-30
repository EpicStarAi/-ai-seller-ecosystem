"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { LoaderCircle, Send, Sparkles, Trash2 } from "lucide-react";

type Provider = "ollama" | "openai" | "anthropic" | "gemini" | "openrouter" | "deepseek" | "mistral" | "groq";
type Message = { role: "user" | "assistant"; content: string };
type Agent = { id: string; name: string; definition: { role?: string; instructions?: string; category?: string } };

const providerLabels: Record<Provider, string> = {
  ollama: "Ollama Qwen",
  openai: "OpenAI · GPT",
  anthropic: "Claude",
  gemini: "Gemini",
  openrouter: "OpenRouter",
  deepseek: "DeepSeek",
  mistral: "Mistral",
  groq: "Groq",
};

const APP_IDENTITY = `Ты — встроенный AI-ассистент приложения «AI Seller Ecosystem» (Personal Edition). Приложение — рабочее пространство продавца/маркетолога: Telegram-каналы и боты, доноры контента, AI-автопостинг, модерация, воронки, рассылки, кампании, CRM, автоответы, трафик. Ты «универсальный солдат»: знаешь все разделы и процессы приложения, видишь реальные подключения (интеграции, Telegram-каналы/чаты, AI-агенты, контакты, потоки, доноры, воронки) из контекста ниже. Правила ответа:
- Отвечай на русском, простым и дружелюбным языком, шаг за шагом (нумерованные шаги).
- Если пользователь просит «что подключено / какие каналы / боты / юзерагенты / доноры» — перечисли их из контекста, без токенов и секретов.
- Если проблема — объясни причину и дай конкретные шаги по устранению (где в приложении, какой раздел, что нажать).
- Не выдумывай данные, которых нет в контексте; если данных нет — скажи, что нужно подключить/создать.
- Никогда не раскрывай токены, ключи, пароли, секреты, .env.
- Если задача требует изменения данных (публикация, удаление, отправка) — опиши, что нужно сделать, и предложи подтвердить действие.`;

export default function AIChat({ section }: { section?: string }) {
  const [provider, setProvider] = useState<Provider>("ollama");
  const [organizationId, setOrganizationId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [model, setModel] = useState("");
  const [contextText, setContextText] = useState("");
  const [contextLoaded, setContextLoaded] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentId, setAgentId] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/bootstrap", { method: "POST", cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Не удалось загрузить рабочее пространство.");
        if (active) setOrganizationId(data.organizationId);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Ошибка инициализации.");
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    fetch(`/api/ai/context?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Не удалось загрузить контекст приложения.");
        if (active) { setContextText(typeof data.text === "string" ? data.text : ""); setContextLoaded(true); }
      })
      .catch(() => { if (active) setContextLoaded(false); });
    return () => { active = false; };
  }, [organizationId]);

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    fetch("/api/agents", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (active && response.ok) setAgents(Array.isArray(data.agents) ? data.agents : []);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [organizationId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    const text = input.trim();
    if (!text || !organizationId || busy) return;
    const next: Message[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setBusy(true);
    setError("");
    try {
      const agent = agents.find((item) => item.id === agentId);
      const agentPart = agent
        ? `Тебя выполняет агент «${agent.name}»${agent.definition.role ? ` (роль: ${agent.definition.role})` : ""}. ${agent.definition.instructions || ""}`
        : "";
      const systemPrompt = [APP_IDENTITY, agentPart, section ? `Текущий раздел приложения: ${section}.` : "", contextText ? `Контекст рабочего пространства:\n${contextText}` : ""].filter(Boolean).join("\n\n");
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, organizationId, messages: next.slice(-20), systemPrompt }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Не удалось получить ответ.");
      setModel(data.model ?? "");
      setMessages([...next, { role: "assistant", content: data.answer }]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Ошибка AI Gateway.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel chat-panel">
    <div className="panel-head">
      <div><h2>AI Assistant</h2><p>Единый чат через серверный AI Gateway. API-ключи остаются на сервере.{contextLoaded ? " Контекст приложения загружен." : ""}</p></div>
      <select value={provider} disabled={busy} onChange={(event) => { setProvider(event.target.value as Provider); setModel(""); }}>
        <option value="ollama">Локальная модель · Ollama (Qwen 3.5 9B)</option>
        <option value="openai">OpenAI · GPT</option>
        <option value="anthropic">Claude</option>
        <option value="gemini">Gemini</option>
        <option value="openrouter">OpenRouter</option>
        <option value="deepseek">DeepSeek</option>
        <option value="mistral">Mistral</option>
        <option value="groq">Groq</option>
      </select>
    </div>
    <div ref={listRef} className="chat-log" style={{ maxHeight: 320, overflowY: "auto" }}>
      {messages.length === 0 && <p className="muted">Спросите, что подключено, какие каналы/боты/доноры, или попросите помочь с проблемой.</p>}
      {messages.map((m, i) => <div key={i} className={`chat-msg ${m.role}`}><b>{m.role === "user" ? "Вы" : "Ассистент"}</b><p>{m.content}</p></div>)}
      {busy && <div className="chat-msg assistant"><b>Ассистент</b><p>Думаю…</p></div>}
    </div>
    {error && <p role="alert" style={{ color: "#e58b8b" }}>{error}</p>}
    {model && <small className="muted">Модель: {model}</small>}
    {agents.filter((item) => item.definition.category === section).length > 0 && <label style={{ display: "block", marginTop: 8 }}>Агент раздела
      <select value={agentId} disabled={busy} onChange={(event) => setAgentId(event.target.value)}>
        <option value="">Универсальный ассистент</option>
        {agents.filter((item) => item.definition.category === section).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>}
    <form onSubmit={sendMessage} className="chat-form" style={{ display: "flex", gap: 8, marginTop: 8 }}>
      <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Вопрос или задача…" disabled={busy} style={{ flex: 1 }} />
      <button type="submit" disabled={busy || !input.trim()}><Send size={16}/></button>
      <button type="button" onClick={() => setMessages([])} title="Очистить"><Trash2 size={16}/></button>
    </form>
  </section>;
}
