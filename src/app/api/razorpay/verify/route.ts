import { handleVerifyRazorpayPayment } from "@/lib/razorpay";

export async function POST(request: Request) {
  return handleVerifyRazorpayPayment(request);
}
