import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    email?: string;
    reason?: string;
  } | null;

  const email = body?.email?.trim();
  if (!email || !email.includes("@")) {
    return NextResponse.json(
      { error: "Please provide a valid email address." },
      { status: 400 }
    );
  }

  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();

  let userId: string | null = null;
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userId = user?.id ?? null;

    if (userId) {
      await supabase.from("coaching_reports").delete().eq("user_id", userId);
      await supabase.from("scans").delete().eq("user_id", userId);
    }
  }

  if (admin) {
    await admin.from("data_deletion_requests").insert({
      user_id: userId,
      email,
      reason: body?.reason?.trim() || null,
      status: userId ? "purged_scans_and_logged" : "received",
    });
  }

  return NextResponse.json({ ok: true });
}
