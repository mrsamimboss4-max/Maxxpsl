import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { NextResponse } from "next/server";
import {
  computeProExpiresAt,
  getPlanAmountForCurrency,
  isValidProPlanId,
  PRO_PLANS,
  resolveServerBillingCurrency,
  type BillingCurrency,
  type ProPlanId,
} from "@/lib/plans";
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

function matchesExpectedPlanAmount(
  planId: ProPlanId,
  amount: number,
  currency: string
): boolean {
  const plan = PRO_PLANS[planId];
  const upper = currency.toUpperCase();
  if (upper === "INR") return amount === plan.inrPaise;
  if (upper === "USD") return amount === plan.usdCents;
  return false;
}

export async function unlockUserPro(params: {
  userId?: string | null;
  userEmail?: string | null;
  orderId?: string | null;
  paymentId?: string | null;
  planId?: ProPlanId;
  paidAmount?: number;
  paidCurrency?: string;
  rawPayload?: unknown;
}): Promise<{
  ok: boolean;
  error?: string;
  status?: number;
  userId?: string;
  planId?: ProPlanId;
  proExpiresAt?: string | null;
}> {
  const admin = getSupabaseAdminClient();
  if (!admin) {
    return {
      ok: false,
      error: "Supabase admin client unavailable",
      status: 503,
    };
  }

  let resolvedUserId = params.userId || null;
  let resolvedPlanId: ProPlanId = params.planId || "pro_lifetime";
  let existingOrderRow: {
    user_id?: string;
    amount?: number;
    currency?: string;
    plan_id?: string | null;
    raw_payload?: Record<string, unknown> | null;
    razorpay_payment_id?: string | null;
  } | null = null;

  if (params.orderId) {
    const { data, error } = await admin
      .from("payments")
      .select("user_id, amount, currency, plan_id, raw_payload, razorpay_payment_id")
      .eq("razorpay_order_id", params.orderId)
      .maybeSingle();

    if (!error && data) {
      existingOrderRow = data;
    } else if (error) {
      // Legacy fallback if plan_id column was not migrated yet
      const { data: legacyData } = await admin
        .from("payments")
        .select("user_id, amount, currency, raw_payload, razorpay_payment_id")
        .eq("razorpay_order_id", params.orderId)
        .maybeSingle();
      existingOrderRow = legacyData;
    }

    if (existingOrderRow) {
      if (!resolvedUserId && existingOrderRow.user_id) {
        resolvedUserId = existingOrderRow.user_id;
      }

      const storedPlan =
        existingOrderRow.plan_id ??
        (existingOrderRow.raw_payload?.notes as { planId?: unknown } | undefined)
          ?.planId ??
        existingOrderRow.raw_payload?.planId;

      if (isValidProPlanId(storedPlan)) {
        if (params.planId && params.planId !== storedPlan) {
          return {
            ok: false,
            error: "Plan mismatch for this payment order.",
            status: 400,
          };
        }
        resolvedPlanId = storedPlan;
      }

      if (
        typeof existingOrderRow.amount === "number" &&
        typeof existingOrderRow.currency === "string" &&
        !matchesExpectedPlanAmount(
          resolvedPlanId,
          existingOrderRow.amount,
          existingOrderRow.currency
        )
      ) {
        return {
          ok: false,
          error: "Order amount does not match plan pricing.",
          status: 400,
        };
      }
    }
  }

  if (
    typeof params.paidAmount === "number" &&
    typeof params.paidCurrency === "string" &&
    !matchesExpectedPlanAmount(
      resolvedPlanId,
      params.paidAmount,
      params.paidCurrency
    )
  ) {
    return {
      ok: false,
      error: "Captured payment amount does not match selected plan.",
      status: 400,
    };
  }

  if (!resolvedUserId) {
    return { ok: false, error: "Unable to resolve userId", status: 400 };
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const proExpiresAt = computeProExpiresAt(resolvedPlanId, nowDate);

  // Ensure profile row exists without overwriting existing Pro state
  const { error: upsertProfileErr } = await admin
    .from("profiles")
    .upsert(
      {
        id: resolvedUserId,
        ...(params.userEmail ? { email: params.userEmail } : {}),
      },
      { onConflict: "id", ignoreDuplicates: true }
    );

  if (upsertProfileErr) {
    const { data: checkExisting } = await admin
      .from("profiles")
      .select("id")
      .eq("id", resolvedUserId)
      .maybeSingle();

    if (!checkExisting) {
      console.error("[razorpay] Failed to ensure profile row:", {
        userId: resolvedUserId,
        error: upsertProfileErr.message,
      });
      return {
        ok: false,
        error: `Profile initialization failed: ${upsertProfileErr.message}`,
        status: 500,
      };
    }
  }

  if (params.orderId) {
    if (existingOrderRow) {
      const { error: paymentUpdateErr } = await admin
        .from("payments")
        .update({
          razorpay_payment_id:
            params.paymentId ?? existingOrderRow.razorpay_payment_id ?? null,
          status: "paid",
          ...(params.rawPayload !== undefined
            ? {
                raw_payload: {
                  ...(typeof existingOrderRow.raw_payload === "object" &&
                  existingOrderRow.raw_payload
                    ? existingOrderRow.raw_payload
                    : {}),
                  ...(typeof params.rawPayload === "object" && params.rawPayload
                    ? (params.rawPayload as Record<string, unknown>)
                    : { webhook: params.rawPayload }),
                  planId: resolvedPlanId,
                  proExpiresAt,
                },
              }
            : {}),
          updated_at: now,
        })
        .eq("razorpay_order_id", params.orderId);

      if (paymentUpdateErr) {
        console.error("[razorpay] Failed to update payments row:", {
          orderId: params.orderId,
          error: paymentUpdateErr.message,
        });
      }
    } else {
      const fallbackCurrency: BillingCurrency =
        params.paidCurrency?.toUpperCase() === "INR" ? "INR" : "USD";
      const planMoney = getPlanAmountForCurrency(resolvedPlanId, fallbackCurrency);
      const insertPayload: Record<string, unknown> = {
        user_id: resolvedUserId,
        plan_id: resolvedPlanId,
        razorpay_order_id: params.orderId,
        razorpay_payment_id: params.paymentId ?? null,
        amount: params.paidAmount ?? planMoney.amount,
        currency: params.paidCurrency ?? planMoney.currency,
        status: "paid",
        raw_payload: params.rawPayload ?? { planId: resolvedPlanId, proExpiresAt },
        updated_at: now,
      };
      const { error: insertErr } = await admin
        .from("payments")
        .insert(insertPayload);
      if (insertErr) {
        delete insertPayload.plan_id;
        const { error: legacyInsertErr } = await admin
          .from("payments")
          .insert(insertPayload);
        if (legacyInsertErr) {
          console.error("[razorpay] Failed to insert payments row:", {
            orderId: params.orderId,
            primaryError: insertErr.message,
            fallbackError: legacyInsertErr.message,
          });
        }
      }
    }
  }

  const { data: existingProfile } = await admin
    .from("profiles")
    .select("pro_unlocked_at")
    .eq("id", resolvedUserId)
    .maybeSingle();

  // Updating profiles emits a Postgres Realtime event to the signed-in client.
  // Verify explicitly via .select(...) that a row was actually updated to is_pro=true.
  const fullProfileUpdate = {
    is_pro: true,
    pro_plan: resolvedPlanId,
    pro_expires_at: proExpiresAt,
    pro_unlocked_at: existingProfile?.pro_unlocked_at || now,
    ...(params.orderId ? { razorpay_order_id: params.orderId } : {}),
    ...(params.paymentId ? { razorpay_payment_id: params.paymentId } : {}),
    updated_at: now,
  };

  let persistedRow: { id?: string; is_pro?: boolean } | null = null;
  let lastProfileError: string | null = null;

  const { data: updatedFull, error: profileUpdateErr } = await admin
    .from("profiles")
    .update(fullProfileUpdate)
    .eq("id", resolvedUserId)
    .select("id, is_pro")
    .maybeSingle();

  if (!profileUpdateErr && updatedFull?.is_pro) {
    persistedRow = updatedFull;
  } else {
    lastProfileError = profileUpdateErr?.message || "No matching profile row updated";

    // Fallback 1: if pro_plan / pro_expires_at columns have not been migrated yet
    const { data: updatedLegacy, error: legacyErr } = await admin
      .from("profiles")
      .update({
        is_pro: true,
        pro_unlocked_at: existingProfile?.pro_unlocked_at || now,
        ...(params.orderId ? { razorpay_order_id: params.orderId } : {}),
        ...(params.paymentId ? { razorpay_payment_id: params.paymentId } : {}),
        updated_at: now,
      })
      .eq("id", resolvedUserId)
      .select("id, is_pro")
      .maybeSingle();

    if (!legacyErr && updatedLegacy?.is_pro) {
      persistedRow = updatedLegacy;
    } else {
      lastProfileError =
        legacyErr?.message || lastProfileError || "Fallback profile update failed";

      // Fallback 2: minimal is_pro update
      const { data: updatedMin, error: minErr } = await admin
        .from("profiles")
        .update({ is_pro: true })
        .eq("id", resolvedUserId)
        .select("id, is_pro")
        .maybeSingle();

      if (!minErr && updatedMin?.is_pro) {
        persistedRow = updatedMin;
      } else {
        lastProfileError = minErr?.message || lastProfileError;
      }
    }
  }

  if (!persistedRow?.is_pro) {
    console.error("[razorpay] Profile Pro unlock failed:", {
      userId: resolvedUserId,
      orderId: params.orderId,
      planId: resolvedPlanId,
      error: lastProfileError,
    });
    return {
      ok: false,
      error: `Failed to activate Pro status in database: ${lastProfileError || "unknown error"}`,
      status: 500,
    };
  }

  const { error: scansUnlockErr } = await admin
    .from("scans")
    .update({ is_unlocked: true })
    .eq("user_id", resolvedUserId);

  if (scansUnlockErr) {
    console.error("[razorpay] Non-fatal scan unlock error:", scansUnlockErr.message);
  }

  return {
    ok: true,
    userId: resolvedUserId,
    planId: resolvedPlanId,
    proExpiresAt,
  };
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
      { error: "Payment credentials are not configured on the server." },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    plan_id?: unknown;
    timeZone?: string;
    scanId?: string;
    locale?: string;
  };

  const planId: ProPlanId =
    body.plan_id === undefined
      ? "pro_lifetime"
      : isValidProPlanId(body.plan_id)
        ? body.plan_id
        : (null as unknown as ProPlanId);

  if (!planId) {
    return NextResponse.json(
      { error: "Invalid plan_id selected." },
      { status: 400 }
    );
  }

  // Strictly resolve currency server-side from Vercel country header (IN -> INR, else USD),
  // falling back to client timeZone only if x-vercel-ip-country header is missing
  const resolvedCurrency = resolveServerBillingCurrency(
    request.headers,
    body.timeZone
  );
  const { amount, currency } = getPlanAmountForCurrency(planId, resolvedCurrency);

  const razorpay = new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });

  const order = (await razorpay.orders.create({
    amount,
    currency,
    receipt: `psl_${user.id.slice(0, 8)}_${Date.now()}`,
    notes: {
      userId: user.id,
      planId,
      scanId: body.scanId || "",
      locale: body.locale || "en",
    },
  })) as { id: string; amount: number | string; currency: string };

  const admin = getSupabaseAdminClient();
  if (admin) {
    await admin
      .from("profiles")
      .upsert(
        { id: user.id, email: user.email ?? null },
        { onConflict: "id", ignoreDuplicates: true }
      );

    const paymentRow: Record<string, unknown> = {
      user_id: user.id,
      plan_id: planId,
      razorpay_order_id: order.id,
      amount,
      currency,
      status: "created",
      raw_payload: order,
    };

    const { error: insertErr } = await admin.from("payments").insert(paymentRow);
    if (insertErr) {
      delete paymentRow.plan_id;
      const { error: legacyInsertErr } = await admin
        .from("payments")
        .insert(paymentRow);
      if (legacyInsertErr) {
        console.error("[razorpay] Failed to log created payment order:", {
          orderId: order.id,
          primaryError: insertErr.message,
          fallbackError: legacyInsertErr.message,
        });
      }
    }
  }

  return NextResponse.json({
    orderId: order.id,
    amount: Number(order.amount),
    currency: order.currency,
    keyId,
    planId,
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
  const keyId =
    process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  if (!keySecret) {
    return NextResponse.json(
      { error: "Payment secret is not configured on the server." },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    razorpay_order_id?: string;
    razorpay_payment_id?: string;
    razorpay_signature?: string;
    plan_id?: unknown;
    timeZone?: string;
  } | null;

  const orderId = body?.razorpay_order_id?.trim();
  const paymentId = body?.razorpay_payment_id?.trim();
  const signature = body?.razorpay_signature?.trim();

  if (!orderId || !paymentId || !signature) {
    return NextResponse.json(
      { error: "Missing payment verification fields." },
      { status: 400 }
    );
  }

  if (body?.plan_id !== undefined && !isValidProPlanId(body.plan_id)) {
    return NextResponse.json({ error: "Invalid plan_id." }, { status: 400 });
  }

  const requestedPlanId = isValidProPlanId(body?.plan_id)
    ? body.plan_id
    : undefined;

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

  let existingOrder: {
    user_id?: string;
    amount?: number;
    currency?: string;
    plan_id?: string | null;
    raw_payload?: Record<string, unknown> | null;
  } | null = null;

  const { data: fetchedRow, error: orderQueryErr } = await admin
    .from("payments")
    .select("user_id, amount, currency, plan_id, raw_payload")
    .eq("razorpay_order_id", orderId)
    .maybeSingle();

  if (!orderQueryErr && fetchedRow) {
    existingOrder = fetchedRow;
  } else if (orderQueryErr) {
    const { data: legacyRow } = await admin
      .from("payments")
      .select("user_id, amount, currency, raw_payload")
      .eq("razorpay_order_id", orderId)
      .maybeSingle();
    existingOrder = legacyRow;
  }

  if (existingOrder?.user_id && existingOrder.user_id !== user.id) {
    return NextResponse.json(
      { error: "Payment order does not belong to this account." },
      { status: 403 }
    );
  }

  const storedPlan =
    existingOrder?.plan_id ??
    (existingOrder?.raw_payload as { notes?: { planId?: unknown } } | null)
      ?.notes?.planId;
  let resolvedPlanId: ProPlanId = isValidProPlanId(storedPlan)
    ? storedPlan
    : requestedPlanId || "pro_lifetime";

  if (requestedPlanId && requestedPlanId !== resolvedPlanId) {
    return NextResponse.json(
      { error: "Plan mismatch for this payment order." },
      { status: 400 }
    );
  }

  let verifiedAmount: number | undefined =
    typeof existingOrder?.amount === "number" ? existingOrder.amount : undefined;
  let verifiedCurrency: string | undefined =
    typeof existingOrder?.currency === "string"
      ? existingOrder.currency
      : undefined;

  if (keyId) {
    try {
      const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
      const fetchedOrder = (await razorpay.orders.fetch(orderId)) as {
        amount?: number | string;
        currency?: string;
        notes?: { planId?: unknown; userId?: unknown };
      };
      if (typeof fetchedOrder.notes?.userId === "string" && fetchedOrder.notes.userId && fetchedOrder.notes.userId !== user.id) {
        return NextResponse.json(
          { error: "Payment order does not belong to this account." },
          { status: 403 }
        );
      }
      if (!isValidProPlanId(storedPlan) && isValidProPlanId(fetchedOrder.notes?.planId)) {
        if (requestedPlanId && requestedPlanId !== fetchedOrder.notes.planId) {
          return NextResponse.json(
            { error: "Plan mismatch for this payment order." },
            { status: 400 }
          );
        }
        resolvedPlanId = fetchedOrder.notes.planId;
      }
      if (typeof fetchedOrder.amount === "number" || typeof fetchedOrder.amount === "string") {
        verifiedAmount = Number(fetchedOrder.amount);
      }
      if (typeof fetchedOrder.currency === "string") {
        verifiedCurrency = fetchedOrder.currency;
      }
    } catch {
      // Fallback to payments.fetch if orders.fetch fails transiently
      if (verifiedAmount === undefined || !verifiedCurrency) {
        try {
          const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
          const fetchedPayment = (await razorpay.payments.fetch(paymentId)) as {
            amount?: number | string;
            currency?: string;
            order_id?: string;
          };
          if (!fetchedPayment.order_id || fetchedPayment.order_id === orderId) {
            if (typeof fetchedPayment.amount === "number" || typeof fetchedPayment.amount === "string") {
              verifiedAmount = Number(fetchedPayment.amount);
            }
            if (typeof fetchedPayment.currency === "string") {
              verifiedCurrency = fetchedPayment.currency;
            }
          }
        } catch {
          // Rely on stored order amount verified at creation
        }
      }
    }
  }

  if (typeof verifiedAmount !== "number" || !verifiedCurrency) {
    return NextResponse.json(
      { error: "Unable to verify captured payment amount with payment gateway." },
      { status: 502 }
    );
  }

  // Validate exact server plan pricing in the currency the Razorpay order was issued in (INR or USD)
  if (!matchesExpectedPlanAmount(resolvedPlanId, verifiedAmount, verifiedCurrency)) {
    return NextResponse.json(
      { error: "Payment currency or amount does not match server plan pricing." },
      { status: 400 }
    );
  }

  const unlocked = await unlockUserPro({
    userId: user.id,
    userEmail: user.email ?? null,
    orderId,
    paymentId,
    planId: resolvedPlanId,
    paidAmount: verifiedAmount,
    paidCurrency: verifiedCurrency,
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
    planId: unlocked.planId,
    proExpiresAt: unlocked.proExpiresAt ?? null,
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
          amount?: number;
          currency?: string;
          status?: string;
          notes?: {
            userId?: string;
            planId?: string;
          };
        };
      };
      order?: {
        entity?: {
          id?: string;
          amount?: number;
          currency?: string;
          notes?: {
            userId?: string;
            planId?: string;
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
  let notesUserId =
    paymentEntity?.notes?.userId || orderEntity?.notes?.userId;
  const rawPlanId =
    paymentEntity?.notes?.planId || orderEntity?.notes?.planId;
  let planId = isValidProPlanId(rawPlanId) ? rawPlanId : undefined;

  if (orderId && (!notesUserId || !planId)) {
    const keyId =
      process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (keyId && keySecret) {
      try {
        const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
        const fetchedOrder = (await razorpay.orders.fetch(orderId)) as {
          notes?: { userId?: string; planId?: unknown };
        };
        if (!notesUserId && typeof fetchedOrder.notes?.userId === "string") {
          notesUserId = fetchedOrder.notes.userId;
        }
        if (!planId && isValidProPlanId(fetchedOrder.notes?.planId)) {
          planId = fetchedOrder.notes.planId;
        }
      } catch {
        // Ignore transient Razorpay API failure during webhook handling
      }
    }
  }

  const rawAmount = paymentEntity?.amount ?? orderEntity?.amount;
  const paidAmount =
    typeof rawAmount === "number" || typeof rawAmount === "string"
      ? Number(rawAmount)
      : undefined;
  const paidCurrency = paymentEntity?.currency || orderEntity?.currency;

  const unlocked = await unlockUserPro({
    userId: notesUserId,
    orderId,
    paymentId,
    planId,
    paidAmount: Number.isFinite(paidAmount) ? paidAmount : undefined,
    paidCurrency,
    rawPayload: event,
  });

  if (!unlocked.ok) {
    return NextResponse.json(
      { error: unlocked.error || "Failed to unlock Pro status" },
      { status: unlocked.status || 500 }
    );
  }

  return NextResponse.json({
    received: true,
    unlocked: true,
    planId: unlocked.planId,
    proExpiresAt: unlocked.proExpiresAt ?? null,
  });
}
