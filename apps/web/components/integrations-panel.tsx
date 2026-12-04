"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, CircleAlert, CreditCard, LoaderCircle, Mail, MessageCircle, PlugZap, RefreshCw, ShieldCheck, Sparkles, Trash2, X, type LucideIcon } from "lucide-react";

type Provider = "openai" | "anthropic" | "gemini" | "openrouter" | "deepseek" | "mistral" | "groq" | "stripe" | "sendgrid";
type Integration = {
  id: string;
  kind: Provider | "telegram";
  label: string | null;
  status: string;
  external_account_id: string | null;
  metadata: Record<string, unknown> | null;
  last_tested_at: string | null;
};
type ProviderMeta = { id: Provider; name: string; description: string; placeholder: string; help: string };
type ProviderGroup = { id: string; title: string; hint: string; icon: LucideIcon; items: ProviderMeta[] };

const groups: ProviderGroup[] = [
  {
    id: "ai",
    title: "AI-модели",
    hint: "Ключи к моделям для генерации текста, воронок и ответов ассистента.",
    icon: Sparkles,
    items: [
      { id: "openai", name: "OpenAI API · GPT", description: "Доступ к моделям OpenAI через API.", placeholder: "sk-...", help: "API key из platform.openai.com." },
      { id: "anthropic", name: "Anthropic Claude", description: "Claude через Anthropic API.", placeholder: "sk-ant-...", help: "API key из Anthropic Console." },
      { id: "gemini", name: "Google Gemini", description: "Доступ к моделям Gemini API.", placeholder: "AIza...", help: "API key из Google AI Studio." },
      { id: "openrouter", name: "OpenRouter", description: "Один ключ к десяткам моделей разных вендоров.", placeholder: "sk-or-v1-...", help: "Ключ из openrouter.ai/keys." },
      { id: "deepseek", name: "DeepSeek", description: "Недорогие модели DeepSeek для массовых задач.", placeholder: "sk-...", help: "Ключ из platform.deepseek.com." },
      { id: "mistral", name: "Mistral AI", description: "Модели Mistral через La Plateforme.", placeholder: "...", help: "Ключ из console.mistral.ai." },
      { id: "groq", name: "Groq Cloud", description: "Быстрый инференс открытых моделей.", placeholder: "gsk_...", help: "Ключ из console.groq.com/keys." },
    ],
  },
  {
    id: "payments",
    title: "Платежи",
    hint: "Приём оплат и учёт выручки в воронках продаж.",
    icon: CreditCard,
    items: [
      { id: "stripe", name: "Stripe", description: "Платежи, подписки и баланс аккаунта.", placeholder: "sk_live_... или rk_live_...", help: "Secret key или restricted key из dashboard.stripe.com/apikeys. Ключ проверяется запросом баланса." },
    ],
  },
  {
    id: "email",
    title: "Почта и рассылки",
    hint: "Транзакционные письма и рассылки по базе контактов.",
    icon: Mail,
    items: [
      { id: "sendgrid", name: "SendGrid", description: "Транзакционная и массовая почта.", placeholder: "SG....", help: "API key из app.sendgrid.com/settings/api_keys." },
    ],
  },
];

const providers: ProviderMeta[] = groups.flatMap(group => group.items);
const providerById = (id: string) => providers.find(provider => provider.id === id);

