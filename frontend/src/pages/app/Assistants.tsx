import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { SquareUserRound, Copy, Loader2, Pencil, Plus, Search, Trash2, Upload, X, Star, MessageSquare, Lock, Link2, Globe2 } from "lucide-react";
import { api, formatBytes, formatNumber } from "../../lib/api";
import { useI18n, type TKey } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import { useConversations } from "../../lib/conversations";
import { useToast } from "../../components/Toast";
import { Modal } from "../../components/Modal";
import { AssistantAvatar, AvatarPicker } from "../../components/AssistantAvatar";

interface Knowledge {
  id: string;
  name: string;
  kind: string;
  size: number;
}

interface Assistant {
  id: string;
  slug: string;
  name: string;
  description: string;
  emoji: string;
  avatarUrl?: string | null;
  color: string;
  starters: string[];
  visibility: "private" | "unlisted" | "public";
  authorName: string;
  uses: number;
  featured: boolean;
  own: boolean;
  instructions?: string;
  knowledge?: Knowledge[];
}

const COLORS = ["#A1A1AA", "#E5484D", "#D6A354", "#3FB68B", "#6E8EF5", "#9B7BF0", "#E06C9F", "#3AAFA9"];

type Draft = { id?: string; name: string; description: string; emoji: string; avatarUrl: string | null; color: string; instructions: string; starters: string[]; visibility: Assistant["visibility"]; knowledge: Knowledge[] };

const empty: Draft = { name: "", description: "", emoji: "✨", avatarUrl: null, color: "#A1A1AA", instructions: "", starters: [], visibility: "private", knowledge: [] };

function Avatar({ a, size = 44 }: { a: { name: string; color: string; avatarUrl?: string | null }; size?: number }) {
  return <AssistantAvatar name={a.name || "?"} color={a.color} src={a.avatarUrl} size={size} />;
}

