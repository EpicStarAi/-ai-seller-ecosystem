import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  listTikTokAccounts,
  membershipOf,
  recheckTikTokAccount,
} from "@/lib/platforms/tiktok-accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROTOCOL_VERSION = "2024-11-05";

const TOOLS = [
  {
    name: "tiktok_accounts_list",
    description:
      "Список TikTok-аккаунтов рабочего пространства: username, статус сессии (connected/invalid), когда проверялась.",
    inputSchema: {
      type: "object",
      properties: {
        organizationId: { type: "string", description: "ID рабочего пространства. Необязательно, если оно одно." },
      },
    },
  },
  {
    name: "tiktok_account_check",
    description: "Повторно проверить сохранённую сессию TikTok-аккаунта и обновить её статус.",
    inputSchema: {
      type: "object",
      properties: {
        accountId: { type: "string", description: "ID аккаунта из tiktok_accounts_list." },
        organizationId: { type: "string", description: "ID рабочего пространства. Необязательно." },
      },
      required: ["accountId"],
    },
  },
];

type RpcId = string | number | null;

function rpcResult(id: RpcId, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: RpcId, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function textContent(payload: unknown, isError = false) {
  return {
    content: [{ type: "text", text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

async function resolveOrganization(supabase: any, userId: string, requested: unknown) {
  const organizationId = typeof requested === "string" ? requested.trim() : "";
  if (organizationId) {
    const { data } = await membershipOf(supabase, userId, organizationId);
    if (!data) return { error: "Нет доступа к этому рабочему пространству." };
    return { organizationId };
  }
  const { data } = await supabase
    .from("memberships")
    .select("organization_id")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  if (!data?.organization_id) return { error: "Рабочее пространство не найдено." };
  return { organizationId: data.organization_id as string };
}

async function handle(request: { id?: RpcId; method?: string; params?: any }): Promise<unknown> {
  const id = request.id ?? null;
  const method = request.method ?? "";

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "ai-seller-tiktok", version: "1.0.0" },
    });
  }
  if (method === "notifications/initialized" || method === "ping") return rpcResult(id, {});
  if (method === "tools/list") return rpcResult(id, { tools: TOOLS });

  if (method !== "tools/call") {
    return rpcError(id, -32601, `Метод ${method || "(пустой)"} не поддерживается.`);
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return rpcError(id, -32001, "Требуется авторизация.");

  const name = typeof request.params?.name === "string" ? request.params.name : "";
  const args = (request.params?.arguments ?? {}) as Record<string, unknown>;
  const org = await resolveOrganization(supabase, user.id, args.organizationId);
  if ("error" in org) return rpcError(id, -32003, org.error ?? "Рабочее пространство не найдено.");

  try {
    if (name === "tiktok_accounts_list") {
      const accounts = await listTikTokAccounts(supabase, org.organizationId!);
      return rpcResult(id, textContent({ organizationId: org.organizationId, count: accounts.length, accounts }));
    }
    if (name === "tiktok_account_check") {
      const accountId = typeof args.accountId === "string" ? args.accountId : "";
      if (!accountId) return rpcResult(id, textContent("Нужен accountId.", true));
      const result = await recheckTikTokAccount(supabase, org.organizationId!, accountId);
      if (!result.ok) return rpcResult(id, textContent(result.error, true));
      return rpcResult(id, textContent(result.value));
    }
    return rpcResult(id, textContent(`Инструмент ${name || "(пустой)"} не поддерживается.`, true));
  } catch (error) {
    return rpcResult(id, textContent(error instanceof Error ? error.message : "Ошибка выполнения инструмента.", true));
  }
}

export async function GET() {
  return NextResponse.json(
    { error: "MCP-сервер принимает JSON-RPC запросы через POST." },
    { status: 405, headers: { allow: "POST" } },
  );
}

export async function POST(request: Request) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(rpcError(null, -32700, "Некорректный JSON."), { status: 400 });
  }

  if (Array.isArray(body)) {
    const responses = await Promise.all(body.map((entry) => handle(entry)));
    return NextResponse.json(responses);
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json(rpcError(null, -32600, "Некорректный запрос."), { status: 400 });
  }
  const response = await handle(body);
  return NextResponse.json(response);
}
