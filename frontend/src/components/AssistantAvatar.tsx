const SMALL = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "en", "a", "au", "aux", "pour", "of", "the", "and", "for", "an", "to"]);

export function initials(name: string) {
  const words = name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  const main = words.filter((w, i) => i === 0 || !SMALL.has(w.toLowerCase()));
  if (!main.length) return "A";
  const first = main[0]!;
  if (main.length === 1) return first.slice(0, 2).toUpperCase();
  return (first[0]! + main[1]![0]!).toUpperCase();
}

export function AssistantAvatar({ name, color, size = 44 }: { name: string; color: string; size?: number }) {
  return (
    <div
      className="asst-mono"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.36),
        borderRadius: Math.round(size * 0.28),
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
