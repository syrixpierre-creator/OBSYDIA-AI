import { useRef, useState } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useToast } from "./Toast";

const SMALL = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "en", "a", "au", "aux", "pour", "of", "the", "and", "for", "an", "to"]);

export function initials(name: string) {
  const words = name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  const main = words.filter((w, i) => i === 0 || !SMALL.has(w.toLowerCase()));
  if (!main.length) return "A";
  const first = main[0]!;
  if (main.length === 1) return first.slice(0, 2).toUpperCase();
  return (first[0]! + main[1]![0]!).toUpperCase();
}

export function AssistantAvatar({ name, color = "#A1A1AA", size = 44, src }: { name: string; color?: string; size?: number; src?: string | null }) {
  const radius = Math.round(size * 0.28);
  if (src) return <img className="asst-photo" src={src} alt="" width={size} height={size} style={{ width: size, height: size, borderRadius: radius }} />;
  return (
    <div
      className="asst-mono"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.36),
        borderRadius: radius,
        color,
        borderColor: `${color}40`,
        background: `radial-gradient(120% 120% at 0% 0%, ${color}2E 0%, ${color}0A 55%, transparent 100%), var(--surface-secondary)`
      }}
      aria-hidden="true"
    >
      <span>{initials(name)}</span>
    </div>
  );
}

export function AvatarPicker({ name, color, src, onChange, size = 56 }: { name: string; color?: string; src: string | null; onChange: (url: string | null) => void; size?: number }) {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) return toast(t("err.avatar_invalid"), "error");
    setBusy(true);
    try {
      const r = await api.upload("/api/avatars", "file", f, f.name);
      onChange(r.url);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  };
  return (
    <div className="avatar-picker">
      <button type="button" className="avatar-picker-btn" onClick={() => ref.current?.click()} aria-label={t("persona.photo")} disabled={busy}>
        <AssistantAvatar name={name || "?"} color={color} src={src} size={size} />
        <span className="avatar-picker-overlay">{busy ? <Loader2 size={16} className="spin" /> : <Camera size={16} />}</span>
      </button>
      <div className="stack" style={{ gap: 6 }}>
        <button type="button" className="btn sm" onClick={() => ref.current?.click()} disabled={busy}><Camera size={13} /> {src ? t("persona.changePhoto") : t("persona.addPhoto")}</button>
        {src && <button type="button" className="btn sm ghost danger-text" onClick={() => onChange(null)}><Trash2 size={13} /> {t("persona.removePhoto")}</button>}
      </div>
      <input ref={ref} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => void pick(e.target.files?.[0])} />
    </div>
  );
}
