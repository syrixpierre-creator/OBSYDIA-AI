import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import pdfmake from "pdfmake";
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, BorderStyle, ShadingType } from "docx";
import PptxGenJS from "pptxgenjs";
import ExcelJS from "exceljs";
import { AppError } from "../lib/errors.js";
import { dataDir, ensureDir } from "../lib/storage.js";
import { UploadedFile } from "../models/index.js";
import { slugify } from "./artifacts.js";

export const DOCUMENT_FORMATS = ["pdf", "docx", "pptx", "xlsx"] as const;
export type DocumentFormat = (typeof DOCUMENT_FORMATS)[number];

export const DOCUMENT_MIME: Record<DocumentFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

export interface DocSection {
  heading?: string;
  paragraphs?: string[];
  bullets?: string[];
  table?: { headers: string[]; rows: string[][] };
}

export interface TextDoc {
  title: string;
  subtitle?: string;
  summary?: string;
  sections: DocSection[];
}

export interface SlideDoc {
  title: string;
  subtitle?: string;
  summary?: string;
  slides: { title: string; bullets?: string[]; notes?: string }[];
}

export interface SheetDoc {
  title: string;
  summary?: string;
  sheets: { name: string; columns: string[]; rows: (string | number | null)[][] }[];
}

const SCHEMAS: Record<DocumentFormat, string> = {
  pdf: `{"title": string, "subtitle"?: string, "summary": string (one sentence describing the document for the chat), "sections": [{"heading"?: string, "paragraphs"?: string[], "bullets"?: string[], "table"?: {"headers": string[], "rows": string[][]}}]}`,
  docx: `{"title": string, "subtitle"?: string, "summary": string (one sentence describing the document for the chat), "sections": [{"heading"?: string, "paragraphs"?: string[], "bullets"?: string[], "table"?: {"headers": string[], "rows": string[][]}}]}`,
  pptx: `{"title": string, "subtitle"?: string, "summary": string (one sentence describing the deck for the chat), "slides": [{"title": string, "bullets": string[] (3 to 6 short points), "notes"?: string (speaker notes)}]}`,
  xlsx: `{"title": string, "summary": string (one sentence describing the workbook for the chat), "sheets": [{"name": string (max 31 chars), "columns": string[], "rows": (string | number | null)[][]}]}`
};

export function documentInstructions(format: DocumentFormat, language: "en" | "fr" | "auto") {
  const lang = language === "fr" ? "French" : language === "en" ? "English" : "the language of the user's request";
  const kind = format === "pptx" ? "a slide presentation" : format === "xlsx" ? "a spreadsheet workbook" : "a well-structured document";
  return [
    `You produce the content of ${kind} that will be rendered into a real ${format.toUpperCase()} file.`,
    `Reply with one JSON object only, no Markdown fences, matching this shape: ${SCHEMAS[format]}.`,
    `Write all text in ${lang}. Plain text only inside strings: no Markdown symbols such as #, ** or backticks.`,
    format === "pptx"
      ? "Create between 5 and 15 slides unless the user asks for a specific number. The first slide content must not repeat the title slide."
      : format === "xlsx"
        ? "Use real numbers (not strings) for numeric cells. Keep each row the same length as columns. Use at most 500 rows per sheet."
        : "Use headings, paragraphs, bullet lists and tables where they help. Be complete and professional. A CV, letter or invoice must follow the usual layout for that type of document.",
    "Never invent personal data the user did not give; use clear placeholders like [Your name] instead."
  ].join("\n");
}

