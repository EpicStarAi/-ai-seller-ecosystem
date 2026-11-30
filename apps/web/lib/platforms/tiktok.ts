import "server-only";

const COOKIE_NAME = /^[A-Za-z0-9_.-]+$/;
const MAX_COOKIE_LENGTH = 8192;
const ACCOUNT_INFO_URL =
  "https://www.tiktok.com/passport/web/account/info/?aid=1459&app_name=tiktok_web&device_platform=web_pc&browser_name=Mozilla&browser_platform=Win32&os=windows&priority_region=&region=US&cookie_enabled=true";

export type TikTokSession = {
  valid: boolean;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  message: string;
};

function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return "";
}

/**
 * Accepts the raw Cookie header from the browser, one `name=value` pair per
 * line, or a JSON object copied out of a cookie editor extension.
 */
export function normalizeTikTokCookies(raw: string): { cookieHeader: string; error?: string } {
  const text = raw.trim();
  if (!text) return { cookieHeader: "", error: "Вставьте cookies сессии TikTok." };
  if (text.length > MAX_COOKIE_LENGTH) return { cookieHeader: "", error: "Строка cookies слишком длинная." };

  let source = text;
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      source = Object.entries(parsed)
        .filter(([, value]) => typeof value === "string" || typeof value === "number")
        .map(([name, value]) => `${name}=${String(value)}`)
        .join("; ");
    } catch {
      return { cookieHeader: "", error: "Не удалось разобрать JSON с cookies." };
    }
  }

  const pairs: string[] = [];
  const seen = new Set<string>();
  for (const chunk of source.split(/[;\r\n]+/)) {
    const pair = chunk.trim();
    const separator = pair.indexOf("=");
    if (separator < 1) continue;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (!name || !value || !COOKIE_NAME.test(name) || /[\s"\\]/.test(value)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    pairs.push(`${name}=${value}`);
  }

  if (!seen.has("sessionid") && !seen.has("sessionid_ss")) {
    return {
      cookieHeader: "",
      error: "В строке нет cookie sessionid — без него TikTok не считает сессию авторизованной.",
    };
  }
  if (pairs.length < 2) {
    return { cookieHeader: "", error: "Нужны минимум sessionid и sessionid_ss из браузера." };
  }
  return { cookieHeader: pairs.join("; ") };
}

function invalid(message: string): TikTokSession {
  return { valid: false, userId: "", username: "", displayName: "", avatarUrl: "", message };
}

export async function checkTikTokSession(cookieHeader: string): Promise<TikTokSession> {
  if (!cookieHeader) return invalid("Пустая строка cookies.");
  let response: Response;
  try {
    response = await fetch(ACCOUNT_INFO_URL, {
      headers: {
        cookie: cookieHeader,
        accept: "application/json, text/plain, */*",
        "accept-language": "en-US,en;q=0.9",
        referer: "https://www.tiktok.com/",
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return invalid("TikTok не ответил на проверку сессии. Попробуйте позже.");
  }

  if (!response.ok) return invalid(`TikTok отклонил запрос проверки (HTTP ${response.status}).`);

  let payload: any;
  try {
    payload = await response.json();
  } catch {
    return invalid("TikTok вернул неожиданный ответ вместо данных аккаунта.");
  }

  const message = pickString(payload?.message);
  const data = payload?.data ?? {};
  const userId = pickString(data.user_id, data.sec_user_id, data.user_id_str);
  if (message !== "success" || !userId) {
    if (message === "user_not_login" || message === "user_not_found") {
      return invalid("TikTok не принял сессию: cookies устарели или скопированы из другого браузера.");
    }
    const detail = pickString(payload?.data?.description) || (message && message !== "error" ? message : "");
    return invalid(
      `TikTok не подтвердил сессию${detail ? ` (ответ: ${detail})` : ""}. Откройте tiktok.com под этим аккаунтом и скопируйте cookies заново.`,
    );
  }

  return {
    valid: true,
    userId,
    username: pickString(data.username, data.unique_id, data.user_name),
    displayName: pickString(data.nickname, data.display_name, data.username),
    avatarUrl: pickString(
      data.avatar_url,
      data.avatar_thumb?.url_list?.[0],
      data.avatar_medium?.url_list?.[0],
      data.avatar_larger?.url_list?.[0],
    ),
    message: "Сессия действительна.",
  };
}
