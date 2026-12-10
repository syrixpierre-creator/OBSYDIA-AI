import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, ExternalLink, Globe2, Loader2, RefreshCw } from "lucide-react";
import { api, formatNumber, relativeTime } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useToast } from "./Toast";
import { Modal } from "./Modal";

function suggest(name: string) {
  return name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "mon-site";
}

export function PublishDialog({ projectId, projectName, open, onClose }: { projectId: string; projectName: string; open: boolean; onClose: () => void }) {
  const { t, locale, errorText } = useI18n();
  const toast = useToast();
  const [d, setD] = useState<{ enabled: boolean; baseDomain: string | null; site: any } | null>(null);
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    api.get(`/api/sites/project/${projectId}`).then((r) => {
      setD(r);
      setSlug(r.site?.slug || suggest(projectName));
    }).catch((e) => toast(errorText(e), "error"));
  }, [open, projectId]);

  const publish = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/api/sites/project/${projectId}`, { slug });
      setD((x) => (x ? { ...x, site: r.site } : x));
      toast(t("sites.published"));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const unpublish = async () => {
    if (!d?.site || !confirm(t("sites.confirmUnpublish"))) return;
    try {
      await api.del(`/api/sites/${d.site.id}`);
      setD((x) => (x ? { ...x, site: null } : x));
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const copy = async () => {
    await navigator.clipboard.writeText(d!.site.url);
    toast(t("common.copied"));
  };

  const valid = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug);

  return (
    <Modal open={open} onClose={onClose} title={t("sites.title")} width={520}>
      {!d ? (
        <div className="center-screen" style={{ minHeight: 140 }}><Loader2 className="spin" size={18} /></div>
      ) : !d.enabled ? (
        <div className="alert info">{t("sites.unavailable")}</div>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          {d.site?.active && (
            <div className="site-live">
              <span className="live-dot" />
              <a href={d.site.url} target="_blank" rel="noopener noreferrer" className="grow truncate mono">{d.site.url.replace(/^https?:\/\//, "")}</a>
              <button className="icon-btn" onClick={copy} aria-label={t("common.copy")}><Copy size={14} /></button>
              <a className="icon-btn" href={d.site.url} target="_blank" rel="noopener noreferrer" aria-label={t("sites.open")}><ExternalLink size={14} /></a>
            </div>
          )}
          {d.site && (
            <div className="dim" style={{ fontSize: 12.5 }}>
              {t("sites.meta", { v: d.site.publishedVersion, when: relativeTime(d.site.publishedAt, locale), views: formatNumber(d.site.views, locale) })}
            </div>
          )}
          <label className="field">
            <span>{t("sites.address")}</span>
            <div className="slug-input">
              <input className="input" value={slug} maxLength={40} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} />
              <span className="slug-suffix">.{d.baseDomain}</span>
            </div>
            <small>{t("sites.slugHint")}</small>
          </label>
          {d.site?.badge && <div className="dim" style={{ fontSize: 12.5 }}>{t("sites.badgeNote")} <Link to="/app/pricing" onClick={onClose}>{t("sites.upgrade")}</Link></div>}
          <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
            {d.site && <button className="btn ghost danger-text" onClick={unpublish}>{t("sites.unpublish")}</button>}
            <span className="grow" />
            <button className="btn primary" disabled={!valid || busy} onClick={publish}>
              {busy ? <Loader2 size={14} className="spin" /> : d.site ? <RefreshCw size={14} /> : <Globe2 size={14} />} {d.site ? t("sites.update") : t("sites.publish")}
            </button>
          </div>
          {d.site?.active && <div className="row dim" style={{ gap: 6, fontSize: 12 }}><Check size={12} /> {t("sites.httpsNote")}</div>}
        </div>
      )}
    </Modal>
  );
}
