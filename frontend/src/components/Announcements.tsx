import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Megaphone, X, ArrowUpRight, CheckCircle2, AlertTriangle } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

interface Item {
  id: string;
  title: string;
  body: string;
  level: "info" | "success" | "warning";
  linkUrl: string | null;
  linkLabel: string | null;
}

export function AnnouncementBanner() {
  const { t } = useI18n();
  const [items, setItems] = useState<Item[]>([]);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const load = () => api.get<{ announcements: Item[] }>("/api/announcements").then((r) => setItems(r.announcements)).catch(() => undefined);
    void load();
    const h = window.setInterval(load, 5 * 60_000);
    return () => window.clearInterval(h);
  }, []);
  const a = items[0];
  if (!a) return null;
  const dismiss = async () => {
    setLeaving(true);
    await api.post(`/api/announcements/${a.id}/dismiss`).catch(() => undefined);
    window.setTimeout(() => {
      setItems((l) => l.slice(1));
      setLeaving(false);
    }, 220);
  };
  const Icon = a.level === "success" ? CheckCircle2 : a.level === "warning" ? AlertTriangle : Megaphone;
  const internal = a.linkUrl?.startsWith("/");
  const label = a.linkLabel || t("announce.open");
  return (
    <div className={`announce announce-${a.level} ${leaving ? "announce-leave" : ""}`} role="status">
      <div className="announce-icon"><Icon size={16} /></div>
      <div className="announce-text">
        <div className="announce-title">{a.title}{items.length > 1 && <span className="announce-more">+{items.length - 1}</span>}</div>
        {a.body && <div className="announce-body">{a.body}</div>}
      </div>
      {a.linkUrl && (internal ? (
        <Link to={a.linkUrl} className="btn sm" onClick={dismiss}>{label}</Link>
      ) : (
        <a href={a.linkUrl} className="btn sm" target="_blank" rel="noopener noreferrer" onClick={dismiss}>{label} <ArrowUpRight size={13} /></a>
      ))}
      <button className="icon-btn" onClick={dismiss} aria-label={t("common.close")}><X size={15} /></button>
    </div>
  );
}
