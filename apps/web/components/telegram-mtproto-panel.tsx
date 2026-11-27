"use client";

import { useEffect, useState } from "react";
import { LockKeyhole, Send } from "lucide-react";

export default function TelegramMtprotoPanel({ organizationId }: { organizationId: string }) {
  const [apiId, setApiId] = useState("");
  const [apiHash, setApiHash] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  const [session, setSession] = useState("");
  const [configured, setConfigured] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!organizationId) return;
    let live = true;
    (async () => {
      try {
        const response = await fetch(`/api/account/telegram?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Не удалось загрузить Telegram credentials.");
        if (!live) return;
        if (data.configured) {
          setConfigured(true);
          setApiId(String(data.integration.apiId || ""));
          setPhone(data.integration.phone || "");
          setUsername(data.integration.username || "");
          setHasSession(!!data.integration.hasSession);
        }
      } catch (cause) {
        if (live) setErr(cause instanceof Error ? cause.message : "Ошибка загрузки Telegram-настроек.");
      }
    })();
    return () => { live = false; };
  }, [organizationId]);

  async function save() {
    setBusy(true); setErr(""); setMsg("");
    try {
      const response = await fetch(`/api/account/telegram?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiId, apiHash, phone, username, sessionString: session }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось сохранить Telegram credentials.");
      setConfigured(true);
      setHasSession(hasSession || !!session.trim());
      setApiHash("");
      setSession("");
      setMsg(data.message || "Telegram credentials сохранены.");
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Ошибка сохранения Telegram credentials.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel settings-panel">
    <div className="settings-panel-head"><span className="settings-icon"><Send/></span><div><h2>Telegram аккаунт (MTProto)</h2><p>API credentials для подключения личного Telegram-аккаунта, не токен Telegram-бота.</p></div></div>
    {msg && <div className="settings-feedback success">{msg}</div>}
    {err && <div className="settings-feedback error">{err}</div>}
    <div className="settings-telegram-note"><LockKeyhole size={15}/><span>API Hash и Session String хранятся только в зашифрованном виде на сервере. Они не возвращаются в браузер и не отображаются после сохранения.</span></div>
    <div className="settings-actions" style={{ justifyContent: "flex-start", marginTop: "-4px" }}>
      <a className="secondary-button" href="https://my.telegram.org" target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Получить API ID и API Hash ↗</a>
    </div>
    {configured && <div className="settings-current" style={{ marginTop: 14 }}><span>Настроен: {username ? "@" + username + " · " : ""}{phone}</span><small className="state-warn">Сохранено · не проверено</small></div>}
    <div className="settings-form-grid">
      <label>API ID<input inputMode="numeric" value={apiId} onChange={e => setApiId(e.target.value)} placeholder="Например, 12345678"/></label>
      <label>API Hash<input type="password" autoComplete="off" value={apiHash} onChange={e => setApiHash(e.target.value)} placeholder={configured ? "Оставьте пустым, чтобы не менять" : "32 символа из my.telegram.org"}/></label>
      <label>Телефон<input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+380XXXXXXXXX"/></label>
      <label>Telegram username<input value={username} onChange={e => setUsername(e.target.value)} placeholder="@username"/></label>
    </div>
    <div className="settings-form-row settings-session-row"><label>Session String (необязательно)<input type="password" autoComplete="off" value={session} onChange={e => setSession(e.target.value)} placeholder={hasSession ? "Сохранена; пустое поле оставит прежнюю" : "Вставьте после создания MTProto-сессии"}/></label></div>
    <p className="settings-hint">API ID и API Hash выдаются на my.telegram.org → API development tools. Session String потребуется для полноценной авторизации MTProto-клиента. Код входа и пароль двухэтапной проверки здесь не запрашиваются.</p>
    <div className="settings-actions"><button className="primary-button" disabled={busy || !organizationId || !apiId.trim() || !phone.trim() || (!apiHash.trim() && !configured)} onClick={save}>{busy ? "Сохранение…" : configured ? "Сохранить Telegram данные" : "Сохранить Telegram credentials"}</button></div>
  </section>;
}
