"use client";

import { useCallback, useEffect, useState } from "react";
import { LockKeyhole, RefreshCw, Send, ShieldAlert, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type TelegramProfile = {
  id?: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  phone?: string;
  about?: string;
  premium?: boolean;
  photo?: string | null;
  syncedAt?: string;
};

type LoginStage = "idle" | "code" | "password";

export default function TelegramMtprotoPanel({ organizationId }: { organizationId: string }) {
  const [apiId, setApiId] = useState("");
  const [apiHash, setApiHash] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  const [session, setSession] = useState("");
  const [configured, setConfigured] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [profile, setProfile] = useState<TelegramProfile | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [loginStage, setLoginStage] = useState<LoginStage>("idle");
  const [loginId, setLoginId] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [codeViaApp, setCodeViaApp] = useState(true);
  const [loginHint, setLoginHint] = useState("");

  // Sends the Supabase access token next to the cookies: inside Telegram
  // mini-app webviews the session cookies are often dropped, which used to end
  // as "Сессия истекла" on every request from this panel.
  const authedFetch = useCallback(async (input: string, init: RequestInit = {}) => {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    let token = data.session?.access_token || "";
    const send = (value: string) =>
      fetch(input, {
        ...init,
        cache: "no-store",
        headers: { ...(init.headers || {}), ...(value ? { Authorization: `Bearer ${value}` } : {}) },
      });
    let response = await send(token);
    if (response.status === 401) {
      const refreshed = await supabase.auth.refreshSession();
      const next = refreshed.data.session?.access_token || "";
      if (next && next !== token) {
        token = next;
        response = await send(token);
      }
    }
    if (response.status === 401) setExpired(true);
    return response;
  }, []);

  const sync = useCallback(async (silent = false) => {
    if (!organizationId) return;
    setSyncing(true);
    if (!silent) {
      setErr("");
      setMsg("");
    }
    try {
      const response = await authedFetch(`/api/account/telegram/profile?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setSessionError(data.error || "Не удалось получить карточку Telegram-аккаунта.");
        if (!silent) setErr(data.error || "Не удалось получить карточку Telegram-аккаунта.");
        return;
      }
      setSessionError("");
      setProfile(data.profile || null);
      setHasSession(true);
      if (!silent) setMsg("Карточка Telegram-аккаунта обновлена.");
      if (data.warning && !silent) setErr(data.warning);
    } catch (cause) {
      if (!silent) setErr(cause instanceof Error ? cause.message : "Ошибка загрузки карточки Telegram-аккаунта.");
    } finally {
      setSyncing(false);
    }
  }, [authedFetch, organizationId]);

  useEffect(() => {
    if (!organizationId) return;
    let live = true;
    (async () => {
      try {
        const response = await authedFetch(`/api/account/telegram?organizationId=${encodeURIComponent(organizationId)}`);
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Не удалось загрузить Telegram credentials.");
        if (!live) return;
        if (data.configured) {
          setConfigured(true);
          setApiId(String(data.integration.apiId || ""));
          setPhone(data.integration.phone || "");
          setUsername(data.integration.username || "");
          setHasSession(!!data.integration.hasSession);
          setProfile(data.integration.profile || null);
          setSessionError(data.integration.sessionError || "");
          if (data.integration.hasSession && !data.integration.profile) void sync(true);
        }
      } catch (cause) {
        if (live) setErr(cause instanceof Error ? cause.message : "Ошибка загрузки Telegram-настроек.");
      }
    })();
    return () => { live = false; };
  }, [organizationId, authedFetch, sync]);

  function applyLoginResult(nextProfile: TelegramProfile | null, warning?: string) {
    if (nextProfile) {
      setProfile(nextProfile);
      if (nextProfile.phone) setPhone(nextProfile.phone);
      if (nextProfile.username) setUsername(nextProfile.username);
    }
    setConfigured(true);
    setHasSession(true);
    setSessionError("");
    setApiHash("");
    setSession("");
    setLoginStage("idle");
    setLoginId("");
    setLoginCode("");
    setLoginPassword("");
    setMsg(
      nextProfile
        ? "Аккаунт подключён: сессия сохранена зашифрованно, карточка подтянута."
        : "Аккаунт подключён, сессия сохранена. Загружаем карточку отдельно…",
    );
    if (warning) setErr(warning);
    if (!nextProfile) void sync();
  }

  async function save() {
    setBusy(true); setErr(""); setMsg("");
    try {
      const response = await authedFetch(`/api/account/telegram?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiId, apiHash, phone, username, sessionString: session }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось сохранить Telegram credentials.");
      const sessionSaved = hasSession || !!session.trim();
      setConfigured(true);
      setHasSession(sessionSaved);
      setApiHash("");
      setSession("");
      setMsg(data.message || "Telegram credentials сохранены.");
      if (sessionSaved) await sync(true);
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Ошибка сохранения Telegram credentials.");
    } finally {
      setBusy(false);
    }
  }

  async function beginLogin() {
    setLoginBusy(true); setErr(""); setMsg(""); setSessionError("");
    try {
      const response = await authedFetch(`/api/account/telegram/login/start?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiId, apiHash, phone }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось отправить код.");
      setLoginId(data.loginId);
      setCodeViaApp(!!data.viaApp);
      setLoginCode("");
      setLoginPassword("");
      setLoginStage("code");
      setLoginHint(data.viaApp ? "Код отправлен в приложение Telegram." : "Код отправлен по SMS.");
      setMsg("Введите код из Telegram в поле ниже.");
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Не удалось отправить код.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function submitLoginCode() {
    setLoginBusy(true); setErr(""); setMsg("");
    try {
      const response = await authedFetch(`/api/account/telegram/login/code?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loginId, code: loginCode }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось подтвердить код.");
      if (data.needsPassword) {
        setLoginStage("password");
        setLoginCode("");
        setMsg("Аккаунт защищён паролем. Введите пароль двухэтапной проверки.");
        return;
      }
      applyLoginResult(data.profile || null, data.warning);
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Не удалось подтвердить код.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function submitLoginPassword() {
    setLoginBusy(true); setErr(""); setMsg("");
    try {
      const response = await authedFetch(`/api/account/telegram/login/password?organizationId=${encodeURIComponent(organizationId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loginId, password: loginPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Не удалось войти с паролем.");
      applyLoginResult(data.profile || null, data.warning);
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Не удалось войти с паролем.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function cancelLoginFlow() {
    const current = loginId;
    setLoginStage("idle");
    setLoginId("");
    setLoginCode("");
    setLoginPassword("");
    setLoginHint("");
    setMsg("");
    if (!current) return;
    await authedFetch(`/api/account/telegram/login/cancel?organizationId=${encodeURIComponent(organizationId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ loginId: current }),
    }).catch(() => undefined);
  }

  const displayName = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || (username ? `@${username}` : "Telegram аккаунт");
  const initials = [profile?.firstName, profile?.lastName].filter(Boolean).map((part) => String(part).charAt(0).toUpperCase()).join("") || "TG";
  const handleText = [profile?.username || username ? `@${profile?.username || username}` : "", profile?.phone || phone].filter(Boolean).join(" · ");
  const canStartLogin = /^\d{5,10}$/.test(apiId.trim()) && /^\+[1-9]\d{7,14}$/.test(phone.trim()) && (/^[a-f0-9]{32}$/i.test(apiHash.trim()) || configured);

  return <section className="panel settings-panel">
    <div className="settings-panel-head"><span className="settings-icon"><Send/></span><div><h2>Telegram аккаунт (MTProto)</h2><p>API credentials для подключения личного Telegram-аккаунта, не токен Telegram-бота.</p></div></div>
    {expired && <div className="settings-feedback error">Сессия истекла. <a href="/login">Войдите снова</a>, затем вернитесь на эту страницу.</div>}
    {msg && <div className="settings-feedback success">{msg}</div>}
    {err && <div className="settings-feedback error">{err}</div>}

    {configured && <div className="settings-telegram-card">
      <div className="settings-telegram-avatar">
        {profile?.photo ? <img src={profile.photo} alt={displayName}/> : <span>{initials}</span>}
      </div>
      <div className="settings-telegram-identity">
        <strong>{displayName}{profile?.premium ? " · Premium" : ""}</strong>
        <span className="settings-telegram-handle">{handleText || "профиль ещё не подтянут"}</span>
        {profile?.about && <p className="settings-telegram-about">{profile.about}</p>}
        <div className="settings-telegram-badges">
          <span className={hasSession ? "state-ok" : "state-warn"}>
            {hasSession ? <><ShieldCheck size={13}/> MTProto-сессия сохранена</> : <><ShieldAlert size={13}/> аккаунт не авторизован</>}
          </span>
          {profile?.syncedAt && <small>Обновлено {new Date(profile.syncedAt).toLocaleString("ru-RU")}</small>}
        </div>
        {sessionError && <p className="settings-telegram-session-error">{sessionError}</p>}
      </div>
      <button className="secondary-button" disabled={syncing || !hasSession} onClick={() => void sync()}>
        <RefreshCw size={14}/> {syncing ? "Обновление…" : "Обновить карточку"}
      </button>
    </div>}

    <div className="settings-telegram-note"><LockKeyhole size={15}/><span>API Hash, пароль 2FA и сессия не возвращаются в браузер. Сессия сохраняется только в зашифрованном виде на сервере.</span></div>
    <div className="settings-actions" style={{ justifyContent: "flex-start", marginTop: "-4px" }}>
      <a className="secondary-button" href="https://my.telegram.org" target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Получить API ID и API Hash ↗</a>
    </div>
    <div className="settings-form-grid">
      <label>API ID<input inputMode="numeric" value={apiId} onChange={e => setApiId(e.target.value)} placeholder="Например, 12345678"/></label>
      <label>API Hash<input type="password" autoComplete="off" value={apiHash} onChange={e => setApiHash(e.target.value)} placeholder={configured ? "Оставьте пустым, чтобы не менять" : "32 символа из my.telegram.org"}/></label>
      <label>Телефон<input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+380XXXXXXXXX"/></label>
      <label>Telegram username<input value={username} onChange={e => setUsername(e.target.value)} placeholder="@username"/></label>
    </div>

    {loginStage === "idle" && <div className="settings-telegram-login">
      <div>
        <strong>Вход по коду</strong>
        <p className="settings-hint">Заполните API ID, API Hash и телефон — Telegram пришлёт код в приложение (или SMS), при включённой двухэтапной проверке попросим ещё пароль. Session String создастся и сохранится на сервере автоматически.</p>
      </div>
      <button className="primary-button" disabled={loginBusy || !organizationId || !canStartLogin} onClick={beginLogin}>{loginBusy ? "Отправляем код…" : "Получить код в Telegram"}</button>
    </div>}

    {loginStage === "code" && <div className="settings-telegram-login">
      <label>Код из Telegram<input inputMode="numeric" autoComplete="one-time-code" value={loginCode} onChange={e => setLoginCode(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="12345"/></label>
      <p className="settings-hint">{loginHint}{codeViaApp ? "" : " Проверьте SMS на указанном номере."}</p>
      <div className="settings-actions">
        <button className="primary-button" disabled={loginBusy || loginCode.length < 4} onClick={submitLoginCode}>{loginBusy ? "Проверяем…" : "Подтвердить код"}</button>
        <button className="secondary-button" disabled={loginBusy} onClick={cancelLoginFlow}>Отмена</button>
      </div>
    </div>}

    {loginStage === "password" && <div className="settings-telegram-login">
      <label>Пароль двухэтапной проверки<input type="password" autoComplete="current-password" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} placeholder="Пароль из настроек Telegram"/></label>
      <p className="settings-hint">Пароль передаётся на сервер только для проверки в Telegram и не сохраняется.</p>
      <div className="settings-actions">
        <button className="primary-button" disabled={loginBusy || !loginPassword} onClick={submitLoginPassword}>{loginBusy ? "Проверяем…" : "Войти"}</button>
        <button className="secondary-button" disabled={loginBusy} onClick={cancelLoginFlow}>Отмена</button>
      </div>
    </div>}

    <div className="settings-form-row settings-session-row"><label>Session String (необязательно)<input type="password" autoComplete="off" value={session} onChange={e => setSession(e.target.value)} placeholder={hasSession ? "Сохранена; пустое поле оставит прежнюю" : "Альтернатива входу по коду — вставьте готовую GramJS-сессию"}/></label></div>
    <p className="settings-hint">API ID и API Hash выдаются на my.telegram.org → API development tools. Вход по коду создаёт сессию на сервере; вручную Session String нужен только если она у вас уже есть.</p>
    <div className="settings-actions"><button className="secondary-button" disabled={busy || !organizationId || !apiId.trim() || !phone.trim() || (!apiHash.trim() && !configured)} onClick={save}>{busy ? "Сохранение…" : configured ? "Сохранить Telegram данные" : "Сохранить Telegram credentials"}</button></div>
  </section>;
}