function Editor({ open, draft, onClose, onSaved, canPublish }: { open: boolean; draft: Draft; onClose: () => void; onSaved: () => void; canPublish: boolean }) {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const [d, setD] = useState<Draft>(draft);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setD(draft), [draft]);

  const upload = async (files: FileList | null) => {
    if (!files) return;
    setUploading(true);
    try {
      for (const f of Array.from(files).slice(0, 5 - d.knowledge.length)) {
        const r = await api.upload("/api/files", "file", f, f.name);
        setD((x) => ({ ...x, knowledge: [...x.knowledge, { id: r.file.id, name: r.file.name, kind: r.file.kind, size: r.file.size }] }));
      }
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const body = {
        name: d.name.trim(),
        description: d.description.trim(),
        emoji: d.emoji,
        avatarUrl: d.avatarUrl,
        color: d.color,
        instructions: d.instructions.trim(),
        starters: d.starters.map((s) => s.trim()).filter((s) => s.length >= 2),
        visibility: d.visibility,
        knowledgeFileIds: d.knowledge.map((k) => k.id)
      };
      if (d.id) await api.patch(`/api/assistants/${d.id}`, body);
      else await api.post("/api/assistants", body);
      toast(t("common.saved"));
      onSaved();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const valid = d.name.trim().length >= 2 && d.instructions.trim().length >= 10;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={640}
      title={d.id ? t("assistants.edit") : t("assistants.new")}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button className="btn primary" disabled={!valid || busy || uploading} onClick={save}>
            {busy && <Loader2 size={14} className="spin" />} {t("common.save")}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
          <AvatarPicker name={d.name} color={d.color} src={d.avatarUrl} onChange={(avatarUrl) => setD({ ...d, avatarUrl })} />
          <div className="grow stack" style={{ gap: 6 }}>
            <span className="dim" style={{ fontSize: 12.5 }}>{t("assistants.color")}</span>
            <div className="emoji-row">
              {COLORS.map((c) => (
                <button key={c} className={`color-dot ${d.color === c ? "on" : ""}`} style={{ background: c }} onClick={() => setD({ ...d, color: c })} aria-label={c} />
              ))}
            </div>
          </div>
        </div>
        <label className="field"><span>{t("common.name")}</span><input className="input" maxLength={60} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder={t("assistants.namePh")} /></label>
        <label className="field"><span>{t("assistants.description")}</span><input className="input" maxLength={300} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder={t("assistants.descriptionPh")} /></label>
        <label className="field">
          <span>{t("assistants.instructions")}</span>
          <textarea className="textarea" rows={7} maxLength={20000} value={d.instructions} onChange={(e) => setD({ ...d, instructions: e.target.value })} placeholder={t("assistants.instructionsPh")} />
          <small>{t("assistants.instructionsHint")}</small>
        </label>
        <div className="field">
          <span>{t("assistants.starters")}</span>
          {[0, 1, 2, 3].map((i) => (
            <input key={i} className="input" maxLength={200} value={d.starters[i] || ""} placeholder={t("assistants.starterPh")} onChange={(e) => { const s = [...d.starters]; s[i] = e.target.value; setD({ ...d, starters: s }); }} />
          ))}
        </div>
        <div className="field">
          <span>{t("assistants.knowledge")}</span>
          <small>{t("assistants.knowledgeHint")}</small>
          {d.knowledge.map((k) => (
            <div key={k.id} className="chip" style={{ maxWidth: "100%" }}>
              <span className="truncate grow">{k.name}</span>
              <span className="dim" style={{ fontSize: 11.5 }}>{formatBytes(k.size || 0)}</span>
              <button onClick={() => setD({ ...d, knowledge: d.knowledge.filter((x) => x.id !== k.id) })} aria-label={t("common.delete")}><X size={12} /></button>
            </div>
          ))}
          {d.knowledge.length < 5 && (
            <div>
              <button className="btn sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                {uploading ? <Loader2 size={13} className="spin" /> : <Upload size={13} />} {t("assistants.addFile")}
              </button>
              <input ref={fileRef} type="file" hidden multiple accept=".pdf,.txt,.md,.csv,.json,.html,.js,.ts,.py,.docx" onChange={(e) => void upload(e.target.files)} />
            </div>
          )}
        </div>
        <div className="field">
          <span>{t("assistants.visibility")}</span>
          <div className="seg">
            {(["private", "unlisted", "public"] as const).map((v) => (
              <button key={v} className={d.visibility === v ? "active" : ""} disabled={v === "public" && !canPublish} onClick={() => setD({ ...d, visibility: v })}>
                {v === "private" ? <Lock size={13} /> : v === "unlisted" ? <Link2 size={13} /> : <Globe2 size={13} />} {t(`assistants.vis.${v}` as TKey)}
              </button>
            ))}
          </div>
          <small>{canPublish ? t(`assistants.vis.${d.visibility}.d` as TKey) : t("assistants.publicPremium")}</small>
        </div>
      </div>
    </Modal>
  );
}

