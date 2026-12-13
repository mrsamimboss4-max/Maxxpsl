import { handleRazorpayWebhook } from "@/lib/razorpay";

export async function POST(request: Request) {
  return handleRazorpayWebhook(request);
}
