import "server-only";

import { randomUUID } from "node:crypto";
import { decryptIntegrationSecret, encryptIntegrationSecret } from "@/lib/integrations/crypto";
import { checkTikTokSession, normalizeTikTokCookies } from "./tiktok";

export const TIKTOK_KIND = "tiktok";
const MAX_LABEL_LENGTH = 120;

export type PlatformAccount = {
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

type Row = {
  id: string;
  label: string | null;
  status: string;
  external_account_id: string | null;
  metadata: Record<string, unknown> | null;
  last_tested_at: string | null;
  created_at: string;
};

type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

export function membershipOf(supabase: any, userId: string, organizationId: string) {
  return supabase
    .from("memberships")
    .select("role")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
}

function metaString(metadata: Record<string, unknown> | null, key: string): string {
  const value = metadata?.[key];
  return typeof value === "string" ? value : "";
}

export function toAccount(row: Row): PlatformAccount {
  const label = (row.label ?? "").replace(/^@/, "");
  return {
    id: row.id,
    username: metaString(row.metadata, "username") || label,
    displayName: metaString(row.metadata, "display_name") || label,
    avatarUrl: metaString(row.metadata, "avatar_url"),
    externalId: row.external_account_id ?? "",
    status: row.status,
    statusMessage: metaString(row.metadata, "status_message"),
    lastCheckedAt: row.last_tested_at,
    createdAt: row.created_at,
  };
}

export async function listTikTokAccounts(supabase: any, organizationId: string): Promise<PlatformAccount[]> {
  const { data, error } = await supabase
    .from("integrations")
    .select("id,label,status,external_account_id,metadata,last_tested_at,created_at")
    .eq("organization_id", organizationId)
    .eq("kind", TIKTOK_KIND)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Не удалось загрузить TikTok-аккаунты.");
  return ((data ?? []) as Row[]).map(toAccount);
}

/** Imports a browser session, verifies it with TikTok and stores it encrypted. */
export async function connectTikTokAccount(
  supabase: any,
  input: { organizationId: string; cookies: string; label?: string },
): Promise<Result<PlatformAccount>> {
  const parsed = normalizeTikTokCookies(input.cookies);
  if (parsed.error) return { ok: false, status: 422, error: parsed.error };

  const session = await checkTikTokSession(parsed.cookieHeader);
  if (!session.valid) return { ok: false, status: 422, error: session.message };

  let encryption: { nonce: string; ciphertext: string };
  try {
    encryption = encryptIntegrationSecret(parsed.cookieHeader, input.organizationId, TIKTOK_KIND);
  } catch {
    return { ok: false, status: 503, error: "Серверное хранилище ключей не настроено." };
  }

  const now = new Date().toISOString();
  const label = (
    input.label?.trim() ||
    (session.username ? `@${session.username}` : session.displayName || "TikTok")
  ).slice(0, MAX_LABEL_LENGTH);
  const metadata = {
    platform: TIKTOK_KIND,
    username: session.username,
    display_name: session.displayName,
    avatar_url: session.avatarUrl,
    status_message: session.message,
    session_imported_at: now,
  };

  const { data: existing } = await supabase
    .from("integrations")
    .select("id")
    .eq("organization_id", input.organizationId)
    .eq("kind", TIKTOK_KIND)
    .eq("external_account_id", session.userId)
    .maybeSingle();

  const secretId = randomUUID();
  let accountId: string = existing?.id ?? randomUUID();

  const saveSecret = () =>
    supabase.from("integration_secrets").upsert(
      {
        id: secretId,
        organization_id: input.organizationId,
        integration_id: accountId,
        nonce: encryption.nonce,
        ciphertext: encryption.ciphertext,
        key_version: 1,
        updated_at: now,
      },
      { onConflict: "integration_id" },
    );

  if (existing?.id) {
    const { error: secretError } = await saveSecret();
    if (secretError) return { ok: false, status: 500, error: "Не удалось сохранить сессию аккаунта." };
    const { error: updateError } = await supabase
      .from("integrations")
      .update({
        label,
        secret_ref: secretId,
        status: "connected",
        metadata,
        last_tested_at: now,
        updated_at: now,
      })
      .eq("id", accountId)
      .eq("organization_id", input.organizationId);
    if (updateError) return { ok: false, status: 500, error: "Сессия сохранена, но аккаунт не обновился." };
  } else {
    const { error: insertError } = await supabase.from("integrations").insert({
      id: accountId,
      organization_id: input.organizationId,
      kind: TIKTOK_KIND,
      external_account_id: session.userId,
      secret_ref: secretId,
      status: "connected",
      label,
      metadata,
      last_tested_at: now,
    });
    if (insertError) return { ok: false, status: 500, error: "Не удалось создать TikTok-аккаунт." };
    const { error: secretError } = await saveSecret();
    if (secretError) {
      await supabase.from("integrations").delete().eq("id", accountId).eq("organization_id", input.organizationId);
      return { ok: false, status: 500, error: "Не удалось сохранить сессию аккаунта." };
    }
  }

  const { data: saved, error: readError } = await supabase
    .from("integrations")
    .select("id,label,status,external_account_id,metadata,last_tested_at,created_at")
    .eq("id", accountId)
    .single();
  if (readError || !saved) return { ok: false, status: 500, error: "Аккаунт сохранён, но список не обновился." };
  return { ok: true, value: toAccount(saved as Row) };
}

/** Re-runs the session check and refreshes the stored status. */
export async function recheckTikTokAccount(
  supabase: any,
  organizationId: string,
  accountId: string,
): Promise<Result<{ account: PlatformAccount; message: string }>> {
  const { data: row, error: readError } = await supabase
    .from("integrations")
    .select("id,label,status,external_account_id,metadata,last_tested_at,created_at")
    .eq("id", accountId)
    .eq("organization_id", organizationId)
    .eq("kind", TIKTOK_KIND)
    .maybeSingle();
  if (readError) return { ok: false, status: 500, error: "Не удалось прочитать аккаунт." };
  if (!row) return { ok: false, status: 404, error: "Аккаунт не найден." };

  const { data: secret } = await supabase
    .from("integration_secrets")
    .select("nonce,ciphertext")
    .eq("integration_id", row.id)
    .maybeSingle();
  if (!secret) {
    return { ok: false, status: 409, error: "Сохранённая сессия не найдена. Импортируйте cookies заново." };
  }

  let cookieHeader: string;
  try {
    cookieHeader = decryptIntegrationSecret(secret.nonce, secret.ciphertext, organizationId, TIKTOK_KIND);
  } catch {
    return { ok: false, status: 500, error: "Не удалось расшифровать сессию аккаунта." };
  }

  const session = await checkTikTokSession(cookieHeader);
  const now = new Date().toISOString();
  const previous = (row.metadata ?? {}) as Record<string, unknown>;
  const metadata = {
    ...previous,
    platform: TIKTOK_KIND,
    username: session.username || metaString(previous, "username"),
    display_name: session.displayName || metaString(previous, "display_name"),
    avatar_url: session.avatarUrl || metaString(previous, "avatar_url"),
    status_message: session.message,
  };

  const { data: updated, error: updateError } = await supabase
    .from("integrations")
    .update({
      status: session.valid ? "connected" : "invalid",
      metadata,
      last_tested_at: now,
      updated_at: now,
    })
    .eq("id", row.id)
    .eq("organization_id", organizationId)
    .select("id,label,status,external_account_id,metadata,last_tested_at,created_at")
    .single();
  if (updateError || !updated) return { ok: false, status: 500, error: "Проверка прошла, но статус не обновился." };

  return { ok: true, value: { account: toAccount(updated as Row), message: session.message } };
}

export async function removeTikTokAccount(
  supabase: any,
  organizationId: string,
  accountId: string,
): Promise<Result<{ id: string }>> {
  const { data: row } = await supabase
    .from("integrations")
    .select("id")
    .eq("id", accountId)
    .eq("organization_id", organizationId)
    .eq("kind", TIKTOK_KIND)
    .maybeSingle();
  if (!row) return { ok: false, status: 404, error: "Аккаунт не найден." };
  await supabase.from("integration_secrets").delete().eq("integration_id", row.id);
  const { error } = await supabase
    .from("integrations")
    .delete()
    .eq("id", row.id)
    .eq("organization_id", organizationId);
  if (error) return { ok: false, status: 500, error: "Не удалось удалить аккаунт." };
  return { ok: true, value: { id: row.id } };
}
