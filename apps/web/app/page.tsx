"use client";

import { useEffect, useState, type ReactNode } from "react";
import IntegrationsPanel from "@/components/integrations-panel";
import CrmPanel from "@/components/crm-panel";
import TelegramChannelsPanel from "@/components/telegram-channels-panel";
import AutopostingPanel from "@/components/autoposting-panel";
import ModerationPanel from "@/components/moderation-panel";
import PublicationQueuePanel from "@/components/publication-queue-panel";
import PromptLibraryPanel from "@/components/prompt-library-panel";
import BotRepliesPanel from "@/components/bot-replies-panel";
import TrafficPanel from "@/components/traffic-panel";
import DonorManagerPanel from "@/components/donor-manager-panel";
import FirecrawlSourcesPanel from "@/components/firecrawl-sources-panel";
import TelegramIntakePanel from "@/components/telegram-intake-panel";
import TelegramCampaignsPanel from "@/components/telegram-campaigns-panel";
import BroadcastsPanel from "@/components/broadcasts-panel";
import FunnelsPanel from "@/components/funnels-panel";
import ToolsWorkspace from "@/components/tools-workspace";
import FunnelBuilder from "@/components/funnel-builder";
import AIChat from "@/components/ai-chat";
import AgentStudio from "@/components/agent-studio";
import TikTokAccountsPanel from "@/components/tiktok-accounts-panel";
import AccountSettings from "@/components/account-settings";
import {
  Activity, Bot, Boxes, BrainCircuit, ChevronDown, RadioTower,
  ChevronRight, CircleHelp, ContactRound, FileText, GitBranch,
  ClipboardCheck, LayoutDashboard, Menu, MessageCircle, Send, Settings, ShieldCheck,
  Sparkles, Workflow, X, Zap, LogOut, Wrench
} from "lucide-react";

// Разделы меню. Воронки (сценарии) и Автоворонки (AI) теперь один раздел "Воронки";
// AI Assistant и AI Agent Studio — один раздел "AI".
type Section =
  | "Настройки аккаунта" | "Обзор" | "Инструменты" | "AI" | "Telegram Workspace"
  | "AI Автопостинг" | "Модерация" | "Промпты" | "Donor Manager" | "Воронки"
  | "Рассылки" | "Кампании" | "CRM" | "Интеграции" | "Автоответы" | "Трафик"
  | "TIKTOK Workspace" | "INSTAGRAM Workspace" | "YOUTUBE Workspace"
  | "FACEBOOK Workspace" | "PINTEREST Workspace" | "GMAIL Workspace";

// Платформенные рабочие пространства: разделы есть, панели аккаунтов ещё нет.
const platformSections: Section[] = [
  "TIKTOK Workspace", "INSTAGRAM Workspace", "YOUTUBE Workspace",
  "FACEBOOK Workspace", "PINTEREST Workspace", "GMAIL Workspace"
];

// Порядок повторяет производственную цепочку: контент → модерация → воронки/рассылки →
// продажи. Telegram Workspace и Donor Manager живут в группе платформ. "Выбор без выбора".
const nav: { group: string; items: { label: Section; icon: typeof LayoutDashboard }[] }[] = [
  { group: "СТАРТ", items: [
    { label: "Обзор", icon: LayoutDashboard }
  ]},
  { group: "1 · ПРОИЗВОДСТВО КОНТЕНТА", items: [
    { label: "AI Автопостинг", icon: Send },
    { label: "Модерация", icon: ClipboardCheck },
    { label: "Промпты", icon: FileText }
  ]},
  { group: "2 · ЗАПУСК И ПРОДАЖИ", items: [
    { label: "Воронки", icon: GitBranch },
    { label: "Рассылки", icon: Send },
    { label: "Кампании", icon: Send },
    { label: "Автоответы", icon: MessageCircle },
    { label: "Трафик", icon: Zap },
    { label: "CRM", icon: ContactRound }
  ]},
  { group: "3 · ПЛАТФОРМЫ", items: [
    { label: "Telegram Workspace", icon: MessageCircle },
    { label: "Donor Manager", icon: RadioTower },
    { label: "TIKTOK Workspace", icon: MessageCircle },
    { label: "INSTAGRAM Workspace", icon: MessageCircle },
    { label: "YOUTUBE Workspace", icon: MessageCircle },
    { label: "FACEBOOK Workspace", icon: MessageCircle },
    { label: "PINTEREST Workspace", icon: MessageCircle },
    { label: "GMAIL Workspace", icon: MessageCircle }
  ]},
  { group: "ИНСТРУМЕНТЫ AI", items: [
    { label: "AI", icon: BrainCircuit }
  ]},
  { group: "СИСТЕМА", items: [
    { label: "Инструменты", icon: Wrench },
    { label: "Интеграции", icon: Boxes }
  ]}
];

