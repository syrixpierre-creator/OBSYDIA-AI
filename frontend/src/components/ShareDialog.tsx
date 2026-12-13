import { useEffect, useState } from "react";
import { Copy, Link2, Loader2, Share2, Trash2, Eye, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Modal } from "./Modal";
import { useToast } from "./Toast";
import { WhatsAppIcon } from "./Community";

interface Share {
  slug: string;
  url: string;
  views: number;
  messageCount: number;
  updatedAt: string;
}

export function ShareDialog({ conversationId, open, onClose, title }: { conversationId: string; open: boolean; onClose: () => void; title: string }) {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const [share, setShare] = useState<Share | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .get(`/api/chat/conversations/${conversationId}/share`)
      .then((r) => setShare(r.share))
      .catch((e) => toast(errorText(e), "error"))
      .finally(() => setLoading(false));
  }, [open, conversationId]);

  const create = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/api/chat/conversations/${conversationId}/share`);
      setShare(r.share);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.del(`/api/chat/conversations/${conversationId}/share`);
      setShare(null);
      toast(t("share.removed"));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!share) return;
    await navigator.clipboard.writeText(share.url);
    toast(t("common.copied"));
  };

  const text = `${title} — ${t("share.whatsappText")}`;

  return (
    <Modal open={open} onClose={onClose} title={t("share.title")} width={480}>
      {loading ? (
        <div className="center-screen" style={{ minHeight: 120 }}><Loader2 className="spin" size={18} /></div>
      ) : share ? (
        <div className="stack" style={{ gap: 14 }}>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>{t("share.liveHint")}</p>
          <div className="secret-box" style={{ borderStyle: "solid", borderColor: "var(--border)" }}>
            <Link2 size={14} />
            <span className="grow truncate mono" style={{ fontSize: 12.5 }}>{share.url}</span>
            <button className="btn sm" onClick={copy}><Copy size={13} /> {t("common.copy")}</button>
          </div>
          <div className="share-actions">
            <a className="btn share-wa" href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${share.url}`)}`} target="_blank" rel="noopener noreferrer">
              <WhatsAppIcon size={16} /> WhatsApp
            </a>
            <a className="btn" href={`https://t.me/share/url?url=${encodeURIComponent(share.url)}&text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
              Telegram
            </a>
            {"share" in navigator && (
              <button className="btn" onClick={() => navigator.share({ title, text, url: share.url }).catch(() => undefined)}>
                <Share2 size={15} /> {t("share.more")}
              </button>
            )}
          </div>
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <span className="dim" style={{ fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Eye size={13} /> {t("share.views", { n: share.views })} · {t("share.messages", { n: share.messageCount })}
            </span>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm ghost" onClick={create} disabled={busy}><RefreshCw size={13} /> {t("share.update")}</button>
              <button className="btn sm ghost danger-text" onClick={remove} disabled={busy}><Trash2 size={13} /> {t("share.stop")}</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>{t("share.intro")}</p>
          <ul className="share-points">
            <li>{t("share.point1")}</li>
            <li>{t("share.point2")}</li>
            <li>{t("share.point3")}</li>
          </ul>
          <button className="btn primary" onClick={create} disabled={busy}>
            {busy ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />} {t("share.create")}
          </button>
        </div>
      )}
    </Modal>
  );
}
