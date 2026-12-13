import { env } from "../config/env.js";
import { AppError, tooMany } from "../lib/errors.js";
import { UsageCounter } from "../models/index.js";
import { getPlan } from "./settings.js";
import { dayKey } from "./rewards.js";

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export function searchProvider(): "tavily" | "brave" | "searxng" | null {
  const e = env();
  const p = e.SEARCH_PROVIDER;
  if (p === "tavily" && e.TAVILY_API_KEY) return "tavily";
  if (p === "brave" && e.BRAVE_SEARCH_API_KEY) return "brave";
  if (p === "searxng" && e.SEARXNG_URL) return "searxng";
  if (p && p !== "auto") return null;
  if (e.TAVILY_API_KEY) return "tavily";
  if (e.BRAVE_SEARCH_API_KEY) return "brave";
  if (e.SEARXNG_URL) return "searxng";
  return null;
}

export function searchAvailable() {
  return searchProvider() !== null;
}

const clean = (v: unknown, max = 600) =>
  String(v ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

function httpUrl(u: unknown) {
  try {
    const url = new URL(String(u));
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function searchWeb(query: string, language: "en" | "fr" | "auto" = "auto", signal?: AbortSignal): Promise<SearchResult[]> {
  const e = env();
  const provider = searchProvider();
  if (!provider) throw new AppError(503, "search_unavailable", "Web search is not configured on this server");
  const q = query.replace(/\s+/g, " ").trim().slice(0, 380);
  const count = Math.min(10, Math.max(1, e.SEARCH_RESULTS));
  const timeout = AbortSignal.timeout(12_000);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let raw: { title: unknown; url: unknown; snippet: unknown }[] = [];
  let res: Response;
  if (provider === "tavily") {
    res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      signal: sig,
      headers: { "content-type": "application/json", authorization: `Bearer ${e.TAVILY_API_KEY}` },
      body: JSON.stringify({ query: q, max_results: count, search_depth: "basic", include_answer: false })
    });
    if (res.ok) raw = ((await res.json()) as any).results?.map((r: any) => ({ title: r.title, url: r.url, snippet: r.content })) || [];
  } else if (provider === "brave") {
    const u = new URL("https://api.search.brave.com/res/v1/web/search");
    u.searchParams.set("q", q);
    u.searchParams.set("count", String(count));
    if (language !== "auto") u.searchParams.set("search_lang", language);
    res = await fetch(u, { signal: sig, headers: { accept: "application/json", "x-subscription-token": e.BRAVE_SEARCH_API_KEY } });
    if (res.ok) raw = ((await res.json()) as any).web?.results?.map((r: any) => ({ title: r.title, url: r.url, snippet: [r.description, ...(r.extra_snippets || [])].join(" ") })) || [];
  } else {
    const u = new URL("/search", e.SEARXNG_URL);
    u.searchParams.set("q", q);
    u.searchParams.set("format", "json");
    if (language !== "auto") u.searchParams.set("language", language);
    res = await fetch(u, { signal: sig, headers: { accept: "application/json" } });
    if (res.ok) raw = ((await res.json()) as any).results?.map((r: any) => ({ title: r.title, url: r.url, snippet: r.content })) || [];
  }
  if (!res.ok) throw new AppError(502, "search_failed", `Web search failed (${res.status})`);
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const r of raw) {
    const url = httpUrl(r.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ title: clean(r.title, 200) || url, url, snippet: clean(r.snippet, 900) });
    if (out.length >= count) break;
  }
  return out;
}

export async function consumeSearch(user: any) {
  const plan = await getPlan(user.plan);
  const limit = plan.webSearchPerDay;
  if (limit <= 0) throw new AppError(403, "plan_upgrade_required", "Web search is not included in your plan");
  const day = dayKey();
  const doc = await UsageCounter.findOneAndUpdate(
    { userId: user._id, kind: "search", day, count: { $lt: limit } },
    { $inc: { count: 1 } },
    { new: true }
  ).lean<any>().catch(() => null);
  if (doc) return { used: doc.count, limit };
  const created = await UsageCounter.updateOne({ userId: user._id, kind: "search", day }, { $setOnInsert: { count: 1 } }, { upsert: true }).catch(() => null);
  if (created?.upsertedCount) return { used: 1, limit };
  throw tooMany("search_quota_exceeded", `You have used your ${limit} web searches for today`);
}

export async function searchUsage(user: any) {
  const plan = await getPlan(user.plan);
  const doc = await UsageCounter.findOne({ userId: user._id, kind: "search", day: dayKey() }).lean<any>();
  return { used: doc?.count || 0, limit: plan.webSearchPerDay };
}

export function searchContext(results: SearchResult[], query: string) {
  const date = new Date().toISOString().slice(0, 10);
  const lines = results.map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}\n${r.snippet}`);
  return [
    `Web search results for "${query.slice(0, 200)}" (retrieved ${date}). Use them to answer with up-to-date information.`,
    "Cite the sources you use inline with their number in square brackets, like [1] or [2]. Only cite sources listed below. If the results do not answer the question, say so and answer from general knowledge, noting it may be outdated.",
    "",
    ...lines
  ].join("\n");
}