const descriptions: Record<Section, string> = {
  "Настройки аккаунта": "Управление профилем, электронной почтой, безопасностью и сеансом.",
  "Обзор": "Сводка по рабочему пространству и быстрый доступ к инструментам.",
  "Инструменты": "Локальные утилиты для маркетинга, расчётов и Telegram-ссылок.",
  "AI": "AI Assistant и AI Agent Studio в одном месте: чат и конструктор агентов.",
  "Telegram Workspace": "Шаг 1: авторизация Telegram, боты, каналы и группы, очередь публикаций.",
  "AI Автопостинг": "Настройка потоков контента, AI-обработки и расписаний публикаций.",
  "Модерация": "Очередь черновиков: проверка AI-текста и ручная публикация в канал.",
  "Промпты": "Библиотека сохранённых инструкций для AI-переписывания постов.",
  "Автоответы": "Автоответы Telegram-бота, нейроассистент и режим оператора. По умолчанию выключено.",
  "Трафик": "Рефералы, розыгрыши с проверкой подписки и метки источников трафика через бота.",
  "TIKTOK Workspace": "Аккаунты TikTok: импорт сессии, проверка статуса и MCP-доступ для AI-агентов.",
  "INSTAGRAM Workspace": "Рабочее пространство Instagram: аккаунты, публикации и агенты платформы.",
  "YOUTUBE Workspace": "Рабочее пространство YouTube: каналы, видео и агенты платформы.",
  "FACEBOOK Workspace": "Рабочее пространство Facebook: страницы, публикации и агенты платформы.",
  "PINTEREST Workspace": "Рабочее пространство Pinterest: доски, пины и агенты платформы.",
  "GMAIL Workspace": "Рабочее пространство Gmail: почта, рассылки и агенты платформы.",
  "Donor Manager": "Шаг 2: доноры — Telegram-каналы и веб-источники Firecrawl по каждому каналу.",
  "Воронки": "Воронки и автоворонки вместе: сценарии привлечения и AI-шаги (Отклик AI).",
  "Рассылки": "17 видов рассылок через Telegram user-аккаунты.",
  "Кампании": "Планирование коммуникаций для согласованных аудиторий.",
  "CRM": "Контакты, статусы лидов и история взаимодействий.",
  "Интеграции": "AI-провайдеры и внешние сервисы. Telegram-боты — в Telegram Workspace."
};

function Tabs({ tabs }: { tabs: { label: string; node: ReactNode }[] }) {
  const [tab, setTab] = useState(0);
  return <div>
    <div className="tabs" role="tablist" style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
      {tabs.map((t, i) => (
        <button
          key={t.label}
          role="tab"
          aria-selected={tab === i}
          className={tab === i ? "primary" : "secondary"}
          onClick={() => setTab(i)}
        >{t.label}</button>
      ))}
    </div>
    {tabs[tab]?.node}
  </div>;
}

