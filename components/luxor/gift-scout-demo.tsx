"use client";

import { FormEvent, useMemo, useState } from "react";
import type { GiftScoutCurrency, GiftScoutRunResult, GiftScoutStep } from "@/lib/agents/giftscout/luxor/types";

const currencyOptions: GiftScoutCurrency[] = ["GBP", "USD", "EUR"];

function stepLabel(step: GiftScoutStep): string {
  return step.name.replaceAll("_", " ");
}

function failureStepLabel(step: GiftScoutRunResult["error"]): string {
  return step ? step.step.replaceAll("_", " ") : "unknown";
}

function statusLabel(step: GiftScoutStep): string {
  if (step.status === "simulated") return "SIMULATED";
  return step.status.toUpperCase();
}

function statusClass(step: GiftScoutStep): string {
  if (step.status === "failed") return "border-red-signal text-red-signal";
  if (step.status === "ok") return "border-white/40 text-white";
  if (step.status === "simulated") return "border-white/25 text-white/65";
  return "border-white/15 text-white/45";
}

function formatPrice(price: number, currency: GiftScoutCurrency): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(price);
}

interface GiftScoutDemoProps {
  dotoClassName: string;
  monoClassName: string;
}

export function GiftScoutDemo({ dotoClassName, monoClassName }: GiftScoutDemoProps) {
  const [wish, setWish] = useState("likes hiking, hates clutter");
  const [budget, setBudget] = useState("20");
  const [currency, setCurrency] = useState<GiftScoutCurrency>("GBP");
  const [result, setResult] = useState<GiftScoutRunResult | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const budgetNumber = Number(budget);
  const inputValid = wish.trim().length > 0 && wish.length <= 300 && Number.isFinite(budgetNumber) && budgetNumber >= 1 && budgetNumber <= 500;
  const modeIsLive = result?.mode === "live";

  const totalDuration = useMemo(() => {
    if (!result) return 0;
    return result.steps.reduce((sum, step) => sum + step.durationMs, 0);
  }, [result]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inputValid || running) return;
    setRunning(true);
    setRequestError(null);

    try {
      const response = await fetch("/api/luxor/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wish: wish.trim(), budget: budgetNumber, currency })
      });
      const body = (await response.json()) as GiftScoutRunResult & { error?: { message?: string } };
      if (!response.ok) {
        throw new Error(body.error?.message ?? "Gift Scout could not complete safely.");
      }
      setResult(body);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : "Gift Scout could not complete safely.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[420px_minmax(0,1fr)]">
      <section aria-labelledby="gift-scout-controls" className="min-w-0 self-start rounded-2xl border border-line bg-snow p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="gift-scout-controls" className="text-lg font-semibold tracking-tight text-ink">
            Wish profile
          </h2>
          <span className={`${dotoClassName} rounded-full border border-line px-3 py-1 text-[11px] uppercase text-neutral-600`}>
            Input
          </span>
        </div>
        <p className="mt-2 text-base leading-7 text-neutral-600 sm:text-sm sm:leading-6">
          The server writes this as JSON data inside the sandbox. It is never interpolated into a shell command.
        </p>

        <form className="mt-6 space-y-5" onSubmit={submit}>
          <div>
            <div className="flex items-end justify-between gap-3">
              <label htmlFor="wish" className="text-sm font-medium text-ink">
                What do they like or dislike?
              </label>
              <span className={`${monoClassName} text-xs tabular-nums text-neutral-500`}>{wish.length}/300</span>
            </div>
            <textarea
              id="wish"
              value={wish}
              onChange={(event) => setWish(event.target.value)}
              maxLength={300}
              rows={4}
              className="mt-2 min-h-28 w-full rounded-lg border border-line bg-white px-3 py-3 text-base leading-6 text-ink outline-none transition-colors duration-150 placeholder:text-neutral-400 focus:border-ink focus:ring-2 focus:ring-ink/10"
              placeholder="likes hiking, hates clutter"
              required
            />
          </div>

          <div className="grid grid-cols-[1fr_132px] gap-3">
            <div>
              <label htmlFor="budget" className="text-sm font-medium text-ink">
                Budget
              </label>
              <input
                id="budget"
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
                inputMode="decimal"
                min={1}
                max={500}
                type="number"
                step="0.01"
                className="mt-2 min-h-11 w-full rounded-lg border border-line bg-white px-3 py-2 text-base text-ink outline-none transition-colors duration-150 focus:border-ink focus:ring-2 focus:ring-ink/10"
                required
              />
            </div>
            <div>
              <label htmlFor="currency" className="text-sm font-medium text-ink">
                Currency
              </label>
              <select
                id="currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value as GiftScoutCurrency)}
                className="mt-2 min-h-11 w-full rounded-lg border border-line bg-white px-3 py-2 text-base text-ink outline-none transition-colors duration-150 focus:border-ink focus:ring-2 focus:ring-ink/10"
              >
                {currencyOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={!inputValid || running}
            className="min-h-11 w-full rounded-full bg-red-signal px-5 py-3 text-sm font-semibold text-white transition duration-150 ease-out hover:bg-red-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-red-signal focus-visible:ring-offset-2 active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-neutral-300 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            {running ? "Running in sandbox…" : "Run in Luxor sandbox"}
          </button>
          {!inputValid ? (
            <p className="text-base leading-6 text-neutral-600 sm:text-sm sm:leading-5">Use a wish up to 300 characters and a budget from 1 to 500.</p>
          ) : null}
          {requestError ? (
            <p role="alert" className="rounded-lg border border-red-signal/40 bg-red-signal/5 px-3 py-2 text-base leading-6 text-red-deep sm:text-sm sm:leading-5">
              {requestError}
            </p>
          ) : null}
        </form>
      </section>

        <section aria-labelledby="execution-proof" className="min-w-0 rounded-2xl border border-night-line bg-night p-5 text-white sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="execution-proof" className="text-lg font-semibold tracking-tight">
                Sandbox proof
              </h2>
              <p className="mt-1 text-sm text-white/55">Create, write, execute, read, terminate.</p>
            </div>
            <div aria-live="polite">
              {result ? (
                <span
                  className={`${dotoClassName} inline-flex min-h-8 items-center gap-2 rounded-full border px-3 py-1 text-[11px] uppercase ${
                    modeIsLive ? "border-red-signal text-white" : "border-white/25 text-white/75"
                  }`}
                >
                  <span aria-hidden="true" className={`h-2 w-2 rounded-full ${modeIsLive ? "bg-red-signal" : "bg-white/45"}`} />
                  {result.label}
                </span>
              ) : (
                <span className={`${dotoClassName} rounded-full border border-white/20 px-3 py-1 text-[11px] uppercase text-white/55`}>
                  Ready
                </span>
              )}
            </div>
          </div>

          <div className={`${monoClassName} mt-4 rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-6 text-white/65`}>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              <span className="break-all">session: {result?.sessionId ?? (result ? "none — simulated" : "not started")}</span>
              <span>steps: {result?.steps.length ?? 0}</span>
              <span className="tabular-nums">logged step time: {totalDuration} ms</span>
            </div>
          </div>

          <ol className="mt-5 space-y-3" aria-label="Luxor execution steps">
            {result ? (
              result.steps.map((step, index) => (
                <li key={step.name} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className={`${dotoClassName} w-8 text-sm text-white/45`}>
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium capitalize text-white">{stepLabel(step)}</p>
                        {step.command ? <p className={`${monoClassName} truncate text-xs text-white/45`}>{step.command}</p> : null}
                      </div>
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-2">
                      <span className={`${monoClassName} text-xs tabular-nums text-white/50`}>{step.durationMs} ms</span>
                      <span className={`${monoClassName} rounded-full border px-2 py-0.5 text-[10px] ${statusClass(step)}`}>
                        {statusLabel(step)}
                      </span>
                    </div>
                  </div>
                  {step.detail ? <p className="mt-2 pl-11 text-sm leading-5 text-white/55">{step.detail}</p> : null}
                </li>
              ))
            ) : (
              ["create sandbox", "write script", "exec", "read results", "terminate"].map((label, index) => (
                <li key={label} className="rounded-xl border border-dashed border-white/10 p-3 text-white/35">
                  <span className={`${dotoClassName} mr-3 text-sm`}>{String(index + 1).padStart(2, "0")}</span>
                  <span className="text-sm capitalize">{label}</span>
                </li>
              ))
            )}
          </ol>
        </section>
      </div>

        <section aria-labelledby="gift-results" className="rounded-2xl border border-line bg-snow p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="gift-results" className="text-lg font-semibold tracking-tight text-ink">
                Three picks under budget
              </h2>
              <p className="mt-1 text-sm text-neutral-600">The agent explains its first failure instead of hiding it.</p>
            </div>
            {result?.mode === "mock" ? (
              <span className={`${dotoClassName} rounded-full border border-line px-3 py-1 text-[11px] uppercase text-neutral-600`}>
                MOCK fixture
              </span>
            ) : null}
          </div>

          {result?.error ? (
            <div role="alert" className="mt-5 rounded-xl border border-red-signal/50 bg-red-signal/5 p-4">
              <p className={`${dotoClassName} text-sm uppercase text-red-deep`}>First failure</p>
              <p className="mt-2 text-sm leading-6 text-ink">{result.error.message}</p>
              <dl className={`${monoClassName} mt-3 grid gap-1 text-xs text-neutral-600`}>
                <div>step: {failureStepLabel(result.error)}</div>
                <div>exit code: {result.error.exitCode ?? "none"}</div>
                {result.error.stderrSummary ? <div>stderr: {result.error.stderrSummary}</div> : null}
              </dl>
            </div>
          ) : null}

          {result ? (
            <>
              <div className="mt-5 grid gap-4 md:grid-cols-3">
                {result.listings.map((listing) => (
                  <article key={`${listing.title}-${listing.url}`} className="flex min-h-48 flex-col rounded-xl border border-line bg-white p-4">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-base font-semibold leading-6 tracking-tight text-ink">{listing.title}</h3>
                      {result.mode === "mock" ? (
                        <span className={`${monoClassName} rounded-full border border-line px-2 py-0.5 text-[10px] text-neutral-500`}>MOCK</span>
                      ) : null}
                    </div>
                    <p className={`${dotoClassName} mt-3 text-2xl leading-none tracking-tight text-ink`}>
                      {formatPrice(listing.price, listing.currency)}
                    </p>
                    <p className="mt-2 text-xs uppercase tracking-[0.14em] text-neutral-500">{listing.merchant}</p>
                    <p className="mt-3 flex-1 text-base leading-7 text-neutral-600 sm:text-sm sm:leading-6">{listing.reason}</p>
                    <div className={`${monoClassName} mt-4 break-all text-xs leading-5 text-neutral-500`}>{listing.url}</div>
                  </article>
                ))}
              </div>
              {result.listings.length === 0 && !result.error ? (
                <p className="mt-5 rounded-xl border border-line bg-paper p-4 text-sm text-neutral-600">No listings came back.</p>
              ) : null}
              <div className="mt-5 rounded-xl border border-line bg-paper p-4">
                <p className={`${dotoClassName} text-xs uppercase text-neutral-500`}>Agent explanation</p>
                <p className="mt-2 text-base leading-7 text-ink sm:text-sm sm:leading-6">{result.explanation}</p>
              </div>
            </>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-line bg-paper p-6 text-base leading-7 text-neutral-600 sm:text-sm sm:leading-6">
              No run yet. Press the red button once; the result will show whether Luxor really created a sandbox or whether the
              deterministic offline fixture answered instead.
            </div>
          )}
        </section>
    </div>
  );
}
