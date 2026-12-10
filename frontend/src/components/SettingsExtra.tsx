import { useEffect, useState, type ReactNode } from "react";
import { ShieldCheck, Bell, BellOff, Brain, Download, ExternalLink, Loader2, Plus, Send, Trash2, Check, Smartphone } from "lucide-react";
import { api, relativeTime } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";
import { useToast } from "./Toast";
import { currentPushSubscription, disablePush, enablePush, isStandalone, platform, pushSupported } from "../lib/pwa";
import { InstallGuide, useInstallState } from "./InstallPrompt";
import { AvatarPicker } from "./AssistantAvatar";

function Row({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-row-text">
        <div className="set-row-title">{title}</div>
        {desc && <div className="set-row-desc">{desc}</div>}
      </div>
      <div className="set-row-control">{children}</div>
    </div>
  );
}

export function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} className={`switch ${on ? "on" : ""}`} disabled={disabled} onClick={() => onChange(!on)}><i /></button>;
}

interface MemoryItem {
  id: string;
  content: string;
  source: "auto" | "manual";
  createdAt: string;
}

export function MemorySettings() {
  const { t, locale, errorText } = useI18n();
  const { setUser } = useSession();
  const toast = useToast();
  const [d, setD] = useState<{ enabled: boolean; available: boolean; max: number; memories: MemoryItem[] } | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api.get("/api/memory").then(setD).catch((e) => toast(errorText(e), "error"));
  useEffect(() => {
    void load();
  }, []);

  const toggle = async (v: boolean) => {
    try {
      const r = await api.patch("/api/auth/profile", { memory: v });
      setUser(r.user);
      setD((x) => (x ? { ...x, enabled: v } : x));
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const add = async () => {
    setBusy(true);
    try {
      await api.post("/api/memory", { content: text.trim() });
      setText("");
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    try {
      await api.del(`/api/memory/${id}`);
      setD((x) => (x ? { ...x, memories: x.memories.filter((m) => m.id !== id) } : x));
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const clear = async () => {
    if (!confirm(t("memory.confirmClear"))) return;
    try {
      await api.del("/api/memory");
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  if (!d) return <div className="center-screen" style={{ minHeight: 160 }}><Loader2 className="spin" size={18} /></div>;
  return (
    <div className="set-group">
      <div className="set-group-head">{t("memory.title")}</div>
      <Row title={t("memory.enable")} desc={d.available ? t("memory.enableD") : t("memory.unavailable")}>
        <Switch on={d.enabled} disabled={!d.available} onChange={toggle} />
      </Row>
      <div className="set-form">
        <div className="row" style={{ gap: 8 }}>
          <input className="input grow" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("memory.addPh")} onKeyDown={(e) => e.key === "Enter" && text.trim().length >= 3 && void add()} />
          <button className="btn" disabled={text.trim().length < 3 || busy} onClick={add}><Plus size={14} /> {t("memory.add")}</button>
        </div>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="dim" style={{ fontSize: 12.5 }}>{t("memory.count", { n: d.memories.length, max: d.max })}</span>
          {d.memories.length > 0 && <button className="btn sm ghost danger-text" onClick={clear}><Trash2 size={13} /> {t("memory.clear")}</button>}
        </div>
        {d.memories.length === 0 ? (
          <div className="empty" style={{ padding: 24 }}><Brain size={22} color="var(--text-tertiary)" /><p style={{ marginTop: 8 }}>{t("memory.empty")}</p></div>
        ) : (
          <div className="mem-list">
            {d.memories.map((m) => (
              <div key={m.id} className="mem-item">
                <Brain size={14} className="dim" style={{ flexShrink: 0, marginTop: 2 }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5 }}>{m.content}</div>
                  <div className="dim" style={{ fontSize: 11.5 }}>{m.source === "auto" ? t("memory.auto") : t("memory.manual")} · {relativeTime(m.createdAt, locale)}</div>
                </div>
                <button className="icon-btn" onClick={() => remove(m.id)} aria-label={t("common.delete")}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function NotificationSettings() {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = pushSupported();
  const p = platform();
  const needsInstall = p.ios && !isStandalone();
  useEffect(() => {
    if (!supported) return setOn(false);
    currentPushSubscription().then((s) => setOn(Boolean(s))).catch(() => setOn(false));
  }, []);

  const toggle = async (v: boolean) => {
    setBusy(true);
    try {
      if (v) {
        await enablePush();
        toast(t("push.enabled"));
      } else await disablePush();
      setOn(v);
    } catch (e: any) {
      toast(e?.message === "denied" ? t("push.denied") : errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    try {
      await api.post("/api/push/test", {});
      toast(t("push.testSent"));
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  return (
    <div className="set-group">
      <div className="set-group-head">{t("push.title")}</div>
      <Row title={t("push.device")} desc={needsInstall ? t("push.iosInstall") : supported ? t("push.desc") : t("push.unsupported")}>
        {on === null ? <Loader2 size={16} className="spin" /> : <Switch on={on} disabled={!supported || busy || needsInstall} onChange={toggle} />}
      </Row>
      {on && (
        <Row title={t("push.test")} desc={t("push.testD")}>
          <button className="btn sm" onClick={test}><Bell size={13} /> {t("push.test")}</button>
        </Row>
      )}
      {!supported && !needsInstall && (
        <div className="set-form"><div className="dim row" style={{ gap: 6, fontSize: 12.5 }}><BellOff size={13} /> {t("push.unsupported")}</div></div>
      )}
    </div>
  );
}

export function TelegramSettings() {
  const { t, locale, errorText } = useI18n();
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [link, setLink] = useState<{ code: string; url: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.get("/api/telegram").then(setD).catch(() => setD({ enabled: false }));
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!link || d?.linked) return;
    const h = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(h);
  }, [link, d?.linked]);
  useEffect(() => {
    if (d?.linked && link) {
      setLink(null);
      toast(t("telegram.linkedToast"));
    }
  }, [d?.linked]);

  const connect = async () => {
    setBusy(true);
    try {
      const r = await api.post("/api/telegram/link", {});
      setLink(r);
      if (r.url) window.open(r.url, "_blank", "noopener");
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const unlink = async () => {
    if (!confirm(t("telegram.confirmUnlink"))) return;
    try {
      await api.del("/api/telegram/link");
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  if (!d) return null;
  return (
    <div className="set-group">
      <div className="set-group-head">Telegram</div>
      {!d.enabled ? (
        <Row title={t("telegram.title")} desc={t("telegram.unavailable")}><span className="badge">{t("common.unavailable")}</span></Row>
      ) : d.linked ? (
        <Row title={t("telegram.linked", { user: d.telegramUsername ? `@${d.telegramUsername}` : "Telegram" })} desc={t("telegram.linkedD", { when: relativeTime(d.linkedAt, locale) })}>
          <div className="row" style={{ gap: 6 }}>
            {d.botUrl && <a className="btn sm" href={d.botUrl} target="_blank" rel="noopener noreferrer"><Send size={13} /> {t("telegram.open")}</a>}
            <button className="btn sm ghost danger-text" onClick={unlink}>{t("telegram.unlink")}</button>
          </div>
        </Row>
      ) : (
        <>
          <Row title={t("telegram.title")} desc={t("telegram.desc")}>
            <button className="btn sm primary" disabled={busy} onClick={connect}>{busy ? <Loader2 size={13} className="spin" /> : <Send size={13} />} {t("telegram.connect")}</button>
          </Row>
          {link && (
            <div className="set-form">
              <div className="alert info">{t("telegram.waiting")}</div>
              {link.url && <a className="btn sm" href={link.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> {t("telegram.open")}</a>}
              <div className="dim" style={{ fontSize: 12.5 }}>{t("telegram.manual")} <span className="mono">/start {link.code}</span></div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function AppInstallSettings() {
  const { t } = useI18n();
  const s = useInstallState();
  const [open, setOpen] = useState(false);
  return (
    <div className="set-group">
      <div className="set-group-head">{t("install.nav")}</div>
      <Row title={t("install.title")} desc={t("install.platforms")}>
        {s.standalone ? (
          <span className="badge success"><Check size={12} /> {t("install.already")}</span>
        ) : (
          <button className="btn sm primary" onClick={() => setOpen(true)}><Download size={13} /> {t("install.cta")}</button>
        )}
      </Row>
      <div className="set-form"><div className="dim row" style={{ gap: 6, fontSize: 12.5 }}><Smartphone size={13} /> {t("install.body")}</div></div>
      <InstallGuide open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

export function PersonaSettings() {
  const { t, errorText } = useI18n();
  const { user, config, setUser } = useSession();
  const toast = useToast();
  const [name, setName] = useState(user?.preferences.aiName || "");
  const [photo, setPhoto] = useState<string | null>(user?.preferences.aiAvatarUrl || null);
  const [busy, setBusy] = useState(false);
  const base = config?.ai.displayName || "OBSYDIA";
  const dirty = name.trim() !== (user?.preferences.aiName || "") || photo !== (user?.preferences.aiAvatarUrl || null);
  const save = async (patch: { aiName: string; aiAvatarUrl: string | null }) => {
    setBusy(true);
    try {
      const r = await api.patch("/api/auth/profile", patch);
      setUser(r.user);
      setName(r.user.preferences.aiName || "");
      setPhoto(r.user.preferences.aiAvatarUrl || null);
      toast(t("common.saved"));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="set-group">
      <div className="set-group-head">{t("persona.title")}</div>
      <div className="set-form">
        <p className="set-row-desc" style={{ margin: 0 }}>{t("persona.desc")}</p>
        <AvatarPicker name={name.trim() || base} src={photo} onChange={setPhoto} size={64} />
        <label className="field" style={{ maxWidth: 360 }}>
          <span>{t("persona.name")}</span>
          <input className="input" maxLength={40} value={name} placeholder={base} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="persona-lock"><ShieldCheck size={15} /><span>{t("persona.lock", { app: config?.app.name || "OBSYDIA AI" })}</span></div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary" disabled={!dirty || busy} onClick={() => save({ aiName: name.trim(), aiAvatarUrl: photo })}>{busy && <Loader2 size={14} className="spin" />} {t("common.save")}</button>
          {(user?.preferences.aiName || user?.preferences.aiAvatarUrl) && <button className="btn ghost" disabled={busy} onClick={() => save({ aiName: "", aiAvatarUrl: null })}>{t("persona.reset", { name: base })}</button>}
        </div>
      </div>
    </div>
  );
}
