import { z } from "zod";
import { requireEnv, type EnvSource } from "../../config/env";
import { TreasurerError } from "./errors";

const DEFAULT_LINQ_API_BASE = "https://api.linqapp.com/api/partner/v3";

const linqStatusSchema = z.enum(["requested", "succeeded", "canceled", "expired"]);

const linqPaymentRequestSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  currency: z.string().length(3),
  checkout_url: z.string().url(),
  status: linqStatusSchema,
  paid_at: z.string().nullable().optional()
});

export type LinqPaymentRequest = z.infer<typeof linqPaymentRequestSchema>;

export interface CreateLinqPaymentRequestInput {
  amountMinor: number;
  gameId: string;
  playerId: string;
  idempotencyKey: string;
}

export interface LinqClientOptions {
  fetchImpl?: typeof fetch;
  env?: EnvSource;
}

function endpoint(base: string, path: string): string {
  return `${base.replace(/\/$/, "")}${path}`;
}

async function readLinqBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new TreasurerError("LINQ_RESPONSE_INVALID", "Linq payment request response was not JSON");
  }
}

function rejectLinqStatus(status: number): never {
  if (status === 403) {
    throw new TreasurerError(
      "LINQ_CHARGES_DISABLED",
      "Linq payment request was rejected (403). Charges are not enabled."
    );
  }
  throw new TreasurerError(
    "LINQ_PAYMENT_REQUEST_FAILED",
    `Linq payment request was rejected (${status})`
  );
}

function parseLinqPayment(body: unknown): LinqPaymentRequest {
  const parsed = linqPaymentRequestSchema.safeParse(body);
  if (!parsed.success) {
    throw new TreasurerError("LINQ_RESPONSE_INVALID", "Linq payment request response was not usable");
  }
  return parsed.data;
}

export async function createLinqPaymentRequest(
  input: CreateLinqPaymentRequestInput,
  options: LinqClientOptions = {}
): Promise<LinqPaymentRequest> {
  const env = requireEnv(["LINQ_API_KEY"], options.env);
  const response = await (options.fetchImpl ?? fetch)(
    endpoint(env.LINQ_API_BASE ?? DEFAULT_LINQ_API_BASE, "/payment_requests"),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.LINQ_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey.slice(0, 200)
      },
      body: JSON.stringify({
        amount: input.amountMinor,
        currency: "usd",
        description: "Santa Protocol pot share",
        mode: "payment",
        metadata: {
          game_id: input.gameId,
          player_id: input.playerId,
          purpose: "pot"
        }
      })
    }
  );
  if (!response.ok) rejectLinqStatus(response.status);
  return parseLinqPayment(await readLinqBody(response));
}

export async function retrieveLinqPaymentRequest(
  linqPaymentRequestId: string,
  options: LinqClientOptions = {}
): Promise<LinqPaymentRequest> {
  const env = requireEnv(["LINQ_API_KEY"], options.env);
  const response = await (options.fetchImpl ?? fetch)(
    endpoint(
      env.LINQ_API_BASE ?? DEFAULT_LINQ_API_BASE,
      `/payment_requests/${encodeURIComponent(linqPaymentRequestId)}`
    ),
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${env.LINQ_API_KEY}`
      }
    }
  );
  if (!response.ok) rejectLinqStatus(response.status);
  return parseLinqPayment(await readLinqBody(response));
}
