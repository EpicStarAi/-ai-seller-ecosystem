"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { AlertCircle, Bot as BotIcon, CheckCircle2, ExternalLink, LoaderCircle, Megaphone, Plus, RefreshCw, Trash2, Users } from "lucide-react";
import TelegramMtprotoPanel from "./telegram-mtproto-panel";

type Channel = { id: string; integration_id: string; chat_id: string; username: string | null; title: string; chat_type: string; bot_status: string; can_post_messages: boolean };
type Bot = { id: string; label: string | null; external_account_id: string | null; metadata: Record<string, unknown> | null; status: string };

const BOTFATHER_URL = "https://t.me/BotFather";
const TELEGRAM_WEB_URL = "https://web.telegram.org/k/";

export default function TelegramChannelsPanel() {
  const [organizationId, setOrganizationId] = useState("");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [bots, setBots] = useState<Bot[]>([]);
  const [channelBotId, setChannelBotId] = useState("");
  const [channelChat, setChannelChat] = useState("");
  const [groupBotId, setGroupBotId] = useState("");
  const [groupChat, setGroupChat] = useState("");
  const [botToken, setBotToken] = useState("");
  const [botLabel, setBotLabel] = useState("");
  const [botBusy, setBotBusy] = useState(false);
  const [botError, setBotError] = useState("");
  const [botNotice, setBotNotice] = useState("");
  const channelInputRef = useRef<HTMLInputElement | null>(null);
  const groupInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async (org: string) => {
    const [channelsResponse, integrationsResponse] = await Promise.all([
      fetch(`/api/telegram/channels?organizationId=${encodeURIComponent(org)}`, { cache: "no-store" }),
      fetch(`/api/integrations?organizationId=${encodeURIComponent(org)}`, { cache: "no-store" }),
    ]);
    const [channelData, integrationData] = await Promise.all([channelsResponse.json(), integrationsResponse.json()]);
    if (!channelsResponse.ok) throw new Error(channelData.error || "Не удалось загрузить каналы.");
    if (!integrationsResponse.ok) throw new Error(integrationData.error || "Не удалось загрузить Telegram-ботов.");
    setChannels(channelData.channels || []);
    const nextBots = (integrationData.integrations || []).filter((item: Bot & { kind: string }) => item.kind === "telegram" && item.status === "connected");
    setBots(nextBots);
    const firstBot = nextBots[0]?.id || "";
    setChannelBotId(current => nextBots.some((bot: Bot) => bot.id === current) ? current : firstBot);
    setGroupBotId(current => nextBots.some((bot: Bot) => bot.id === current) ? current : firstBot);
    return nextBots as Bot[];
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
        await refresh(data.organizationId);
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Ошибка загрузки."); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [refresh]);

  function focusChatInput(ref: RefObject<HTMLInputElement | null>) {
    const input = ref.current;
    if (!input) return;
    input.scrollIntoView({ behavior: "smooth", block: "center" });
    input.focus();
  }

  function resolveBotLabel(list: Bot[], id: string) {
    const bot = list.find(item => item.id === id);
    const username = typeof bot?.metadata?.username === "string" ? String(bot.metadata.username).replace(/^@/, "") : "";
    return bot?.label || (username ? `@${username}` : bot?.external_account_id || "Telegram bot");
  }

  function botName(id: string) {
    return resolveBotLabel(bots, id);
  }

  async function addBot(event: FormEvent) {
    event.preventDefault();
    const token = botToken.trim();
    if (!token || !organizationId) return;
    setBotBusy(true); setBotError(""); setBotNotice(""); setError(""); setNotice("");
    try {
      const response = await fetch("/api/integrations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "telegram", secret: token, label: botLabel.trim() || undefined, organizationId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось подключить бота.");
      setBotToken(""); setBotLabel("");
      await refresh(organizationId);
      setBotNotice(`Бот ${data.integration?.label || ""} подключён. Токен сохранён в зашифрованном виде.`);
    } catch (e) { setBotError(e instanceof Error ? e.message : "Ошибка подключения бота."); }
    finally { setBotBusy(false); }
  }

  async function attachChat(chat: string, integrationId: string, setChat: (value: string) => void) {
    if (!chat.trim() || !organizationId || !integrationId) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/telegram/channels?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat: chat.trim(), integrationId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось добавить чат.");
      setChat("");
      const freshBots = await refresh(organizationId);
      setNotice(`«${data.channel.title}» подключён через ${resolveBotLabel(freshBots, data.channel.integration_id)}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка проверки чата."); }
    finally { setBusy(false); }
  }

  async function addChannel(event: FormEvent) {
    event.preventDefault();
    await attachChat(channelChat, channelBotId, setChannelChat);
  }

  async function addGroup(event: FormEvent) {
    event.preventDefault();
    if (/^https?:\/\/t\.me\/(\+|joinchat\/)/i.test(groupChat.trim())) {
      setNotice("");
      setError("Ссылку-приглашение бот открыть не может: добавьте бота в группу и укажите её @username или числовой chat_id (−100…).");
      return;
    }
    await attachChat(groupChat, groupBotId, setGroupChat);
  }

  async function testPublish(id: string) {
    if (!window.confirm("Опубликовать одно тестовое сообщение в выбранный Telegram-чат?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/telegram/channels/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId, channelId: id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Тестовая публикация не выполнена.");
      setNotice("Тестовое сообщение опубликовано. Telegram message_id: " + data.message_id);
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка тестовой публикации."); }
    finally { setBusy(false); }
  }

  async function removeChannel(id: string) {
    if (!window.confirm("Удалить чат из рабочего пространства? Потоки, ссылающиеся на него, могут запретить удаление.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/telegram/channels?organizationId=${encodeURIComponent(organizationId)}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Не удалось удалить чат."); }
      await refresh(organizationId); setNotice("Чат удалён из реестра.");
    } catch (e) { setError(e instanceof Error ? e.message : "Ошибка удаления."); }
    finally { setBusy(false); }
  }

  function chatList(rows: Channel[]) {
    return <div className="contact-list">{rows.map(channel => <div className="contact-row" key={channel.id}>
      <div className="flow-symbol"><CheckCircle2 size={17}/></div>
      <div><b>{channel.title}</b><small>{channel.username ? `@${channel.username} · ` : ""}{channel.chat_id} · Бот: {botName(channel.integration_id)}</small></div>
      <span className={channel.can_post_messages ? "pill success" : "pill warning"}>{channel.can_post_messages ? "Публикация разрешена" : "Нет права публикации"}</span>
      <button className="text-button" disabled={busy || !channel.can_post_messages} onClick={() => testPublish(channel.id)}>Тест публикации</button>
      <button className="text-button danger" disabled={busy} onClick={() => removeChannel(channel.id)} aria-label="Удалить чат"><Trash2 size={15}/></button>
    </div>)}</div>;
  }

  if (loading) return <section className="panel integration-loading"><LoaderCircle className="spin" size={20}/> Загрузка Telegram Workspace…</section>;

  const channelsOnly = channels.filter(channel => channel.chat_type === "channel");
  const groupsOnly = channels.filter(channel => channel.chat_type !== "channel");

  return <div className="settings-stack">
    {error && <div className="integration-alert error"><AlertCircle size={16}/><span>{error}</span></div>}
    {notice && <div className="integration-alert success"><CheckCircle2 size={16}/><span>{notice}</span></div>}

    <section className="panel settings-panel">
      <div className="settings-panel-head"><span className="settings-icon"><BotIcon/></span><div><h2>Telegram-бот</h2><p>Создайте бота у BotFather и подключите его токен к рабочему пространству.</p></div><button className="secondary" style={{ marginLeft: "auto" }} disabled={busy || !organizationId} onClick={() => refresh(organizationId)}><RefreshCw size={14}/> Обновить</button></div>
      <div className="settings-telegram-note"><AlertCircle size={15}/><span>Нужны токен бота из BotFather (формат 123456789:AA…) и его логин вида @my_bot — по логину бота потом ищутся каналы. Токен работает как пароль: он хранится на сервере в зашифрованном виде и не показывается после сохранения.</span></div>
      <div className="settings-actions" style={{ justifyContent: "flex-start", marginBottom: 16 }}>
        <a className="secondary-button" href={BOTFATHER_URL} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 7, textDecoration: "none" }}>Открыть BotFather <ExternalLink size={13}/></a>
      </div>
      {botError && <div className="settings-feedback error">{botError}</div>}
      {botNotice && <div className="settings-feedback success">{botNotice}</div>}
      <form onSubmit={addBot}>
        <div className="settings-form-grid">
          <label>Токен бота<input value={botToken} onChange={e => setBotToken(e.target.value)} placeholder="123456789:AA…" autoComplete="off" required/></label>
          <label>Название (необязательно)<input value={botLabel} onChange={e => setBotLabel(e.target.value)} placeholder="@my_bot или «Бот продаж»"/></label>
        </div>
        <div className="settings-actions"><button className="primary-button" type="submit" disabled={botBusy || !botToken.trim() || !organizationId}>{botBusy ? "Проверяем токен…" : "Подключить бота"}</button></div>
      </form>
      <div className="panel-head" style={{ marginTop: 22 }}><div><h3>Подключённые боты</h3><p>{bots.length} активных ботов в рабочем пространстве.</p></div></div>
      {bots.length === 0 ? <div className="activity-empty">Ботов пока нет. Подключите токен из BotFather.</div> :
        <div className="contact-list">{bots.map(bot => <div className="contact-row" key={bot.id}>
          <div className="flow-symbol"><BotIcon size={17}/></div>
          <div><b>{botName(bot.id)}</b><small>{typeof bot.metadata?.username === "string" ? "@" + String(bot.metadata.username).replace(/^@/, "") + " · " : ""}{bot.external_account_id}</small></div>
          <span className="pill success">Подключён</span>
        </div>)}</div>}
    </section>

    <section className="panel settings-panel">
      <div className="settings-panel-head"><span className="settings-icon"><Megaphone/></span><div><h2>Telegram-канал</h2><p>Создайте канал в Telegram и добавьте его сюда — бот должен быть администратором с правом публикации.</p></div></div>
      <div className="settings-telegram-note"><AlertCircle size={15}/><span>Создание канала: откройте Telegram → «Новая публикация» → «Новый канал», затем добавьте бота администратором и вставьте @username канала ниже.</span></div>
      <div className="settings-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
        <a className="secondary-button" href={TELEGRAM_WEB_URL} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 7, textDecoration: "none" }}>Создать канал в Telegram <ExternalLink size={13}/></a>
        <button className="secondary-button" type="button" onClick={() => focusChatInput(channelInputRef)}>ДОБАВИТЬ ТЕЛЕГРАМ КАНАЛ</button>
      </div>
      <form onSubmit={addChannel}>
        <div className="settings-form-grid">
          <label>Telegram-бот
            <select value={channelBotId} onChange={e => setChannelBotId(e.target.value)} required>
              {bots.length === 0 && <option value="">Нет подключённых ботов</option>}
              {bots.map(bot => <option key={bot.id} value={bot.id}>{botName(bot.id)}</option>)}
            </select>
          </label>
          <label>Публичный @username или chat_id<input ref={channelInputRef} value={channelChat} onChange={e => setChannelChat(e.target.value)} placeholder="@my_channel или -1001234567890" required/></label>
        </div>
        <div className="settings-actions"><button className="primary-button" type="submit" disabled={busy || !channelChat.trim() || !channelBotId}>{busy ? "Проверяем…" : "Проверить и добавить канал"}</button></div>
      </form>
      <div className="panel-head" style={{ marginTop: 22 }}><div><h3>Подключённые каналы</h3><p>{channelsOnly.length} каналов.</p></div></div>
      {channelsOnly.length === 0 ? <div className="activity-empty">Каналы пока не добавлены.</div> : chatList(channelsOnly)}
    </section>

    <section className="panel settings-panel">
      <div className="settings-panel-head"><span className="settings-icon"><Users/></span><div><h2>Telegram-группа</h2><p>Создайте группу, добавьте в неё бота и подключите её для публикаций и автоответов.</p></div></div>
      <div className="settings-telegram-note"><AlertCircle size={15}/><span>Создание группы: Telegram → «Новая публикация» → «Новая группа», затем добавьте бота участником. Ссылку-приглашение t.me/+… бот открыть не может — укажите @username публичной группы или числовой chat_id.</span></div>
      <div className="settings-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
        <a className="secondary-button" href={TELEGRAM_WEB_URL} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 7, textDecoration: "none" }}>Создать группу в Telegram <ExternalLink size={13}/></a>
        <button className="secondary-button" type="button" onClick={() => focusChatInput(groupInputRef)}>ДОБАВИТЬ ТЕЛЕГРАМ ГРУППУ</button>
      </div>
      <form onSubmit={addGroup}>
        <div className="settings-form-grid">
          <label>Telegram-бот
            <select value={groupBotId} onChange={e => setGroupBotId(e.target.value)} required>
              {bots.length === 0 && <option value="">Нет подключённых ботов</option>}
              {bots.map(bot => <option key={bot.id} value={bot.id}>{botName(bot.id)}</option>)}
            </select>
          </label>
          <label>@username, chat_id или ссылка-приглашение<input ref={groupInputRef} value={groupChat} onChange={e => setGroupChat(e.target.value)} placeholder="@my_group, -1001234567890 или https://t.me/+…" required/></label>
        </div>
        <div className="settings-actions"><button className="primary-button" type="submit" disabled={busy || !groupChat.trim() || !groupBotId}>{busy ? "Проверяем…" : "Проверить и добавить группу"}</button></div>
      </form>
      <div className="panel-head" style={{ marginTop: 22 }}><div><h3>Подключённые группы</h3><p>{groupsOnly.length} групп.</p></div></div>
      {groupsOnly.length === 0 ? <div className="activity-empty">Группы пока не добавлены.</div> : chatList(groupsOnly)}
    </section>

    <TelegramMtprotoPanel organizationId={organizationId}/>
  </div>;
}
