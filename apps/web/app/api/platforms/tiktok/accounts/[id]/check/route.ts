import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { membershipOf, recheckTikTokAccount } from "@/lib/platforms/tiktok-accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "Требуется авторизация." }, { status: 401 });

  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  if (!organizationId) return NextResponse.json({ error: "Не указано рабочее пространство." }, { status: 400 });

  const { data: membership } = await membershipOf(supabase, user.id, organizationId);
  if (!membership) return NextResponse.json({ error: "Нет доступа к этому рабочему пространству." }, { status: 403 });

  const result = await recheckTikTokAccount(supabase, organizationId, id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.value);
}
