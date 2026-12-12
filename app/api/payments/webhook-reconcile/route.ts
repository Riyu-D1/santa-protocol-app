import { NextResponse } from "next/server";
import { z } from "zod";
import { reconcilePayments } from "@/lib/agents/treasurer";
import { adminGate, paymentFeatureGate, treasurerErrorResponse } from "../http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z
  .object({
    paymentId: z.string().min(1).optional(),
    gameId: z.string().uuid().optional()
  })
  .refine((value) => Boolean(value.paymentId || value.gameId), {
    message: "paymentId or gameId is required"
  });

export async function POST(request: Request) {
  const featureOff = paymentFeatureGate();
  if (featureOff) return featureOff;

  const denied = adminGate(request);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "paymentId or gameId is required" }, { status: 400 });
  }

  try {
    const payments = await reconcilePayments(parsed.data);
    return NextResponse.json({
      ok: true,
      payments: payments.map((payment) => ({
        ...payment,
        label: payment.label,
        money_moved: payment.money_moved
      }))
    });
  } catch (error) {
    return treasurerErrorResponse(error);
  }
}