export default function IntegrationsPanel({ onOpenTelegramWorkspace }: { onOpenTelegramWorkspace?: () => void }) {
  const [organizationId, setOrganizationId] = useState("");
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Provider | null>(null);
  const [secret, setSecret] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tgToken, setTgToken] = useState("");
  const [tgLabel, setTgLabel] = useState("");
  const [tgBusy, setTgBusy] = useState(false);

  const refresh = useCallback(async (orgId: string) => {
    const response = await fetch(`/api/integrations?organizationId=${encodeURIComponent(orgId)}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Не удалось загрузить интеграции.");
    setIntegrations(result.integrations ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const bootstrap = await fetch("/api/bootstrap", { method: "POST", cache: "no-store" });
        const data = await bootstrap.json();
        if (!bootstrap.ok) throw new Error(data.error ?? "Не удалось инициализировать рабочее пространство.");
        if (!active) return;
        setOrganizationId(data.organizationId);
        await refresh(data.organizationId);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Ошибка загрузки.");
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [refresh]);

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!selected || !secret.trim() || !organizationId) return;
    setBusy("connect"); setError(""); setNotice("");
    try {
      const response = await fetch("/api/integrations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: selected, secret: secret.trim(), label: label.trim(), organizationId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Не удалось подключить провайдера.");
      setSecret(""); setLabel(""); setSelected(null);
      await refresh(organizationId);
      setNotice("Подключение проверено и сохранено.");
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка подключения."); }
    finally { setBusy(null); }
  }

  async function connectTelegram(event: FormEvent) {
    event.preventDefault();
    const token = tgToken.trim();
    if (!token || !organizationId) return;
    setTgBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/integrations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "telegram", secret: token, label: tgLabel.trim(), organizationId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Не удалось подключить Telegram-бота.");
      setTgToken(""); setTgLabel("");
      await refresh(organizationId);
      setNotice("Telegram-бот подключён и проверен.");
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка подключения Telegram."); }
    finally { setTgBusy(false); }
  }

  async function test(item: Integration) {
    setBusy(item.id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/integrations/${item.kind}/test?organizationId=${encodeURIComponent(organizationId)}&integrationId=${encodeURIComponent(item.id)}`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Проверка не прошла.");
      await refresh(organizationId);
      setNotice(`${item.label || providerById(item.kind)?.name}: соединение работает.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка проверки."); await refresh(organizationId).catch(() => undefined); }
    finally { setBusy(null); }
  }

  async function disconnect(item: Integration) {
    if (!window.confirm(`Отключить «${item.label || item.kind}»?`)) return;
    setBusy(item.id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/integrations/${item.kind}?organizationId=${encodeURIComponent(organizationId)}&integrationId=${encodeURIComponent(item.id)}`, { method: "DELETE" });
      if (!response.ok) { const result = await response.json(); throw new Error(result.error ?? "Не удалось отключить интеграцию."); }
      await refresh(organizationId); setNotice("Интеграция отключена.");
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка отключения."); }
    finally { setBusy(null); }
  }

  if (loading) return <section className="panel integration-loading"><LoaderCircle className="spin" size={22}/> Загрузка интеграций…</section>;

  const aiIntegrations = integrations.filter(item => item.kind !== "telegram");
  const telegramBots = integrations.filter(item => item.kind === "telegram").length;
  const connectedCount = aiIntegrations.filter(item => item.status === "connected").length;
  const renderItem = (item: Integration) => <article className="integration-card" key={item.id}>
    <div className="integration-mark"><PlugZap size={20}/></div>
    <b>{item.label || providerById(item.kind)?.name || item.kind}</b>
    <span className={item.status === "connected" ? "pill success" : item.status === "error" ? "pill warning" : "pill muted"}>{item.status === "connected" ? "Подключено" : item.status === "error" ? "Ошибка" : item.status}</span>
    {item.last_tested_at && <small>Проверено: {new Date(item.last_tested_at).toLocaleString("ru-RU")}</small>}
    <div className="integration-actions">
      <button className="secondary" disabled={!!busy} onClick={() => test(item)}>{busy === item.id ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>} Проверить</button>
      <button className="text-button danger" disabled={!!busy} onClick={() => disconnect(item)}><Trash2 size={14}/> Отключить</button>
    </div>
  </article>;

  const renderGroup = (group: ProviderGroup) => {
    const Icon = group.icon;
    const connected = aiIntegrations.filter(item => group.items.some(provider => provider.id === item.kind)).length;
    return <div className="integration-group" key={group.id}>
      <div className="panel-head" style={{ marginTop: 24 }}>
        <div>
          <h3><Icon size={16}/> {group.title}</h3>
          <p>{group.hint}</p>
        </div>
        <span className="pill muted">{connected} из {group.items.length}</span>
      </div>
      <div className="integration-grid">
        {group.items.map(provider => {
          const item = aiIntegrations.find(entry => entry.kind === provider.id);
          return item ? renderItem(item) : <article className="integration-card" key={provider.id}>
            <div className="integration-mark"><PlugZap size={20}/></div><b>{provider.name}</b><p>{provider.description}</p>
            <button className="secondary" disabled={!!busy} onClick={() => { setSelected(provider.id); setSecret(""); setLabel(""); setError(""); }}>Подключить</button>
          </article>;
        })}
      </div>
    </div>;
  };

  return <section className="panel">
    <div className="panel-head">
      <div><h2>Подключения сервисов</h2><p>AI-провайдеры рабочего пространства. Telegram-боты, каналы и группы настраиваются в разделе Telegram Workspace.</p></div>
      <span className="pill muted">{connectedCount} из {providers.length} подключений</span>
    </div>
    {error && <div className="integration-alert error"><CircleAlert size={16}/><span>{error}</span><button onClick={() => setError("")} aria-label="Закрыть"><X size={14}/></button></div>}
    {notice && <div className="integration-alert success"><Check size={16}/><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Закрыть"><X size={14}/></button></div>}
    {selected && <form className="integration-connect-form" onSubmit={connect}>
      <div className="panel-head"><div><h3>Подключить {providerById(selected)?.name}</h3><p>{providerById(selected)?.help}</p></div>
        <button type="button" className="text-button" onClick={() => { setSelected(null); setSecret(""); }}><X size={16}/> Закрыть</button>
      </div>
      <label>API key<input type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="new-password" spellCheck={false} required placeholder={providerById(selected)?.placeholder}/></label>
      <label>Название подключения<input value={label} onChange={e => setLabel(e.target.value)} maxLength={120} placeholder="Основной аккаунт"/></label>
      <div className="integration-security"><ShieldCheck size={16}/> Credential передаётся только серверному API и хранится зашифрованным. Не отправляйте токен в чат.</div>
      <button className="primary" type="submit" disabled={!secret.trim() || !!busy}>{busy === "connect" ? <><LoaderCircle className="spin" size={15}/> Проверяем…</> : "Проверить и подключить"}</button>
    </form>}
    <div className="panel-head" style={{ marginTop: 24 }}><div><h3>Основной стек сервисов</h3><p>Сервисы, к которым можно подключиться из рабочего пространства: ключ проверяется запросом к API сервиса и хранится зашифрованным.</p></div></div>
    {groups.map(renderGroup)}
    <div className="panel-head" style={{ marginTop: 24 }}><div><h3>Telegram-боты</h3><p>{telegramBots > 0 ? `${telegramBots} ботов уже подключено. ` : ""}Подключение токена из BotFather здесь; каналы, группы и очередь — в Telegram Workspace.</p></div></div>
    <form className="integration-connect-form" onSubmit={connectTelegram} style={{ marginBottom: 16 }}>
      <div className="panel-head"><div><h3>Подключить Telegram-бота</h3><p>Создайте бота у @BotFather и вставьте токен (123456789:AA…).</p></div></div>
      <label>Токен бота<input type="password" value={tgToken} onChange={e => setTgToken(e.target.value)} autoComplete="new-password" spellCheck={false} required placeholder="123456789:AA…"/></label>
      <label>Название (необязательно)<input value={tgLabel} onChange={e => setTgLabel(e.target.value)} maxLength={120} placeholder="@my_bot или «Бот продаж»"/></label>
      <div className="integration-security"><ShieldCheck size={16}/> Токен передаётся только серверному API и хранится зашифрованным.</div>
      <button className="primary" type="submit" disabled={!tgToken.trim() || tgBusy}>{tgBusy ? <><LoaderCircle className="spin" size={15}/> Проверяем…</> : "Проверить и подключить"}</button>
    </form>
    {integrations.filter(i => i.kind === "telegram").length > 0 && <div className="integration-grid" style={{ marginBottom: 16 }}>
      {integrations.filter(i => i.kind === "telegram").map(item => <article className="integration-card" key={item.id}>
        <div className="integration-mark"><MessageCircle size={20}/></div>
        <b>{item.label || "Telegram-бот"}</b>
        <span className={item.status === "connected" ? "pill success" : item.status === "error" ? "pill warning" : "pill muted"}>{item.status === "connected" ? "Подключено" : item.status === "error" ? "Ошибка" : item.status}</span>
        {item.last_tested_at && <small>Проверено: {new Date(item.last_tested_at).toLocaleString("ru-RU")}</small>}
        <div className="integration-actions">
          <button className="secondary" disabled={!!busy} onClick={() => test(item)}>{busy === item.id ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>} Проверить</button>
          <button className="text-button danger" disabled={!!busy} onClick={() => disconnect(item)}><Trash2 size={14}/> Отключить</button>
        </div>
      </article>)}
    </div>}
    <div className="integration-grid">
      <article className="integration-card">
        <div className="integration-mark"><MessageCircle size={20}/></div>
        <b>Каналы, группы и очередь</b>
        <p>Управление каналами, публикациями и очередью — в Telegram Workspace.</p>
        {onOpenTelegramWorkspace
          ? <button className="secondary" onClick={onOpenTelegramWorkspace}>Открыть Telegram Workspace</button>
          : <span className="pill muted">Раздел: Telegram Workspace</span>}
      </article>
    </div>
  </section>;
}
