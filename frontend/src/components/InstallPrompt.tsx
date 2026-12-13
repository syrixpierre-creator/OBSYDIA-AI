import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Download, PlusSquare, Share, X, MoreVertical, Copy, Smartphone } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { canPromptInstall, isStandalone, onPwaChange, platform, promptInstall } from "../lib/pwa";
import { claimSlot, releaseSlot } from "../lib/promptSlot";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

const KEY = "obs_install_prompt";
const BLOCKED = [/^\/login/, /^\/register/, /^\/signup/, /^\/verify-email/, /^\/forgot-password/, /^\/reset-password/, /^\/invite\//, /^\/s\//, /^\/a\//, /^\/app\/(admin|billing|pricing)/];
const TYPING = [/^\/app\/?$/, /^\/app\/c\//, /^\/app\/projects\/.+/];

function readState(): { done?: boolean; until?: number } {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

function writeState(v: { done?: boolean; until?: number }) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {}
}

function eligible() {
  if (isStandalone()) return false;
  try {
    if (localStorage.getItem("obs_installed")) return false;
  } catch {}
  const s = readState();
  if (s.done || (s.until && s.until > Date.now())) return false;
  const p = platform();
  return p.mobile || canPromptInstall();
}

function blocked(path: string) {
  if (BLOCKED.some((r) => r.test(path))) return true;
  return window.matchMedia("(max-width: 768px)").matches && TYPING.some((r) => r.test(path));
}

export function useInstallState() {
  const [, force] = useState(0);
  useEffect(() => onPwaChange(() => force((n) => n + 1)), []);
  return { standalone: isStandalone(), canPrompt: canPromptInstall(), ...platform() };
}

export function InstallSteps() {
  const { t } = useI18n();
  const toast = useToast();
  const p = platform();
  if (p.inApp) {
    return (
      <div className="install-steps">
        <p>{t("install.inApp")}</p>
        <button
          className="btn sm"
          onClick={async () => {
            await navigator.clipboard.writeText(window.location.origin + "/app").catch(() => undefined);
            toast(t("common.copied"));
          }}
        >
          <Copy size={13} /> {t("install.copyLink")}
        </button>
      </div>
    );
  }
  if (p.ios) {
    return (
      <ol className="install-steps">
        <li><span className="install-num">1</span><span>{p.safari ? t("install.iosStep1") : t("install.iosStep1Other")} <Share size={15} className="install-ico" /></span></li>
        <li><span className="install-num">2</span><span>{t("install.iosStep2")} <PlusSquare size={15} className="install-ico" /></span></li>
        <li><span className="install-num">3</span><span>{t("install.iosStep3")}</span></li>
      </ol>
    );
  }
  if (p.android) {
    return (
      <ol className="install-steps">
        <li><span className="install-num">1</span><span>{t("install.androidStep1")} <MoreVertical size={15} className="install-ico" /></span></li>
        <li><span className="install-num">2</span><span>{t("install.androidStep2")}</span></li>
        <li><span className="install-num">3</span><span>{t("install.androidStep3")}</span></li>
      </ol>
    );
  }
  return (
    <ol className="install-steps">
      <li><span className="install-num">1</span><span>{t("install.desktopStep1")} <Download size={15} className="install-ico" /></span></li>
      <li><span className="install-num">2</span><span>{t("install.desktopStep2")}</span></li>
    </ol>
  );
}

export function InstallGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const s = useInstallState();
  return (
    <Modal open={open} onClose={onClose} title={t("install.title")} width={440}>
      <div className="install-hero">
        <img src="/icon-192.png" alt="" />
        <div>
          <div style={{ fontWeight: 650 }}>OBSYDIA AI</div>
          <div className="dim" style={{ fontSize: 13 }}>{t("install.platforms")}</div>
        </div>
      </div>
      <p className="muted" style={{ fontSize: 14, margin: "14px 0" }}>{t("install.body")}</p>
      {s.standalone ? (
        <div className="alert success">{t("install.already")}</div>
      ) : s.canPrompt ? (
        <button
          className="btn primary"
          style={{ width: "100%" }}
          onClick={async () => {
            const r = await promptInstall();
            if (r === "accepted") {
              writeState({ done: true });
              onClose();
            }
          }}
        >
          <Download size={16} /> {t("install.cta")}
        </button>
      ) : (
        <InstallSteps />
      )}
    </Modal>
  );
}

export function InstallPrompt() {
  const { t } = useI18n();
  const loc = useLocation();
  const s = useInstallState();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    if (open || !eligible() || blocked(loc.pathname)) return;
    const introBonus = document.documentElement.classList.contains("intro-lock") ? 3 : 0;
    const h = window.setTimeout(() => {
      if (eligible() && !blocked(window.location.pathname) && claimSlot("install")) setOpen(true);
    }, (4 + introBonus) * 1000);
    return () => window.clearTimeout(h);
  }, [loc.pathname, open, s.canPrompt]);

  useEffect(() => {
    if (open && blocked(loc.pathname)) {
      setOpen(false);
      releaseSlot("install");
    }
  }, [loc.pathname, open]);

  if (!open) return null;

  const close = (state: { done?: boolean; until?: number }) => {
    writeState(state);
    setLeaving(true);
    window.setTimeout(() => {
      setOpen(false);
      setLeaving(false);
      releaseSlot("install");
    }, 280);
  };

  return (
    <div className={`community install-card ${leaving ? "community-leave" : ""}`} role="dialog" aria-label={t("install.title")}>
      <button className="icon-btn community-x" onClick={() => close({ until: Date.now() + 14 * 86400_000 })} aria-label={t("common.close")}>
        <X size={15} />
      </button>
      <div className="community-head">
        <div className="community-avatar">
          <img src="/icon-192.png" alt="" style={{ borderRadius: 12 }} />
          <span className="community-wa install-badge"><Smartphone size={11} /></span>
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="community-title">{t("install.title")}</div>
          <div className="community-sub">{t("install.platforms")}</div>
        </div>
      </div>
      <p className="community-body">{t("install.body")}</p>
      {steps && <InstallSteps />}
      <div className="community-actions">
        {s.canPrompt ? (
          <button
            className="btn primary"
            style={{ flex: 1 }}
            onClick={async () => {
              const r = await promptInstall();
              close(r === "accepted" ? { done: true } : { until: Date.now() + 3 * 86400_000 });
            }}
          >
            <Download size={16} /> {t("install.cta")}
          </button>
        ) : (
          !steps && (
            <button className="btn primary" style={{ flex: 1 }} onClick={() => setSteps(true)}>
              <Download size={16} /> {t("install.how")}
            </button>
          )
        )}
        <button className="btn ghost" onClick={() => close({ until: Date.now() + 3 * 86400_000 })}>{steps ? t("install.done") : t("community.later")}</button>
      </div>
    </div>
  );
}