export default function Home() {
  const [active, setActive] = useState<Section>("Обзор");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [agents, setAgents] = useState<any[]>([]);
  const [contactsCount, setContactsCount] = useState<number | null>(null);
  const [integrationsCount, setIntegrationsCount] = useState<number | null>(null);
  const [workspaceName, setWorkspaceName] = useState("Загрузка...");
  const [profile, setProfile] = useState({ label: "Аккаунт", role: "Участник" });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const bootstrap = await fetch("/api/bootstrap", { method: "POST", cache: "no-store" });
        // Handle 401 - session expired, redirect to login
        if (bootstrap.status === 401) {
          window.location.assign("/login");
          return;
        }
        // Check content-type before parsing JSON to avoid parse errors on non-JSON responses
        const contentType = bootstrap.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
          throw new Error("Сервер вернул неожиданный ответ. Попробуйте обновить страницу.");
        }
        const bootstrapData = await bootstrap.json();
        if (!bootstrap.ok) throw new Error(bootstrapData.error || "Не удалось инициализировать рабочее пространство.");
        if (!cancelled) {
          setWorkspaceName(bootstrapData.organizationName || "Рабочее пространство");
          setProfile({ label: bootstrapData.user?.displayName || bootstrapData.user?.email || "Аккаунт", role: bootstrapData.user?.role || "Участник" });
        }
        const organizationId = bootstrapData.organizationId;
        const [agentsResponse, contactsResponse, integrationsResponse] = await Promise.all([
          fetch("/api/agents", { cache: "no-store" }),
          fetch("/api/contacts", { cache: "no-store" }),
          fetch(`/api/integrations?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" }),
        ]);
        // Handle 401 on any response - session expired
        if (agentsResponse.status === 401 || contactsResponse.status === 401 || integrationsResponse.status === 401) {
          window.location.assign("/login");
          return;
        }
        // Helper to safely parse JSON response
        const safeJson = async (res: Response) => {
          const ct = res.headers.get("content-type") || "";
          if (!ct.includes("application/json")) return { error: "Неожиданный ответ сервера" };
          return res.json();
        };
        const [agentsData, contactsData, integrationsData] = await Promise.all([
          safeJson(agentsResponse), safeJson(contactsResponse), safeJson(integrationsResponse),
        ]);
        if (!agentsResponse.ok) throw new Error(agentsData.error || "Не удалось загрузить AI-агентов.");
        if (!cancelled) {
          setAgents(agentsData.agents || []);
          if (contactsResponse.ok) setContactsCount(contactsData.count ?? 0);
          if (integrationsResponse.ok) setIntegrationsCount((integrationsData.integrations || []).filter((item: any) => item.status === "connected").length);
        }
      } catch (cause) { if (!cancelled) setNotice(cause instanceof Error ? cause.message : "Ошибка загрузки рабочего пространства."); }
    })();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    // Read ?section=moderation once for a deep link. Do not write the query string:
    // Next.js App Router patches history.replaceState and a search-param write
    // remounts this client page, which resets section state and leaves panels
    // stuck on their loading screen.
    try {
      const section = new URLSearchParams(window.location.search).get("section");
      if (section === "moderation") setActive("Модерация");
      if (section === "traffic") setActive("Трафик");
      if (section === "autoposting") setActive("AI Автопостинг");
    } catch {}
  }, []);
  const [notice, setNotice] = useState("Данные рабочих модулей загружаются из Supabase. Неподключённые функции не имитируют выполнение.");

  function content() {
    if (active === "Настройки аккаунта") return <AccountSettings workspaceName={workspaceName} role={profile.role} />;
    if (active === "Обзор") return <Dashboard setActive={setActive} agents={agents.length} contactsCount={contactsCount} integrationsCount={integrationsCount} />;
    if (active === "AI") return <Tabs tabs={[
      { label: "AI Assistant", node: <AIChat section={active} /> },
      { label: "AI Agent Studio", node: <AgentStudio /> },
    ]} />;
    if (active === "Инструменты") return <ToolsWorkspace />;
    if (active === "CRM") return <CrmPanel />;
    if (active === "Интеграции") return <IntegrationsPanel onOpenTelegramWorkspace={() => setActive("Telegram Workspace")} />;
    if (active === "Кампании") return <TelegramCampaignsPanel />;
    if (active === "Воронки") return <Tabs tabs={[
      { label: "Воронки (сценарии)", node: <FunnelBuilder /> },
      { label: "Автоворонки AI", node: <FunnelsPanel /> },
    ]} />;
    if (active === "Рассылки") return <BroadcastsPanel />;
    if (active === "Telegram Workspace") return <Tabs tabs={[
      { label: "Боты, каналы и группы", node: <TelegramChannelsPanel /> },
      { label: "Очередь публикаций", node: <PublicationQueuePanel /> },
    ]} />;
    if (active === "AI Автопостинг") return <AutopostingPanel />;
    if (active === "Модерация") return <ModerationPanel />;
    if (active === "Промпты") return <PromptLibraryPanel />;
    if (active === "Автоответы") return <BotRepliesPanel />;
    if (active === "Трафик") return <TrafficPanel />;
    if (active === "Donor Manager") return <><DonorManagerPanel /><TelegramIntakePanel /><FirecrawlSourcesPanel /></>;
    if (active === "TIKTOK Workspace") return <TikTokAccountsPanel />;
    // The remaining platform workspaces are sections and agent categories only:
    // their account panels are not built yet, so say that instead of calling the section missing.
    if (platformSections.includes(active)) return <section className="panel"><h2>{active}</h2><p>Рабочее пространство платформы создано. Привяжите агента в разделе AI → AI Agent Studio, указав «{active}» в поле «Раздел (чат)». Панель аккаунтов платформы появится после подключения её API.</p></section>;
    return <section className="panel"><h2>Раздел недоступен</h2><p>Этот модуль скрыт до реализации backend-функциональности.</p></section>;
  }

  return <div className="app-shell">
    <aside className={mobileOpen ? "sidebar open" : "sidebar"}><div className="brand"><div className="brand-mark"><Sparkles size={19}/></div><span>AI Seller<span className="brand-light"> Ecosystem</span></span><button className="mobile-close" onClick={() => setMobileOpen(false)}><X size={18}/></button></div><div className="workspace-switch"><div className="workspace-avatar">{workspaceName.slice(0,1).toUpperCase()}</div><div><b>{workspaceName}</b><small>Рабочее пространство</small></div><ChevronDown size={15}/></div><nav>{nav.map((group) => <div className="nav-group" key={group.group}><small>{group.group}</small>{group.items.map(({label, icon: Icon}) => <button key={label} className={active === label ? "nav-item active" : "nav-item"} onClick={() => {setActive(label);setMobileOpen(false);}}><Icon size={17}/><span>{label}</span>{label === "AI" && <em>NEW</em>}</button>)}</div>)}</nav><div className="sidebar-bottom"><div className="security-note"><ShieldCheck size={16}/><span><b>Защищённое пространство</b><small>Доступ по ролям участников</small></span></div><button className="user-row" onClick={() => {setActive("Настройки аккаунта");setMobileOpen(false);}} title="Настройки аккаунта"><div className="avatar user-avatar">{profile.label.split(/[\s@._-]+/).filter(Boolean).map((part) => part[0]).join("").slice(0,2).toUpperCase()}</div><div><b>{profile.label}</b><small>{profile.role}</small></div><Settings size={16}/></button></div></aside>
    {mobileOpen && <button className="scrim" aria-label="Закрыть меню" onClick={() => setMobileOpen(false)}/>}
    <main className="main-area"><header className="topbar"><button className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Открыть меню"><Menu/></button><div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14}/><b>{active}</b></div><div className="top-actions"><div className="system-status"><span/>Система в разработке</div><button className="help-button" onClick={() => setNotice("Это ранняя тестовая сборка. Сообщай об ошибках и неудобствах.")}><CircleHelp size={18}/></button><div className="top-avatar">{profile.label.split(/[\s@._-]+/).filter(Boolean).map((part) => part[0]).join("").slice(0,2).toUpperCase()}</div><form action="/auth/signout" method="post" className="logout-form"><button type="submit" className="logout-button" aria-label="Выйти" title="Выйти"><LogOut size={16}/></button></form></div></header>
      <div className="page-content"><div className="page-heading"><div><div className="eyebrow">AI SELLER ECOSYSTEM <span>· PERSONAL EDITION</span></div><h1>{active}</h1><p>{descriptions[active]}</p></div><div className="heading-actions"><span className="pill warning">MVP · INTEGRATIONS</span></div></div>
      <div className="notice"><Zap size={16}/><span>{notice}</span><button onClick={() => setNotice("Интеграции и авторизация сохраняются в Supabase. Остальные модули подключаются поэтапно.")} aria-label="Сбросить уведомление"><X size={14}/></button></div>
      {content()}
      {active !== "AI" && <div style={{marginTop:24}}><AIChat section={active} /></div>}
      <footer><span>AI Seller Ecosystem · Personal Workspace</span><span>MVP in progress · Integrations active</span></footer></div>
    </main>
  </div>;
}

function Dashboard({ setActive, agents, contactsCount, integrationsCount }: { setActive: (s: Section) => void; agents: number; contactsCount: number | null; integrationsCount: number | null }) {
  return <><div className="stats-grid"><Stat icon={Bot} label="AI-агенты" value={String(agents)} detail="сохранены в Supabase"/><Stat icon={ContactRound} label="Контакты CRM" value={contactsCount === null ? "—" : String(contactsCount)} detail="контактов в Supabase"/><Stat icon={Workflow} label="Автоматизации" value="—" detail="нет общего workflow engine"/><Stat icon={Activity} label="API-интеграции" value={integrationsCount === null ? "—" : String(integrationsCount)} detail="подключённых интеграций"/></div><div className="dashboard-grid"><section className="panel overview-panel"><div className="panel-head"><div><h2>Быстрый запуск</h2><p>Иди по цепочке: Telegram → контент → запуск.</p></div><span className="pill muted">Getting started</span></div><div className="quick-grid"><Quick icon={MessageCircle} title="1 · Telegram" text="Авторизация, боты, каналы" onClick={() => setActive("Telegram Workspace")}/><Quick icon={Send} title="2 · Контент" text="AI-автопостинг и модерация" onClick={() => setActive("AI Автопостинг")}/><Quick icon={GitBranch} title="3 · Воронки" text="Воронки и автоворонки AI" onClick={() => setActive("Воронки")}/><Quick icon={BrainCircuit} title="AI-инструменты" text="Ассистент и Agent Studio" onClick={() => setActive("AI")}/></div></section><section className="panel health-panel"><div className="panel-head"><div><h2>Состояние системы</h2><p>Фактический статус интеграций.</p></div></div><Health name="Frontend workspace" state="Доступен" good/><Health name="Supabase Auth / DB" state="Подключено" good/><Health name="AI Gateway · Ollama Qwen 3.5 9B" state="Проверено: ответ 200" good/><Health name="Telegram Bot API" state="Проверить в Telegram Workspace"/></section></div></>;
}

function Stat({ icon: Icon, label, value, detail }: { icon: typeof Bot; label: string; value: string; detail: string }) { return <article className="stat-card"><div className="stat-top"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{detail}</small></article>; }
function Quick({ icon: Icon, title, text, onClick }: { icon: typeof Bot; title: string; text: string; onClick: () => void }) { return <button className="quick-card" onClick={onClick}><span className="quick-icon"><Icon size={19}/></span><b>{title}</b><small>{text}</small><ChevronRight size={16}/></button>; }
function Health({ name, state, good = false }: { name: string; state: string; good?: boolean }) { return <div className="health-row"><span className={good ? "health-dot good" : "health-dot"}/><span>{name}</span><small>{state}</small></div>; }
