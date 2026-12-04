import "server-only";

import { randomUUID } from "node:crypto";
import { decryptIntegrationSecret, encryptIntegrationSecret } from "@/lib/integrations/crypto";
import type { TelegramProfile } from "./mtproto-profile";

const KIND = "telegram_user";

type StoredCredentials = {
  apiId: string;
  apiHash: string;
  phone: string;
  username: string;
  sessionString: string;
};

export async function loadStoredCredentials(supabase: any, organizationId: string) {
  const { data: integration } = await supabase
    .from("integrations")
    .select("id,external_account_id,metadata")
    .eq("organization_id", organizationId)
    .eq("kind", KIND)
    .maybeSingle();
  if (!integration) return null;

  const { data: secret } = await supabase
    .from("integration_secrets")
    .select("nonce,ciphertext")
    .eq("organization_id", organizationId)
    .eq("integration_id", integration.id)
    .maybeSingle();
  if (!secret) return null;

  try {
    const credentials: StoredCredentials = JSON.parse(
      decryptIntegrationSecret(secret.nonce, secret.ciphertext, organizationId, KIND),
    );
    return { integration, credentials };
  } catch {
    return null;
  }
}

/**
 * Stores apiId/apiHash/phone/session encrypted and refreshes the integration row.
 * Session strings are produced by the login flow and never returned to the browser.
 */
export async function saveTelegramCredentials(
  supabase: any,
  organizationId: string,
  input: StoredCredentials & { profile?: TelegramProfile | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: existing } = await supabase
    .from("integrations")
    .select("id,metadata,external_account_id")
    .eq("organization_id", organizationId)
    .eq("kind", KIND)
    .maybeSingle();

  let encrypted: { nonce: string; ciphertext: string };
  try {
    encrypted = encryptIntegrationSecret(
      JSON.stringify({
        apiId: input.apiId,
        apiHash: input.apiHash,
        phone: input.phone,
        username: input.username,
        sessionString: input.sessionString,
      }),
      organizationId,
      KIND,
    );
  } catch {
    return { ok: false, error: "Серверное шифрование credentials не настроено." };
  }

  const now = new Date().toISOString();
  const profile = input.profile || null;
  const previousMetadata = (existing?.metadata || {}) as Record<string, any>;
  const previousProfile = previousMetadata.profile as { phone?: string } | null | undefined;
  // Keep an earlier card only when it belongs to the same number: a login on a
  // different account must not show stale data before the next profile sync.
  const keepPreviousProfile = !profile && !!previousProfile && (!previousProfile.phone || previousProfile.phone === input.phone);
  const metadata = {
    ...previousMetadata,
    apiId: input.apiId,
    username: profile?.username || input.username || null,
    hasSession: Boolean(input.sessionString),
    credentialType: "telegram-mtproto",
    profile: profile || (keepPreviousProfile ? previousProfile : null),
    profileSyncedAt: profile?.syncedAt || (keepPreviousProfile ? previousMetadata.profileSyncedAt : null) || null,
    sessionError: null,
  };

  const integrationId = existing?.id || randomUUID();
  const secretId = randomUUID();
  const label = profile?.username
    ? `@${profile.username}`
    : [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || (input.username ? `@${input.username}` : "Telegram account");

  if (existing) {
    const { error: secretError } = await supabase.from("integration_secrets").upsert(
      {
        id: secretId,
        organization_id: organizationId,
        integration_id: integrationId,
        nonce: encrypted.nonce,
        ciphertext: encrypted.ciphertext,
        key_version: 1,
        updated_at: now,
      },
      { onConflict: "integration_id" },
    );
    if (secretError) return { ok: false, error: "Не удалось сохранить зашифрованную сессию." };

    const { error: updateError } = await supabase
      .from("integrations")
      .update({
        external_account_id: profile?.phone || input.phone,
        secret_ref: secretId,
        status: profile ? "connected" : "configured",
        label,
        metadata,
        last_tested_at: profile?.syncedAt || null,
        updated_at: now,
      })
      .eq("id", integrationId)
      .eq("organization_id", organizationId);
    if (updateError) return { ok: false, error: "Сессия сохранена, но запись интеграции не обновилась." };
    return { ok: true };
  }

  const { error: insertError } = await supabase.from("integrations").insert({
    id: integrationId,
    organization_id: organizationId,
    kind: KIND,
    external_account_id: profile?.phone || input.phone,
    secret_ref: secretId,
    status: profile ? "connected" : "configured",
    label,
    metadata,
    last_tested_at: profile?.syncedAt || null,
    created_at: now,
    updated_at: now,
  });
  if (insertError) return { ok: false, error: "Не удалось создать Telegram-подключение." };

  const { error: secretError } = await supabase.from("integration_secrets").insert({
    id: secretId,
    organization_id: organizationId,
    integration_id: integrationId,
    nonce: encrypted.nonce,
    ciphertext: encrypted.ciphertext,
    key_version: 1,
  });
  if (secretError) {
    await supabase.from("integrations").delete().eq("id", integrationId).eq("organization_id", organizationId);
    return { ok: false, error: "Не удалось сохранить зашифрованную сессию." };
  }

  return { ok: true };
}
