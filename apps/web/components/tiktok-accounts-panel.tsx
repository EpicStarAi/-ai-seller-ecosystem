"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, ClipboardCopy, LoaderCircle, RefreshCw, ShieldAlert, ShieldCheck, Trash2, UserRound } from "lucide-react";

type Account = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  externalId: string;
  status: string;
  statusMessage: string;
  lastCheckedAt: string | null;
  createdAt: string;
};

function statusPill(status: string) {
  if (status === "connected") return <span className="pill success">Сессия активна</span>;
  if (status === "invalid") return <span className="pill warning">Сессия недействительна</span>;
  return <span className="pill muted">Не проверялась</span>;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" });
}

export default function TikTokAccountsPanel() {
  const [organizationId, setOrganizationId] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cookies, setCookies] = useState("");
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (org: string) => {
    const response = await fetch(`/api/platforms/tiktok/accounts?organizationId=${encodeURIComponent(org)}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось загрузить аккаунты.");
    setAccounts(data.accounts ?? []);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const response = await fetch("/api/bootstrap", { method: "POST", cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Не удалось определить рабочее пространство.");
        if (!alive) return;
        setOrganizationId(data.organizationId);
        await load(data.organizationId);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "Ошибка загрузки.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [load]);

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!cookies.trim() || !organizationId) return;
    setBusy("connect"); setError(""); setNotice("");
    try {
      const response = await fetch("/api/platforms/tiktok/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, cookies, label }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось подключить аккаунт.");
      setCookies(""); setLabel("");
      await load(organizationId);
      setNotice(`Аккаунт ${data.account?.username ? "@" + data.account.username : ""} подключён: TikTok подтвердил сессию.`.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка подключения.");
    } finally {
      setBusy(null);
    }
  }

  async function check(account: Account) {
    setBusy(account.id); setError(""); setNotice("");
    try {
      const response = await fetch(
        `/api/platforms/tiktok/accounts/${account.id}/check?organizationId=${encodeURIComponent(organizationId)}`,
        { method: "POST" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Проверка не прошла.");
      await load(organizationId);
      setNotice(data.message || "Статус обновлён.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка проверки.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(account: Account) {
    if (!window.confirm(`Удалить аккаунт ${account.username ? "@" + account.username : account.displayName}? Сохранённая сессия будет стёрта.`)) return;
    setBusy(account.id); setError(""); setNotice("");
    try {
      const response = await fetch(
        `/api/platforms/tiktok/accounts/${account.id}?organizationId=${encodeURIComponent(organizationId)}`,
        { method: "DELETE" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Не удалось удалить аккаунт.");
      await load(organizationId);
      setNotice("Аккаунт удалён.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка удаления.");
    } finally {
      setBusy(null);
    }
  }

  async function copyEndpoint() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/api/mcp/tiktok`);
      setNotice("Адрес MCP-сервера скопирован.");
    } catch {
      setError("Браузер не дал скопировать адрес.");
    }
  }

  return <div className="settings-stack">
    <section className="panel">
      <div className="panel-head">
        <div><h2>Аккаунты TikTok</h2><p>{accounts.length ? `${accounts.length} подключено` : "Ни один аккаунт ещё не подключён"}</p></div>
        <button className="secondary" onClick={() => load(organizationId)} disabled={!organizationId || busy !== null}>
          <RefreshCw size={14}/> Обновить
        </button>
      </div>

      {error && <div className="integration-alert"><ShieldAlert size={16}/><span>{error}</span></div>}
      {notice && <div className="integration-alert"><CheckCircle2 size={16}/><span>{notice}</span></div>}

      <form className="autoposting-form" onSubmit={connect}>
        <fieldset className="autoposting-fieldset">
          <legend>Подключить аккаунт</legend>
          <label>Название (необязательно)
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Например: основной аккаунт" maxLength={120}/>
          </label>
          <label>Cookies сессии TikTok
            <textarea
              value={cookies}
              onChange={(e) => setCookies(e.target.value)}
              rows={5}
              spellCheck={false}
              placeholder="sessionid=...; sessionid_ss=...; sid_tt=...; ttwid=..."
            />
          </label>
          <div className="autoposting-actions">
            <button className="primary" type="submit" disabled={busy !== null || !cookies.trim()}>
              {busy === "connect" ? <><LoaderCircle size={14} className="spin"/> Проверяю у TikTok…</> : <><ShieldCheck size={14}/> Проверить и подключить</>}
            </button>
            <small>Сессия проверяется у TikTok до сохранения и хранится зашифрованной.</small>
          </div>
        </fieldset>
      </form>

      <div className="integration-alert">
        <ShieldAlert size={16}/>
        <span>
          Откройте tiktok.com в браузере под нужным аккаунтом → DevTools (F12) → Application → Cookies → https://www.tiktok.com →
          скопируйте значения sessionid и sessionid_ss (или строку целиком). Cookies привязаны к IP: если TikTok сессию сбросит,
          вставьте свежие.
        </span>
      </div>
    </section>

    <section className="panel">
      <div className="panel-head"><div><h2>Сохранённые сессии</h2><p>Статус проверяется запросом к TikTok</p></div></div>
      {loading ? <div className="activity-empty"><LoaderCircle size={20} className="spin"/> Загружаю аккаунты…</div>
        : accounts.length === 0 ? <div className="activity-empty"><UserRound size={20}/> Добавьте первый TikTok-аккаунт — панель появится здесь.</div>
        : <div className="autoposting-flow-list">{accounts.map((account) => (
          <article className="autoposting-flow" key={account.id}>
            <div className="autoposting-flow-head">
              <div>
                <b>{account.displayName || account.username || "TikTok"}</b>
                <small>{account.username ? "@" + account.username : account.externalId || "ID неизвестен"}</small>
              </div>
              {statusPill(account.status)}
            </div>
            <div className="autoposting-flow-meta">
              Проверено: {formatDate(account.lastCheckedAt)}
              {account.statusMessage ? ` · ${account.statusMessage}` : ""}
            </div>
            <div className="autoposting-flow-actions">
              <button className="secondary" onClick={() => check(account)} disabled={busy !== null}>
                {busy === account.id ? <LoaderCircle size={13} className="spin"/> : <RefreshCw size={13}/>} Проверить
              </button>
              <button className="text-button danger" onClick={() => remove(account)} disabled={busy !== null}>
                <Trash2 size={13}/> Удалить
              </button>
            </div>
          </article>
        ))}</div>}
    </section>

    <section className="panel">
      <div className="panel-head">
        <div><h2>API и MCP для AI-агентов</h2><p>Агенты AI Agent Studio видят эти аккаунты без перехода между приложениями</p></div>
        <button className="secondary" onClick={copyEndpoint}><ClipboardCopy size={14}/> Скопировать адрес</button>
      </div>
      <div className="autoposting-flow-meta">
        MCP-сервер: <code>POST /api/mcp/tiktok</code> · протокол JSON-RPC 2.0, авторизация — сессия рабочего пространства.
      </div>
      <div className="autoposting-flow-meta">
        Инструменты: <code>tiktok_accounts_list</code> — список аккаунтов и статусов; <code>tiktok_account_check</code> —
        повторная проверка сессии по <code>accountId</code>.
      </div>
      <div className="autoposting-flow-meta">
        REST: <code>GET /api/platforms/tiktok/accounts</code>, <code>POST /api/platforms/tiktok/accounts</code>,
        <code>POST …/accounts/&lt;id&gt;/check</code>, <code>DELETE …/accounts/&lt;id&gt;</code>.
      </div>
    </section>
  </div>;
}
