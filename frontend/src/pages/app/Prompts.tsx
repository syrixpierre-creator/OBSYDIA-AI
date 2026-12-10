import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Copy, Heart, Loader2, Plus, Search, Star, Trash2, Send } from "lucide-react";
import { api, formatNumber } from "../../lib/api";
import { useI18n, type TKey } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import { useToast } from "../../components/Toast";
import { Modal } from "../../components/Modal";

interface Prompt {
  id: string;
  title: string;
  description: string;
  prompt: string;
  category: string;
  language: string;
  authorName: string;
  likes: number;
  uses: number;
  featured: boolean;
  liked: boolean;
  own: boolean;
}

const CATS = ["coding", "writing", "marketing", "business", "study", "design", "productivity", "fun", "other"];

export function Prompts() {
  const { t, locale, errorText } = useI18n();
  const { user } = useSession();
  const toast = useToast();
  const navigate = useNavigate();
  const [sort, setSort] = useState<"popular" | "new" | "featured" | "mine">("popular");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Prompt[] | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<Prompt | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", prompt: "", category: "coding", language: locale === "fr" ? "fr" : "en" });
  const [busy, setBusy] = useState(false);

  const load = async (p = 1) => {
    const params = new URLSearchParams({ sort, page: String(p) });
    if (cat) params.set("category", cat);
    if (q.trim()) params.set("q", q.trim());
    try {
      const r = await api.get(`/api/prompts?${params}`);
      setItems((cur) => (p === 1 ? r.prompts : [...(cur || []), ...r.prompts]));
      setMore(r.hasMore);
      setPage(p);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  useEffect(() => {
    const h = window.setTimeout(() => void load(1), q ? 250 : 0);
    return () => window.clearTimeout(h);
  }, [sort, cat, q]);

  const patch = (id: string, p: Partial<Prompt>) => {
    setItems((list) => list?.map((x) => (x.id === id ? { ...x, ...p } : x)) || null);
    setOpen((o) => (o && o.id === id ? { ...o, ...p } : o));
  };

  const like = async (p: Prompt) => {
    try {
      const r = p.liked ? await api.del(`/api/prompts/${p.id}/like`) : await api.post(`/api/prompts/${p.id}/like`, {});
      patch(p.id, { liked: r.liked, likes: r.likes });
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const use = async (p: Prompt) => {
    try {
      await api.post(`/api/prompts/${p.id}/use`, {});
    } catch {}
    try {
      sessionStorage.setItem("obs_prefill", p.prompt);
    } catch {}
    navigate("/app");
  };

  const copy = async (p: Prompt) => {
    await navigator.clipboard.writeText(p.prompt);
    toast(t("common.copied"));
  };

  const remove = async (p: Prompt) => {
    if (!confirm(t("prompts.confirmDelete"))) return;
    try {
      await api.del(`/api/prompts/${p.id}`);
      setItems((l) => l?.filter((x) => x.id !== p.id) || null);
      setOpen(null);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const create = async () => {
    setBusy(true);
    try {
      await api.post("/api/prompts", form);
      setCreating(false);
      setForm({ ...form, title: "", description: "", prompt: "" });
      toast(t("prompts.published"));
      if (sort !== "new") setSort("new");
      else void load(1);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="content">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>{t("prompts.title")}</h1>
            <p>{t("prompts.sub")}</p>
          </div>
          <button className="btn primary" onClick={() => setCreating(true)}><Plus size={15} /> {t("prompts.share")}</button>
        </div>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <div className="seg">
            {(["popular", "featured", "new", "mine"] as const).map((s) => (
              <button key={s} className={sort === s ? "active" : ""} onClick={() => setSort(s)}>{t(`prompts.sort.${s}` as TKey)}</button>
            ))}
          </div>
          <div className="search-input">
            <Search size={14} />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("common.search")} />
          </div>
        </div>
        <div className="cat-row">
          <button className={!cat ? "on" : ""} onClick={() => setCat("")}>{t("prompts.all")}</button>
          {CATS.map((c) => (
            <button key={c} className={cat === c ? "on" : ""} onClick={() => setCat(c)}>{t(`prompts.cat.${c}` as TKey)}</button>
          ))}
        </div>
        {!items ? (
          <div className="center-screen" style={{ minHeight: 200 }}><Loader2 className="spin" size={20} /></div>
        ) : items.length === 0 ? (
          <div className="card empty"><BookOpen size={26} color="var(--text-tertiary)" /><h3>{t("prompts.empty")}</h3><p>{t("prompts.emptyD")}</p></div>
        ) : (
          <>
            <div className="asst-grid">
              {items.map((p) => (
                <div key={p.id} className="card prompt-card" onClick={() => setOpen(p)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setOpen(p)}>
                  <div className="row" style={{ gap: 6, justifyContent: "space-between" }}>
                    <span className="badge">{t(`prompts.cat.${p.category}` as TKey)}</span>
                    {p.featured && <span className="badge warning"><Star size={11} /> {t("prompts.featured")}</span>}
                  </div>
                  <div className="prompt-title">{p.title}</div>
                  <p className="asst-desc">{p.description || p.prompt}</p>
                  <div className="row" style={{ gap: 10, fontSize: 12.5 }}>
                    <span className="dim grow truncate">{p.authorName || "—"}</span>
                    <button className={`like-btn ${p.liked ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); void like(p); }} aria-pressed={p.liked} aria-label={t("prompts.like")}>
                      <Heart size={14} /> {formatNumber(p.likes, locale)}
                    </button>
                    <span className="dim"><Send size={12} /> {formatNumber(p.uses, locale)}</span>
                  </div>
                </div>
              ))}
            </div>
            {more && (
              <div style={{ textAlign: "center", marginTop: 16 }}>
                <button className="btn" onClick={() => void load(page + 1)}>{t("prompts.more")}</button>
              </div>
            )}
          </>
        )}
      </div>
      <Modal
        open={Boolean(open)}
        onClose={() => setOpen(null)}
        width={620}
        title={open?.title}
        footer={
          open && (
            <>
              {(open.own || user?.role === "admin") && <button className="btn ghost danger-text" onClick={() => remove(open)}><Trash2 size={14} /> {t("common.delete")}</button>}
              <span className="grow" />
              <button className="btn" onClick={() => copy(open)}><Copy size={14} /> {t("common.copy")}</button>
              <button className="btn primary" onClick={() => use(open)}><Send size={14} /> {t("prompts.use")}</button>
            </>
          )
        }
      >
        {open && (
          <div className="stack" style={{ gap: 12 }}>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="badge">{t(`prompts.cat.${open.category}` as TKey)}</span>
              <span className="dim" style={{ fontSize: 12.5 }}>{t("assistants.by", { name: open.authorName || "—" })}</span>
              <span className="grow" />
              <button className={`like-btn ${open.liked ? "on" : ""}`} onClick={() => like(open)}><Heart size={14} /> {formatNumber(open.likes, locale)}</button>
            </div>
            {open.description && <p className="muted" style={{ margin: 0 }}>{open.description}</p>}
            <pre className="prompt-body">{open.prompt}</pre>
          </div>
        )}
      </Modal>
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        width={620}
        title={t("prompts.share")}
        footer={
          <>
            <button className="btn ghost" onClick={() => setCreating(false)}>{t("common.cancel")}</button>
            <button className="btn primary" disabled={busy || form.title.trim().length < 3 || form.prompt.trim().length < 10} onClick={create}>
              {busy && <Loader2 size={14} className="spin" />} {t("prompts.publish")}
            </button>
          </>
        }
      >
        <div className="stack" style={{ gap: 12 }}>
          <label className="field"><span>{t("prompts.fTitle")}</span><input className="input" maxLength={100} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label className="field"><span>{t("assistants.description")}</span><input className="input" maxLength={300} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label className="field"><span>{t("prompts.fPrompt")}</span><textarea className="textarea" rows={8} maxLength={8000} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} /></label>
          <div className="grid cols-2">
            <label className="field">
              <span>{t("prompts.fCategory")}</span>
              <select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {CATS.map((c) => <option key={c} value={c}>{t(`prompts.cat.${c}` as TKey)}</option>)}
              </select>
            </label>
            <label className="field">
              <span>{t("settings.language")}</span>
              <select className="select" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                <option value="en">English</option>
                <option value="fr">Français</option>
                <option value="other">{t("prompts.otherLang")}</option>
              </select>
            </label>
          </div>
          <small className="dim">{t("prompts.rules")}</small>
        </div>
      </Modal>
    </div>
  );
}
