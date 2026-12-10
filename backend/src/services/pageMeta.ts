import { env } from "../config/env.js";
import { Assistant, SharedConversation } from "../models/index.js";

export interface PageMeta {
  title: string;
  description: string;
  url: string;
  image?: string;
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function clip(v: string, n: number) {
  const s = v.replace(/[`*_#>\[\]]/g, "").replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

export async function pageMeta(pathname: string): Promise<PageMeta | null> {
  const base = env().APP_URL.replace(/\/$/, "");
  const share = pathname.match(/^\/s\/([A-Za-z0-9_-]{4,80})\/?$/);
  if (share) {
    const s = await SharedConversation.findOne({ slug: share[1], active: true }).select("title messages authorName").lean<any>();
    if (!s) return null;
    const answer = s.messages.find((m: any) => m.role === "assistant")?.content || "";
    return { title: `${clip(s.title, 80)} · ${env().APP_NAME}`, description: clip(answer, 180) || `A conversation shared from ${env().APP_NAME}`, url: `${base}/s/${share[1]}` };
  }
  const asst = pathname.match(/^\/a\/([A-Za-z0-9_-]{3,90})\/?$/);
  if (asst) {
    const a = await Assistant.findOne({ slug: asst[1], visibility: { $in: ["public", "unlisted"] }, hidden: false }).select("name description emoji").lean<any>();
    if (!a) return null;
    return { title: `${a.emoji} ${clip(a.name, 60)} · ${env().APP_NAME}`, description: clip(a.description, 180) || `Chat with ${a.name} on ${env().APP_NAME}`, url: `${base}/a/${asst[1]}` };
  }
  return null;
}

export function withMeta(html: string, m: PageMeta) {
  const base = env().APP_URL.replace(/\/$/, "");
  const image = m.image || `${base}/icon-512.png`;
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(env().APP_NAME)}" />`,
    `<meta property="og:title" content="${esc(m.title)}" />`,
    `<meta property="og:description" content="${esc(m.description)}" />`,
    `<meta property="og:url" content="${esc(m.url)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta name="twitter:card" content="summary" />`
  ].join("\n    ");
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(m.description)}" />\n    ${tags}`);
}
