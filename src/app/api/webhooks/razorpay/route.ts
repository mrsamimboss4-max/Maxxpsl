import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

function verifyRazorpaySignature(
  rawBody: string,
  signature: string | null,
  secret: string
): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return timingSafeEqual(sigBuf, expBuf);
}

export async function POST(request: Request) {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "RAZORPAY_WEBHOOK_SECRET is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  if (!verifyRazorpaySignature(rawBody, signature, webhookSecret)) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody) as {
    event?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          status?: string;
          notes?: {
            userId?: string;
          };
        };
      };
    };
  };

  const eventName = event.event || "";
  if (eventName !== "payment.captured" && eventName !== "order.paid") {
    return NextResponse.json({ received: true, ignored: eventName });
  }

  const paymentEntity = event.payload?.payment?.entity;
  const orderId = paymentEntity?.order_id;
  const paymentId = paymentEntity?.id;
  let userId = paymentEntity?.notes?.userId;

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin client unavailable" },
      { status: 503 }
    );
  }

  if (!userId && orderId) {
    const { data: paymentRow } = await admin
      .from("payments")
      .select("user_id")
      .eq("razorpay_order_id", orderId)
      .maybeSingle();
    userId = paymentRow?.user_id;
  }

  if (!userId) {
    return NextResponse.json({ error: "Unable to resolve userId" }, { status: 400 });
  }

  if (orderId) {
    await admin
      .from("payments")
      .update({
        razorpay_payment_id: paymentId ?? null,
        status: "paid",
        raw_payload: event,
        updated_at: new Date().toISOString(),
      })
      .eq("razorpay_order_id", orderId);
  }

  // Updating profiles.is_pro emits a Postgres Realtime event to the signed-in client
  await admin
    .from("profiles")
    .update({
      is_pro: true,
      pro_unlocked_at: new Date().toISOString(),
      razorpay_order_id: orderId ?? null,
      razorpay_payment_id: paymentId ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);

  await admin
    .from("scans")
    .update({ is_unlocked: true })
    .eq("user_id", userId);

  return NextResponse.json({ received: true, unlockedUserId: userId });
}
