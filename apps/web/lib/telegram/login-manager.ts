import "server-only";

import { randomUUID } from "node:crypto";
import { readProfile, telegramClientOptions, type TelegramProfile } from "./mtproto-profile";

type PendingLogin = {
  id: string;
  organizationId: string;
  userId: string;
  apiId: string;
  apiHash: string;
  phone: string;
  phoneCodeHash: string;
  stage: "code" | "password";
  client: any;
  createdAt: number;
};

const STORE_KEY = "__aiSellerMtprotoLogins";
const store: Map<string, PendingLogin> = ((globalThis as any)[STORE_KEY] ||= new Map<string, PendingLogin>());
const TTL_MS = 10 * 60 * 1000;

export class LoginError extends Error {
  code: string;
  constructor(message: string, code = "login_failed") {
    super(message);
    this.name = "LoginError";
    this.code = code;
  }
}

async function closeClient(client: any) {
  if (!client) return;
  try {
    await client.disconnect();
  } catch {
    // Ignore disconnect failures.
  }
}

function purgeExpired() {
  const now = Date.now();
  for (const [id, pending] of store) {
    if (now - pending.createdAt > TTL_MS) {
      store.delete(id);
      void closeClient(pending.client);
    }
  }
}

function errorText(error: any): string {
  return String(error?.errorMessage || error?.message || error || "");
}

export function friendlyLoginError(error: any): string {
  const raw = errorText(error);
  console.error("[mtproto-login]", raw || "unknown error");
  const flood = raw.match(/FLOOD_WAIT_(\d+)/i);
  if (flood) return `Telegram временно ограничил попытки. Подождите ${flood[1]} с и повторите.`;
  if (/PHONE_CODE_INVALID/i.test(raw)) return "Неверный код. Проверьте цифры и попробуйте снова.";
  if (/PHONE_CODE_EXPIRED/i.test(raw)) return "Код истёк. Запросите новый.";
  if (/PHONE_CODE_EMPTY|PHONE_CODE_HASH_EMPTY/i.test(raw)) return "Сначала запросите код.";
  if (/PASSWORD_HASH_INVALID/i.test(raw)) return "Неверный пароль двухэтапной проверки.";
  if (/PHONE_NUMBER_INVALID/i.test(raw)) return "Telegram не принимает этот номер. Проверьте формат (+380…).";
  if (/PHONE_NUMBER_BANNED|PHONE_NUMBER_FLOOD/i.test(raw)) return "Номер заблокирован Telegram или превышен лимит попыток.";
  if (/API_ID_INVALID|API_ID_PUBLISHED_FLOOD|API_HASH/i.test(raw)) return "API ID и API Hash не подходят к этому номеру — проверьте данные из my.telegram.org.";
  if (/SESSION_PASSWORD_NEEDED/i.test(raw)) return "Нужен пароль двухэтапной проверки.";
  if (/AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID/i.test(raw)) return "Сессия входа устарела. Запросите код заново.";
  return raw ? `Telegram отклонил вход: ${raw}` : "Telegram отклонил вход. Попробуйте ещё раз.";
}

function take(loginId: string, organizationId: string, userId: string): PendingLogin {
  purgeExpired();
  const pending = store.get(loginId);
  if (!pending || pending.organizationId !== organizationId || pending.userId !== userId) {
    throw new LoginError("Вход устарел или уже завершён. Запросите код заново.", "login_expired");
  }
  return pending;
}

export async function finishLogin(pending: PendingLogin) {
  // Persist the auth key before anything else: a failed profile read must never
  // cost the user a fresh login code.
  const sessionString = String(pending.client.session.save());

  let profile: TelegramProfile | null = null;
  let profileError = "";
  try {
    profile = await readProfile(pending.client);
  } catch (error) {
    profileError = errorText(error) || "profile_read_failed";
    console.error("[mtproto-login] profile read failed after sign-in:", profileError);
  }

  store.delete(pending.id);
  await closeClient(pending.client);

  return {
    ok: true as const,
    sessionString,
    profile,
    profileError,
    apiId: pending.apiId,
    apiHash: pending.apiHash,
    phone: pending.phone,
    username: profile?.username || "",
  };
}

export async function startLogin(input: {
  apiId: string;
  apiHash: string;
  phone: string;
  organizationId: string;
  userId: string;
}) {
  purgeExpired();

  for (const [id, pending] of store) {
    if (pending.organizationId === input.organizationId && pending.userId === input.userId) {
      store.delete(id);
      await closeClient(pending.client);
    }
  }

  const { TelegramClient } = await import("telegram");
  const { StringSession } = await import("telegram/sessions");

  const client = new TelegramClient(new StringSession(""), Number(input.apiId), input.apiHash, telegramClientOptions());

  try {
    await client.connect();
    const sent: any = await client.sendCode({ apiId: Number(input.apiId), apiHash: input.apiHash }, input.phone);
    const id = randomUUID();
    store.set(id, {
      id,
      organizationId: input.organizationId,
      userId: input.userId,
      apiId: input.apiId,
      apiHash: input.apiHash,
      phone: input.phone,
      phoneCodeHash: sent.phoneCodeHash,
      stage: "code",
      client,
      createdAt: Date.now(),
    });
    return { loginId: id, viaApp: Boolean(sent.isCodeViaApp) };
  } catch (error) {
    await closeClient(client);
    throw new LoginError(friendlyLoginError(error));
  }
}

export async function submitLoginCode(loginId: string, context: { organizationId: string; userId: string }, code: string) {
  const pending = take(loginId, context.organizationId, context.userId);
  if (pending.stage !== "code") {
    throw new LoginError("Код уже принят — введите пароль двухэтапной проверки.", "needs_password");
  }

  const { Api } = await import("telegram");

  try {
    await pending.client.invoke(
      new Api.auth.SignIn({
        phoneNumber: pending.phone,
        phoneCodeHash: pending.phoneCodeHash,
        phoneCode: code,
      }),
    );
  } catch (error) {
    if (/SESSION_PASSWORD_NEEDED/i.test(errorText(error))) {
      pending.stage = "password";
      return { ok: true as const, needsPassword: true as const };
    }
    throw new LoginError(friendlyLoginError(error));
  }

  return finishLogin(pending);
}

export async function submitLoginPassword(loginId: string, context: { organizationId: string; userId: string }, password: string) {
  const pending = take(loginId, context.organizationId, context.userId);
  if (pending.stage !== "password") {
    throw new LoginError("Сначала подтвердите код из Telegram.", "needs_code");
  }

  try {
    await pending.client.signInWithPassword(
      { apiId: Number(pending.apiId), apiHash: pending.apiHash },
      {
        password: async () => password,
        onError: (error: Error) => {
          throw error;
        },
      },
    );
  } catch (error) {
    throw new LoginError(friendlyLoginError(error));
  }

  return finishLogin(pending);
}

export async function cancelLogin(loginId: string, context: { organizationId: string; userId: string }) {
  purgeExpired();
  const pending = store.get(loginId);
  if (!pending || pending.organizationId !== context.organizationId || pending.userId !== context.userId) {
    return { ok: true as const };
  }
  store.delete(loginId);
  await closeClient(pending.client);
  return { ok: true as const };
}