export function Assistants() {
  const { t, locale, errorText } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const { upsert } = useConversations();
  const { config } = useSession();
  const [tab, setTab] = useState<"mine" | "explore">("mine");
  const [mine, setMine] = useState<{ assistants: Assistant[]; limit: number; canPublish: boolean } | null>(null);
  const [explore, setExplore] = useState<Assistant[] | null>(null);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Draft | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const slug = params.get("open");
    if (!slug) return;
    setParams({}, { replace: true });
    api
      .post(`/api/assistants/${encodeURIComponent(slug)}/chat`, {})
      .then((r) => {
        upsert(r.conversation);
        navigate(`/app/c/${r.conversation.id}`, { replace: true });
      })
      .catch((e) => toast(errorText(e), "error"));
  }, []);

  const loadMine = () => api.get("/api/assistants/mine").then(setMine).catch((e) => toast(errorText(e), "error"));
  const loadExplore = () => api.get(`/api/assistants/explore?q=${encodeURIComponent(q)}`).then((r) => setExplore(r.assistants)).catch((e) => toast(errorText(e), "error"));
  useEffect(() => {
    void loadMine();
  }, []);
  useEffect(() => {
    if (tab !== "explore") return;
    const h = window.setTimeout(loadExplore, 250);
    return () => window.clearTimeout(h);
  }, [tab, q]);

  const start = async (a: Assistant) => {
    setStarting(a.id);
    try {
      const r = await api.post(`/api/assistants/${a.id}/chat`, {});
      upsert(r.conversation);
      navigate(`/app/c/${r.conversation.id}`);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setStarting(null);
    }
  };

  const edit = async (a: Assistant) => {
    try {
      const r = await api.get(`/api/assistants/${a.id}`);
      const x: Assistant = r.assistant;
      setEditing({ id: x.id, name: x.name, description: x.description, emoji: x.emoji, avatarUrl: x.avatarUrl || null, color: x.color, instructions: x.instructions || "", starters: x.starters, visibility: x.visibility, knowledge: x.knowledge || [] });
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const remove = async (a: Assistant) => {
    if (!confirm(t("assistants.confirmDelete", { name: a.name }))) return;
    try {
      await api.del(`/api/assistants/${a.id}`);
      void loadMine();
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const copyLink = async (a: Assistant) => {
    await navigator.clipboard.writeText(`${config?.app.url || location.origin}/a/${a.slug}`);
    toast(t("common.copied"));
  };

  const list = tab === "mine" ? mine?.assistants : explore;
  const full = mine ? mine.assistants.length >= mine.limit : false;

  return (
    <div className="content">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>{t("assistants.title")}</h1>
            <p>{t("assistants.sub")}</p>
          </div>
          <button className="btn primary" disabled={!mine || full} onClick={() => setEditing({ ...empty })} title={full ? t("err.assistant_limit") : undefined}>
            <Plus size={15} /> {t("assistants.new")}
          </button>
        </div>
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
          <div className="seg">
            <button className={tab === "mine" ? "active" : ""} onClick={() => setTab("mine")}>{t("assistants.mine")}{mine ? ` · ${mine.assistants.length}/${mine.limit}` : ""}</button>
            <button className={tab === "explore" ? "active" : ""} onClick={() => setTab("explore")}>{t("assistants.explore")}</button>
          </div>
          {tab === "explore" && (
            <div className="search-input">
              <Search size={14} />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("common.search")} />
            </div>
          )}
        </div>
        {!list ? (
          <div className="center-screen" style={{ minHeight: 200 }}><Loader2 className="spin" size={20} /></div>
        ) : list.length === 0 ? (
          <div className="card empty">
            <SquareUserRound size={26} color="var(--text-tertiary)" />
            <h3>{tab === "mine" ? t("assistants.emptyMine") : t("assistants.emptyExplore")}</h3>
            <p>{tab === "mine" ? t("assistants.emptyMineD") : t("assistants.emptyExploreD")}</p>
            {tab === "mine" && <button className="btn primary" style={{ marginTop: 16 }} onClick={() => setEditing({ ...empty })}><Plus size={15} /> {t("assistants.new")}</button>}
          </div>
        ) : (
          <div className="asst-grid">
            {list.map((a) => (
              <div key={a.id} className="card asst-card">
                <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
                  <Avatar a={a} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className="asst-name truncate">{a.name}</span>
                      {a.featured && <Star size={13} className="featured-star" />}
                    </div>
                    <div className="dim" style={{ fontSize: 12 }}>
                      {a.own ? t(`assistants.vis.${a.visibility}` as TKey) : t("assistants.by", { name: a.authorName || "—" })} · {t("assistants.uses", { n: formatNumber(a.uses, locale) })}
                    </div>
                  </div>
                </div>
                <p className="asst-desc">{a.description || " "}</p>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn sm primary grow" disabled={starting === a.id} onClick={() => start(a)}>
                    {starting === a.id ? <Loader2 size={13} className="spin" /> : <MessageSquare size={13} />} {t("assistants.chat")}
                  </button>
                  {a.own && (
                    <>
                      {a.visibility !== "private" && <button className="icon-btn" onClick={() => copyLink(a)} title={t("assistants.copyLink")}><Copy size={15} /></button>}
                      <button className="icon-btn" onClick={() => edit(a)} title={t("common.edit")}><Pencil size={15} /></button>
                      <button className="icon-btn" onClick={() => remove(a)} title={t("common.delete")}><Trash2 size={15} /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {editing && (
        <Editor
          open
          draft={editing}
          canPublish={Boolean(mine?.canPublish)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void loadMine();
          }}
        />
      )}
    </div>
  );
}
