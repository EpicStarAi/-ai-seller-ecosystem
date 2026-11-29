import "server-only";

export const INTEGRATION_PROVIDERS = [
  "telegram",
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "deepseek",
  "mistral",
  "groq",
  "stripe",
  "sendgrid",
] as const;

export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export type ProviderVerification = {
  externalAccountId: string | null;
  label: string;
  metadata: Record<string, unknown>;
};

type ProviderConfig = {
  url: string;
  headers: (secret: string) => Record<string, string>;
  params?: Record<string, string>;
  label: string;
  validate?: (secret: string) => string | null;
};

const bearer = (secret: string) => ({ Authorization: `Bearer ${secret}` });

const endpoints: Record<Exclude<IntegrationProvider, "telegram">, ProviderConfig> = {
  openai: {
    url: "https://api.openai.com/v1/models",
    headers: bearer,
    label: "OpenAI API",
  },
  anthropic: {
    url: "https://api.anthropic.com/v1/models",
    headers: (secret) => ({ "x-api-key": secret, "anthropic-version": "2026-10-21" }),
    params: { limit: "100" },
    label: "Anthropic Claude",
  },
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/models",
    headers: (secret) => ({ "x-goog-api-key": secret }),
    params: { pageSize: "100" },
    label: "Google Gemini",
  },
  openrouter: {
    url: "https://openrouter.ai/api/v1/key",
    headers: bearer,
    label: "OpenRouter",
  },
  deepseek: {
    url: "https://api.deepseek.com/models",
    headers: bearer,
    label: "DeepSeek",
  },
  mistral: {
    url: "https://api.mistral.ai/v1/models",
    headers: bearer,
    label: "Mistral AI",
  },
  groq: {
    url: "https://api.groq.com/openai/v1/models",
    headers: bearer,
    label: "Groq Cloud",
  },
  stripe: {
    url: "https://api.stripe.com/v1/balance",
    headers: bearer,
    label: "Stripe",
    validate: (secret) =>
      /^(sk|rk)_(live|test)_/.test(secret)
        ? null
        : "Ключ Stripe должен начинаться с sk_live_, sk_test_, rk_live_ или rk_test_.",
  },
  sendgrid: {
    url: "https://api.sendgrid.com/v3/scopes",
    headers: bearer,
    label: "SendGrid",
    validate: (secret) => (secret.startsWith("SG.") ? null : "Ключ SendGrid должен начинаться с SG."),
  },
};

export async function verifyProvider(
  provider: IntegrationProvider,
  secret: string,
): Promise<ProviderVerification> {
  let url: string;
  let headers: Record<string, string>;
  let params = new URLSearchParams();

  if (provider === "telegram") {
    if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(secret)) {
      throw new Error("Формат токена Telegram-бота некорректен.");
    }
    url = `https://api.telegram.org/bot${secret}/getMe`;
    headers = {};
  } else {
    const config = endpoints[provider];
    if (!config) throw new Error("Провайдер не поддерживается.");
    const invalid = config.validate?.(secret);
    if (invalid) throw new Error(invalid);
    url = config.url;
    headers = config.headers(secret);
    params = new URLSearchParams(config.params ?? {});
  }

  const requestUrl = params.size ? `${url}?${params.toString()}` : url;
  let response: Response;
  try {
    response = await fetch(requestUrl, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
  } catch {
    throw new Error("Внешний сервис временно недоступен.");
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error("Сервис отклонил ключ или токен. Проверьте credential и права доступа.");
  }
  if (!response.ok) throw new Error("Не удалось проверить подключение у провайдера.");

  const payload = (await response.json()) as Record<string, any>;

  if (provider === "telegram") {
    const bot = payload.result ?? {};
    if (!payload.ok || !bot.id) throw new Error("Telegram не подтвердил токен бота.");
    return {
      externalAccountId: String(bot.id),
      label: bot.username ? `@${bot.username}` : (bot.first_name ?? "Telegram bot"),
      metadata: { username: bot.username ?? null, bot: true },
    };
  }

  const config = endpoints[provider];
  const models = Array.isArray(payload.data)
    ? payload.data.length
    : Array.isArray(payload.models)
      ? payload.models.length
      : null;

  if (provider === "openrouter") {
    const key = payload.data ?? {};
    return {
      externalAccountId: null,
      label: key.label ? `OpenRouter · ${key.label}`.slice(0, 120) : config.label,
      metadata: {
        verified: true,
        usage: typeof key.usage === "number" ? key.usage : null,
        limit: typeof key.limit === "number" ? key.limit : null,
      },
    };
  }

  return {
    externalAccountId: null,
    label: config.label,
    metadata: models !== null ? { modelsAvailable: models } : { verified: true },
  };
}
