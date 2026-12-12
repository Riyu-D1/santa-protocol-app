import { z } from "zod";
import { giftScoutCurrencies } from "./types";

export const giftScoutInputSchema = z
  .object({
    wish: z.string().trim().min(1).max(300),
    budget: z.number().finite().min(1).max(500),
    currency: z.enum(giftScoutCurrencies)
  })
  .strict();
