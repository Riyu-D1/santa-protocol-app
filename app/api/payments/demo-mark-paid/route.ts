import { NextResponse } from "next/server";
import { z } from "zod";
import { loadEnv } from "@/lib/config/env";
import { markDemoPaid } from "@/lib/agents/treasurer";
import { adminGate, paymentFeatureGate, treasurerErrorResponse } from "../http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  paymentId: z.string().min(1)
});

export async function POST(request: Request) {
  const featureOff = paymentFeatureGate();
  if (featureOff) return featureOff;

  const denied = adminGate(request);
  if (denied) return denied;

  const env = loadEnv();
  if (!env.DEMO_MODE) {
    return NextResponse.json(
      { ok: false, error: "Payments demo mode is off", label: "MOCK", money_moved: false },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "paymentId is required" }, { status: 400 });
  }

  try {
    const payment = await markDemoPaid(parsed.data.paymentId, { demoMode: true });
    return NextResponse.json({ ok: true, payment, label: "MOCK", money_moved: false });
  } catch (error) {
    return treasurerErrorResponse(error);
  }
}
