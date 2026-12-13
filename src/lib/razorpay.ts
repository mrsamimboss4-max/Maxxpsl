import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

function verifyHmacSha256Hex(
  payload: string,
  signature: string | null | undefined,
  secret: string
): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(payload).digest("hex");
  const sigBuf = Buffer.from(signature.trim().toLowerCase(), "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return timingSafeEqual(sigBuf, expBuf);
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string | null | undefined;
  secret: string;
}): boolean {
  return verifyHmacSha256Hex(
    `${params.orderId}|${params.paymentId}`,
    params.signature,
    params.secret
  );
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string;
  signature: string | null | undefined;
  secret: string;
}): boolean {
  return verifyHmacSha256Hex(params.rawBody, params.signature, params.secret);
}

export async function unlockUserPro(params: {
  userId?: string | null;
  orderId?: string | null;
  paymentId?: string | null;
  rawPayload?: unknown;
}): Promise<{ ok: boolean; error?: string; status?: number; userId?: string }> {
  const admin = getSupabaseAdminClient();
  if (!admin) {
    return {
      ok: false,
      error: "Supabase admin client unavailable",
      status: 503,
    };
  }

  let resolvedUserId = params.userId || null;

  if (!resolvedUserId && params.orderId) {
    const { data: paymentRow } = await admin
      .from("payments")
      .select("user_id")
      .eq("razorpay_order_id", params.orderId)
      .maybeSingle();
    resolvedUserId = paymentRow?.user_id ?? null;
  }

  if (!resolvedUserId) {
    return { ok: false, error: "Unable to resolve userId", status: 400 };
  }

  const now = new Date().toISOString();

  // Ensure profile row exists without overwriting existing Pro state
  await admin
    .from("profiles")
    .upsert(
      { id: resolvedUserId },
      { onConflict: "id", ignoreDuplicates: true }
    );

  if (params.orderId) {
    const { data: existingPayment } = await admin
      .from("payments")
      .select("id, status, razorpay_payment_id")
      .eq("razorpay_order_id", params.orderId)
      .maybeSingle();

    if (existingPayment) {
      // Idempotent update: always preserve paid status and set paymentId if present
      await admin
        .from("payments")
        .update({
          razorpay_payment_id:
            params.paymentId ?? existingPayment.razorpay_payment_id ?? null,
          status: "paid",
          ...(params.rawPayload !== undefined
            ? { raw_payload: params.rawPayload }
            : {}),
          updated_at: now,
        })
        .eq("razorpay_order_id", params.orderId);
    } else {
      const amount = Number(process.env.RAZORPAY_PLAN_AMOUNT_PAISE || 49900);
      const currency = process.env.RAZORPAY_PLAN_CURRENCY || "INR";
      await admin.from("payments").insert({
        user_id: resolvedUserId,
        razorpay_order_id: params.orderId,
        razorpay_payment_id: params.paymentId ?? null,
        amount,
        currency,
        status: "paid",
        raw_payload: params.rawPayload ?? {},
        updated_at: now,
      });
    }
  }

  const { data: existingProfile } = await admin
    .from("profiles")
    .select("is_pro, pro_unlocked_at")
    .eq("id", resolvedUserId)
    .maybeSingle();

  // Updating profiles.is_pro emits a Postgres Realtime event to the signed-in client
  await admin
    .from("profiles")
    .update({
      is_pro: true,
      pro_unlocked_at: existingProfile?.pro_unlocked_at || now,
      ...(params.orderId ? { razorpay_order_id: params.orderId } : {}),
      ...(params.paymentId ? { razorpay_payment_id: params.paymentId } : {}),
      updated_at: now,
    })
    .eq("id", resolvedUserId);

  await admin
    .from("scans")
    .update({ is_unlocked: true })
    .eq("user_id", resolvedUserId);

  return { ok: true, userId: resolvedUserId };
}

export async function handleCreateRazorpayOrder(request: Request) {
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

  const keyId =
    process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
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
    await admin
      .from("profiles")
      .upsert(
        { id: user.id, email: user.email ?? null },
        { onConflict: "id", ignoreDuplicates: true }
      );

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

export async function handleVerifyRazorpayPayment(request: Request) {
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

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    return NextResponse.json(
      { error: "RAZORPAY_KEY_SECRET is not configured on the server." },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    razorpay_order_id?: string;
    razorpay_payment_id?: string;
    razorpay_signature?: string;
  } | null;

  const orderId = body?.razorpay_order_id?.trim();
  const paymentId = body?.razorpay_payment_id?.trim();
  const signature = body?.razorpay_signature?.trim();

  if (!orderId || !paymentId || !signature) {
    return NextResponse.json(
      { error: "Missing Razorpay payment verification fields." },
      { status: 400 }
    );
  }

  const valid = verifyRazorpayPaymentSignature({
    orderId,
    paymentId,
    signature,
    secret: keySecret,
  });

  if (!valid) {
    return NextResponse.json(
      { error: "Invalid payment signature" },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin client unavailable" },
      { status: 503 }
    );
  }

  const { data: existingOrder } = await admin
    .from("payments")
    .select("user_id")
    .eq("razorpay_order_id", orderId)
    .maybeSingle();

  if (existingOrder?.user_id && existingOrder.user_id !== user.id) {
    return NextResponse.json(
      { error: "Payment order does not belong to this account." },
      { status: 403 }
    );
  }

  const unlocked = await unlockUserPro({
    userId: user.id,
    orderId,
    paymentId,
    rawPayload: {
      verifiedVia: "checkout",
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      signatureVerified: true,
    },
  });

  if (!unlocked.ok) {
    return NextResponse.json(
      { error: unlocked.error || "Failed to unlock account" },
      { status: unlocked.status || 500 }
    );
  }

  return NextResponse.json({
    verified: true,
    isPro: true,
    orderId,
    paymentId,
  });
}

export async function handleRazorpayWebhook(request: Request) {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "RAZORPAY_WEBHOOK_SECRET is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  if (!verifyRazorpayWebhookSignature({ rawBody, signature, secret: webhookSecret })) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let event: {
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
      order?: {
        entity?: {
          id?: string;
          notes?: {
            userId?: string;
          };
        };
      };
    };
  };

  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid webhook JSON" }, { status: 400 });
  }

  const eventName = event.event || "";
  if (eventName !== "payment.captured" && eventName !== "order.paid") {
    return NextResponse.json({ received: true, ignored: eventName });
  }

  const paymentEntity = event.payload?.payment?.entity;
  const orderEntity = event.payload?.order?.entity;
  const orderId = paymentEntity?.order_id || orderEntity?.id;
  const paymentId = paymentEntity?.id;
  const notesUserId =
    paymentEntity?.notes?.userId || orderEntity?.notes?.userId;

  const unlocked = await unlockUserPro({
    userId: notesUserId,
    orderId,
    paymentId,
    rawPayload: event,
  });

  if (!unlocked.ok) {
    return NextResponse.json(
      { error: unlocked.error || "Failed to unlock Pro status" },
      { status: unlocked.status || 500 }
    );
  }

  return NextResponse.json({ received: true, unlocked: true });
}