function stripFences(raw: string) {
  const t = raw.trim();
  const fenced = t.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  if (fenced) return fenced[1]!.trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  return start >= 0 && end > start ? t.slice(start, end + 1) : t;
}

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v)).replace(/\*\*|__|`/g, "").slice(0, max);
const arr = <T>(v: unknown, max: number): T[] => (Array.isArray(v) ? (v.slice(0, max) as T[]) : []);

export function parseDocumentJson(format: DocumentFormat, raw: string): TextDoc | SlideDoc | SheetDoc {
  let data: any;
  try {
    data = JSON.parse(stripFences(raw));
  } catch {
    throw new AppError(502, "document_generation_failed", "The AI did not return a valid document structure. Please try again.");
  }
  if (!data || typeof data !== "object") throw new AppError(502, "document_generation_failed", "The AI returned an empty document");
  const title = str(data.title, 200) || "Document";
  if (format === "pptx") {
    const slides = arr<any>(data.slides, 40).map((s) => ({ title: str(s?.title, 200), bullets: arr<unknown>(s?.bullets, 10).map((b) => str(b, 400)).filter(Boolean), notes: str(s?.notes, 3000) }));
    if (!slides.length) throw new AppError(502, "document_generation_failed", "The presentation has no slides");
    return { title, subtitle: str(data.subtitle, 300), summary: str(data.summary, 400), slides };
  }
  if (format === "xlsx") {
    const sheets = arr<any>(data.sheets, 10).map((s, i) => {
      const columns = arr<unknown>(s?.columns, 50).map((c) => str(c, 100));
      const rows = arr<unknown[]>(s?.rows, 2000).map((r) =>
        arr<unknown>(r, 50).map((c) => (typeof c === "number" && Number.isFinite(c) ? c : c === null || c === undefined ? null : str(c, 1000)))
      );
      return { name: (str(s?.name, 31) || `Sheet ${i + 1}`).replace(/[\\/?*[\]:]/g, " "), columns, rows };
    });
    if (!sheets.length) throw new AppError(502, "document_generation_failed", "The workbook has no sheets");
    return { title, summary: str(data.summary, 400), sheets };
  }
  const sections = arr<any>(data.sections, 80).map((s) => ({
    heading: str(s?.heading, 300),
    paragraphs: arr<unknown>(s?.paragraphs, 40).map((p) => str(p, 6000)).filter(Boolean),
    bullets: arr<unknown>(s?.bullets, 60).map((b) => str(b, 1000)).filter(Boolean),
    table:
      s?.table && Array.isArray(s.table.headers)
        ? { headers: arr<unknown>(s.table.headers, 12).map((h) => str(h, 200)), rows: arr<unknown[]>(s.table.rows, 200).map((r) => arr<unknown>(r, 12).map((c) => str(c, 500))) }
        : undefined
  }));
  if (!sections.length) throw new AppError(502, "document_generation_failed", "The document is empty");
  return { title, subtitle: str(data.subtitle, 300), summary: str(data.summary, 400), sections };
}

const require = createRequire(import.meta.url);
let fontsReady = false;

function setupPdfFonts() {
  if (fontsReady) return;
  const dir = path.join(path.dirname(require.resolve("pdfmake/package.json")), "fonts", "Roboto");
  (pdfmake as any).setFonts({
    Roboto: {
      normal: path.join(dir, "Roboto-Regular.ttf"),
      bold: path.join(dir, "Roboto-Medium.ttf"),
      italics: path.join(dir, "Roboto-Italic.ttf"),
      bolditalics: path.join(dir, "Roboto-MediumItalic.ttf")
    }
  });
  (pdfmake as any).setUrlAccessPolicy(() => false);
  (pdfmake as any).setLocalAccessPolicy((p: string) => path.resolve(p).startsWith(dir));
  fontsReady = true;
}

function padRow(row: string[], n: number) {
  const out = row.slice(0, n);
  while (out.length < n) out.push("");
  return out;
}

export async function renderPdf(doc: TextDoc): Promise<Buffer> {
  setupPdfFonts();
  const content: any[] = [{ text: doc.title, style: "title" }];
  if (doc.subtitle) content.push({ text: doc.subtitle, style: "subtitle" });
  for (const s of doc.sections) {
    if (s.heading) content.push({ text: s.heading, style: "h2" });
    for (const p of s.paragraphs || []) content.push({ text: p, style: "p" });
    if (s.bullets?.length) content.push({ ul: s.bullets, style: "list" });
    if (s.table && s.table.headers.length) {
      const n = s.table.headers.length;
      content.push({
        table: {
          headerRows: 1,
          widths: Array(n).fill("*"),
          body: [s.table.headers.map((h) => ({ text: h, style: "th" })), ...s.table.rows.map((r) => padRow(r, n).map((c) => ({ text: c, style: "td" })))]
        },
        layout: { hLineColor: () => "#D4D4D8", vLineColor: () => "#D4D4D8", fillColor: (i: number) => (i === 0 ? "#F4F4F5" : null) },
        margin: [0, 6, 0, 12]
      });
    }
  }
  const def = {
    info: { title: doc.title, creator: "OBSYDIA AI" },
    pageSize: "A4",
    pageMargins: [56, 60, 56, 60],
    content,
    footer: (page: number, count: number) => ({ text: `${page} / ${count}`, alignment: "center", fontSize: 8, color: "#A1A1AA", margin: [0, 20, 0, 0] }),
    styles: {
      title: { fontSize: 24, bold: true, margin: [0, 0, 0, 6], color: "#09090B" },
      subtitle: { fontSize: 13, color: "#52525B", margin: [0, 0, 0, 18] },
      h2: { fontSize: 15, bold: true, margin: [0, 14, 0, 6], color: "#18181B" },
      p: { fontSize: 10.5, lineHeight: 1.35, margin: [0, 0, 0, 8], color: "#27272A" },
      list: { fontSize: 10.5, lineHeight: 1.3, margin: [0, 0, 0, 10], color: "#27272A" },
      th: { bold: true, fontSize: 10, color: "#18181B" },
      td: { fontSize: 9.5, color: "#27272A" }
    },
    defaultStyle: { font: "Roboto" }
  };
  return Buffer.from(await (pdfmake as any).createPdf(def).getBuffer());
}

export async function renderDocx(doc: TextDoc): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: doc.title, bold: true })] })];
  if (doc.subtitle) children.push(new Paragraph({ children: [new TextRun({ text: doc.subtitle, color: "52525B", size: 26 })], spacing: { after: 240 } }));
  const border = { style: BorderStyle.SINGLE, size: 4, color: "D4D4D8" };
  for (const s of doc.sections) {
    if (s.heading) children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(s.heading)], spacing: { before: 240, after: 120 } }));
    for (const p of s.paragraphs || []) children.push(new Paragraph({ children: [new TextRun(p)], spacing: { after: 120 } }));
    for (const b of s.bullets || []) children.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun(b)] }));
    if (s.table && s.table.headers.length) {
      const n = s.table.headers.length;
      const cell = (text: string, head = false) =>
        new TableCell({
          borders: { top: border, bottom: border, left: border, right: border },
          shading: head ? { type: ShadingType.CLEAR, color: "auto", fill: "F4F4F5" } : undefined,
          children: [new Paragraph({ children: [new TextRun({ text, bold: head })] })]
        });
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [new TableRow({ tableHeader: true, children: s.table.headers.map((h) => cell(h, true)) }), ...s.table.rows.map((r) => new TableRow({ children: padRow(r, n).map((c) => cell(c)) }))]
        })
      );
      children.push(new Paragraph({ children: [] }));
    }
  }
  const document = new Document({
    creator: "OBSYDIA AI",
    title: doc.title,
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ properties: {}, children }]
  });
  return Packer.toBuffer(document);
}

export async function renderPptx(doc: SlideDoc): Promise<Buffer> {
  const pptx = new (PptxGenJS as any)();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "OBSYDIA AI";
  pptx.title = doc.title;
  const bg = { color: "0B0B0F" };
  const cover = pptx.addSlide();
  cover.background = bg;
  cover.addShape("rect", { x: 0.7, y: 3.05, w: 1.2, h: 0.06, fill: { color: "E4E4E7" }, line: { color: "E4E4E7" } });
  cover.addText(doc.title, { x: 0.7, y: 1.6, w: 11.9, h: 1.4, fontSize: 40, bold: true, color: "FAFAFA", fontFace: "Calibri", valign: "bottom" });
  if (doc.subtitle) cover.addText(doc.subtitle, { x: 0.7, y: 3.3, w: 11.9, h: 1, fontSize: 18, color: "A1A1AA", fontFace: "Calibri", valign: "top" });
  doc.slides.forEach((s, i) => {
    const slide = pptx.addSlide();
    slide.background = bg;
    slide.addText(s.title, { x: 0.7, y: 0.45, w: 11.9, h: 0.9, fontSize: 28, bold: true, color: "FAFAFA", fontFace: "Calibri" });
    slide.addShape("rect", { x: 0.7, y: 1.35, w: 0.9, h: 0.05, fill: { color: "71717A" }, line: { color: "71717A" } });
    if (s.bullets?.length) {
      slide.addText(
        s.bullets.map((b) => ({ text: b, options: { bullet: { code: "25CF" }, paraSpaceAfter: 10 } })),
        { x: 0.8, y: 1.7, w: 11.7, h: 5.0, fontSize: 18, color: "D4D4D8", fontFace: "Calibri", valign: "top" }
      );
    }
    slide.addText(`${i + 2}`, { x: 12.2, y: 6.9, w: 0.6, h: 0.4, fontSize: 10, color: "71717A", align: "right" });
    if (s.notes) slide.addNotes(s.notes);
  });
  const out = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.from(out as ArrayBuffer);
}

export async function renderXlsx(doc: SheetDoc): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "OBSYDIA AI";
  wb.title = doc.title;
  const used = new Set<string>();
  for (const s of doc.sheets) {
    let name = s.name.trim() || "Sheet";
    let k = 2;
    while (used.has(name.toLowerCase())) name = `${s.name.slice(0, 28)} ${k++}`;
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    if (s.columns.length) {
      ws.addRow(s.columns);
      const head = ws.getRow(1);
      head.font = { bold: true, color: { argb: "FFFAFAFA" } };
      head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF18181B" } };
      head.alignment = { vertical: "middle" };
    }
    for (const r of s.rows) ws.addRow(r.slice(0, Math.max(s.columns.length, r.length)));
    ws.columns.forEach((col, i) => {
      let max = String(s.columns[i] ?? "").length;
      for (const r of s.rows) max = Math.max(max, String(r[i] ?? "").length);
      col.width = Math.min(60, Math.max(10, max + 2));
    });
    if (s.columns.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function renderDocument(format: DocumentFormat, doc: TextDoc | SlideDoc | SheetDoc) {
  if (format === "pdf") return renderPdf(doc as TextDoc);
  if (format === "docx") return renderDocx(doc as TextDoc);
  if (format === "pptx") return renderPptx(doc as SlideDoc);
  return renderXlsx(doc as SheetDoc);
}

export async function storeDocument(userId: unknown, format: DocumentFormat, title: string, buffer: Buffer) {
  const name = `${slugify(title) || "document"}.${format}`;
  const rel = path.join("uploads", String(userId), `${crypto.randomUUID()}.${format}`);
  ensureDir(path.dirname(dataDir(rel)));
  fs.writeFileSync(dataDir(rel), buffer);
  return UploadedFile.create({
    userId,
    kind: "document",
    originalName: name,
    mime: DOCUMENT_MIME[format],
    size: buffer.length,
    storagePath: rel,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
    via: "app"
  });
}
