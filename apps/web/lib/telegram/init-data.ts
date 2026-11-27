import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

export type TelegramInitDataUser = {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
};

export type VerifiedInitData = {
  user: TelegramInitDataUser;
  authDate: number;
  queryId: string | null;
};

const MAX_AGE_SECONDS = 24 * 60 * 60;

function safeEqualHex(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  try {
    return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
  } catch {
    return false;
  }
}

/**
 * Telegram Web App initData is signed with HMAC-SHA256:
 *   secret = HMAC_SHA256(key: "WebAppData", message: bot_token)
 *   hash   = HMAC_SHA256(key: secret,        message: data_check_string)
 * data_check_string is every field except `hash`, sorted by key, joined with "\n".
 */
export function verifyInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = MAX_AGE_SECONDS,
): VerifiedInitData | null {
  if (!initData || initData.length > 8192 || !botToken) return null;

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) return null;

  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join("\n");

  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const computedHash = createHmac("sha256", secret).update(dataCheckString).digest("hex");
  if (!safeEqualHex(computedHash, receivedHash.toLowerCase())) return null;

  const authDate = Number(params.get("auth_date") ?? 0);
  if (!Number.isFinite(authDate) || authDate <= 0) return null;
  if (Date.now() / 1000 - authDate > maxAgeSeconds) return null;
  // Allow a small clock skew into the future.
  if (authDate - Date.now() / 1000 > 300) return null;

  const rawUser = params.get("user");
  if (!rawUser) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawUser);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const candidate = parsed as Record<string, unknown>;
  if (typeof candidate.id !== "number") return null;

  return {
    user: {
      id: candidate.id,
      username: typeof candidate.username === "string" ? candidate.username : undefined,
      first_name: typeof candidate.first_name === "string" ? candidate.first_name : undefined,
      last_name: typeof candidate.last_name === "string" ? candidate.last_name : undefined,
    },
    authDate,
    queryId: params.get("query_id"),
  };
}
