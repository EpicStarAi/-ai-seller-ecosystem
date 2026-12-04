import "server-only";

export type TelegramProfile = {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  phone: string;
  about: string;
  premium: boolean;
  photo: string | null;
  syncedAt: string;
};

export class TelegramSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TelegramSessionError";
  }
}

const SESSION_FAILURES = /AUTH_KEY_UNREGISTERED|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED|AUTH_KEY_DUPLICATED|AUTH_KEY_INVALID|not authorized/i;

export function telegramClientOptions() {
  return {
    connectionRetries: 3,
    requestRetries: 3,
    timeout: 25,
    useWSS: true,
    deviceModel: "AI Seller",
    systemVersion: "server",
    appVersion: "1.0",
  };
}

/**
 * Reads the account card from an already authorised client.
 * The session never leaves the server.
 */
export async function readProfile(client: any): Promise<TelegramProfile> {
  const { Api } = await import("telegram");

  const me: any = await client.getMe();

  let about = "";
  try {
    const full: any = await client.invoke(new Api.users.GetFullUser({ id: "me" }));
    about = full?.fullUser?.about || "";
  } catch {
    // Bio is optional.
  }

  let photo: string | null = null;
  try {
    const buffer: any = await client.downloadProfilePhoto(me, { isBig: false });
    const bytes = buffer ? Buffer.from(buffer) : null;
    if (bytes && bytes.length > 0 && bytes.length <= 200_000) {
      photo = `data:image/jpeg;base64,${bytes.toString("base64")}`;
    }
  } catch {
    // Profile photo may be hidden or absent.
  }

  return {
    id: String(me?.id ?? ""),
    firstName: me?.firstName || "",
    lastName: me?.lastName || "",
    username: me?.username || "",
    phone: me?.phone ? `+${me.phone}` : "",
    about,
    premium: Boolean(me?.premium),
    photo,
    syncedAt: new Date().toISOString(),
  };
}

export async function fetchMtprotoProfile(input: {
  apiId: string;
  apiHash: string;
  session: string;
}): Promise<TelegramProfile> {
  if (!input.session) throw new TelegramSessionError("Нет сохранённой MTProto-сессии.");

  const { TelegramClient } = await import("telegram");
  const { StringSession } = await import("telegram/sessions");

  let client: any = null;

  try {
    let session;
    try {
      session = new StringSession(input.session);
    } catch {
      throw new TelegramSessionError("Не удалось прочитать Session String. Нужен формат GramJS (StringSession).");
    }

    client = new TelegramClient(session, Number(input.apiId), input.apiHash, telegramClientOptions());

    await client.connect();
    const authorized = await client.checkAuthorization().catch(() => false);
    if (!authorized) throw new TelegramSessionError("Сессия не авторизована. Подключите аккаунт по коду.");

    return await readProfile(client);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof TelegramSessionError) throw error;
    if (SESSION_FAILURES.test(message)) {
      throw new TelegramSessionError("Telegram отклонил сессию. Подключите аккаунт заново по коду.");
    }
    throw error;
  } finally {
    if (client) {
      try {
        await client.disconnect();
      } catch {
        // Ignore disconnect failures.
      }
    }
  }
}
