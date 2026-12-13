import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import { unavailable } from "../../lib/errors.js";

type Rate = { rate: number; at: number; source: string };

let cached: Rate | null = null;
let pending: Promise<Rate> | null = null;
let fetcher: (url: string) => Promise<any> = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

const TTL = 3600_000;

const SOURCES: { name: string; url: string; pick: (j: any) => unknown }[] = [
  { name: "open.er-api.com", url: "https://open.er-api.com/v6/latest/USD", pick: (j) => j?.rates?.BRL },
  { name: "frankfurter.dev", url: "https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL", pick: (j) => j?.rates?.BRL }
];

export function setFxFetcher(f: ((url: string) => Promise<any>) | null) {
  fetcher = f ?? (async (url) => (await fetch(url, { signal: AbortSignal.timeout(8000) })).json());
  cached = null;
  pending = null;
}

async function fetchRate(): Promise<Rate> {
  for (const src of SOURCES) {
    try {
      const value = Number(src.pick(await fetcher(src.url)));
      if (Number.isFinite(value) && value > 0.5 && value < 100) return { rate: value, at: Date.now(), source: src.name };
    } catch (err) {
      logger.warn({ source: src.name, err: (err as Error).message }, "exchange rate source failed");
    }
  }
  throw new Error("no exchange rate source answered");
}

export async function usdToBrl(): Promise<Rate> {
  if (cached && Date.now() - cached.at < TTL) return cached;
  pending ??= fetchRate()
    .then((r) => (cached = r))
    .finally(() => {
      pending = null;
    });
  try {
    return await pending;
  } catch {
    if (cached) return cached;
    const fallback = env().BRL_RATE_FALLBACK;
    if (fallback > 0) return { rate: fallback, at: Date.now(), source: "fallback" };
    throw unavailable("exchange_rate_unavailable", "The exchange rate is not available right now");
  }
}

export async function brlAmount(usdCents: number) {
  const r = await usdToBrl();
  const rate = r.rate * (1 + env().BRL_RATE_MARGIN_PERCENT / 100);
  return { brlCents: Math.ceil(usdCents * rate), rate: Math.round(rate * 10000) / 10000, source: r.source, at: new Date(r.at).toISOString() };
}
