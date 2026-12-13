import { handleCreateRazorpayOrder } from "@/lib/razorpay";

export async function POST(request: Request) {
  return handleCreateRazorpayOrder(request);
}
