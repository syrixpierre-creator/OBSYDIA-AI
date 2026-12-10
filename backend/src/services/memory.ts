import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { Memory } from "../models/index.js";
import { providerManager } from "./ai/providerManager.js";
import { getAiSettings } from "./settings.js";

const CUES = [
  /\b(je m'appelle|mon nom|je suis|j'ai \d+ ans|j'habite|je vis|je travaille|mon métier|ma profession|je préfère|j'aime|je déteste|j'adore|je parle|mon entreprise|ma boutique|mon projet|mes enfants|ma femme|mon mari|souviens[- ]toi|retiens|n'oublie pas|rappelle[- ]toi)\b/i,
  /\b(my name|call me|i am|i'm|i live|i work|my job|i prefer|i like|i love|i hate|i speak|my company|my business|my project|my wife|my husband|my kids|remember that|remember this|don't forget|keep in mind)\b/i
];

export function memoryCandidate(text: string) {
  const t = String(text || "").slice(0, 4000);
  return t.length >= 8 && CUES.some((r) => r.test(t));
}

export function memoryEnabled(user: any) {
  return env().MEMORY_ENABLED && user?.preferences?.memory !== false;
}

export async function memoryPrompt(user: any) {
  if (!memoryEnabled(user)) return "";
  const items = await Memory.find({ userId: user._id }).sort({ updatedAt: -1 }).limit(env().MEMORY_MAX_ITEMS).lean<any[]>();
  if (!items.length) return "";
  return [
    "Long-term memory: facts the user shared in earlier conversations. Use them naturally when relevant. Do not list them unless asked. If the user corrects one, follow the correction.",
    ...items.reverse().map((m) => `- ${m.content}`)
  ].join("\n");
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

export async function saveMemory(userId: unknown, content: string, source: "auto" | "manual") {
  const text = content.replace(/\s+/g, " ").trim().slice(0, 500);
  if (text.length < 3) return null;
  const existing = await Memory.find({ userId }).select("content").lean<any[]>();
  const n = norm(text);
  const dup = existing.find((m) => {
    const o = norm(m.content);
    return o === n || (o.length > 12 && n.includes(o)) || (n.length > 12 && o.includes(n));
  });
  if (dup) {
    if (norm(dup.content).length < n.length) await Memory.updateOne({ _id: dup._id }, { $set: { content: text, source } });
    else await Memory.updateOne({ _id: dup._id }, { $set: { updatedAt: new Date() } });
    return Memory.findById(dup._id).lean();
  }
  const doc = await Memory.create({ userId, content: text, source });
  const max = env().MEMORY_MAX_ITEMS;
  const count = existing.length + 1;
  if (count > max) {
    const old = await Memory.find({ userId, source: "auto" }).sort({ updatedAt: 1 }).limit(count - max).select("_id").lean<any[]>();
    await Memory.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }
  return doc.toObject();
}

export async function extractMemories(user: any, userText: string) {
  if (!memoryEnabled(user) || !memoryCandidate(userText)) return [];
  try {
    const settings = await getAiSettings();
    const existing = await Memory.find({ userId: user._id }).sort({ updatedAt: -1 }).limit(30).lean<any[]>();
    const result = await providerManager.chat({
      model: settings.model,
      maxTokens: 300,
      temperature: 0,
      responseFormat: "json_object",
      messages: [
        {
          role: "system",
          content: [
            "You extract durable personal facts a user reveals about themselves, so an assistant can remember them in future conversations.",
            "Keep only lasting, useful facts: name, profession, location, languages, goals, ongoing projects, stable preferences, explicit 'remember that' requests.",
            "Ignore one-off tasks, questions, temporary moods, secrets, passwords, payment data, health or other sensitive data.",
            "Write each fact as a short third-person sentence in the user's language, e.g. \"Works as a web developer in Dakar.\"",
            "Do not repeat facts already known. Reply with JSON only: {\"memories\": string[]} (empty array if nothing new, at most 3 items)."
          ].join("\n")
        },
        { role: "user", content: `Already known:\n${existing.map((m) => `- ${m.content}`).join("\n") || "(nothing)"}\n\nUser message:\n${userText.slice(0, 3000)}` }
      ]
    });
    let data: any;
    try {
      data = JSON.parse(result.content.replace(/^```(?:json)?|```$/g, "").trim());
    } catch {
      return [];
    }
    const items = (Array.isArray(data?.memories) ? data.memories : []).filter((m: unknown) => typeof m === "string" && m.trim()).slice(0, 3) as string[];
    const saved = [];
    for (const m of items) {
      const doc = await saveMemory(user._id, m, "auto");
      if (doc) saved.push(doc);
    }
    return saved;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "memory extraction failed");
    return [];
  }
}
