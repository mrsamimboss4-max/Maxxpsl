import { handleRazorpayWebhook } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleRazorpayWebhook(request);
}
