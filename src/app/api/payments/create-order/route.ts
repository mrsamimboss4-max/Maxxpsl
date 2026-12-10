import Razorpay from "razorpay";
import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured" },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const keyId = process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    return NextResponse.json(
      { error: "Razorpay credentials are not configured on the server." },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    scanId?: string;
    locale?: string;
  };

  const amount = Number(process.env.RAZORPAY_PLAN_AMOUNT_PAISE || 49900);
  const currency = process.env.RAZORPAY_PLAN_CURRENCY || "INR";

  const razorpay = new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });

  const order = await razorpay.orders.create({
    amount,
    currency,
    receipt: `psl_${user.id.slice(0, 8)}_${Date.now()}`,
    notes: {
      userId: user.id,
      scanId: body.scanId || "",
      locale: body.locale || "en",
    },
  });

  const admin = getSupabaseAdminClient();
  if (admin) {
    await admin.from("payments").insert({
      user_id: user.id,
      razorpay_order_id: order.id,
      amount,
      currency,
      status: "created",
      raw_payload: order,
    });
  }

  return NextResponse.json({
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    keyId,
  });
}
