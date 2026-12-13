import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowUp, Square, Paperclip, Mic, Hammer, Copy, RefreshCw, ThumbsUp, ThumbsDown, Volume2, VolumeX, Pencil, X, FileText,
  FileArchive, Image as ImageIcon, FileCode2, Loader2, Code2, Bug, Layers, Sparkles, AlertTriangle, FolderOpen, Globe, AudioLines,
  Share2, FileSpreadsheet, Presentation, Download, FilePlus2, Check
} from "lucide-react";
import { ShareDialog } from "../../components/ShareDialog";
import { VoiceMode } from "../../components/VoiceMode";
import { AssistantAvatar } from "../../components/AssistantAvatar";
import { dictate, speakText, speechLang, speechRecognitionSupported, speechSynthesisSupported, type Dictation } from "../../lib/speech";
import { api, ApiError, formatBytes, formatNumber, streamPost } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import { useConversations } from "../../lib/conversations";
import { useToast } from "../../components/Toast";
import { Markdown } from "../../components/Markdown";
import { ProjectCard, type ProjectSummary } from "../../components/ProjectCard";
import { Mark } from "../../components/Logo";
import { UpgradeCard } from "../../components/UpgradeCard";

interface Attachment {
  fileId: string;
  kind: string;
  name: string;
  mime: string;
  size: number;
}

interface Source {
  title: string;
  url: string;
  snippet: string;
}

interface AssistantInfo {
  id: string;
  slug: string;
  name: string;
  description: string;
  emoji: string;
  avatarUrl?: string | null;
  color: string;
  starters: string[];
  authorName: string;
  own?: boolean;
}

type DocFormat = "pdf" | "docx" | "pptx" | "xlsx";

const DOC_FORMATS: { id: DocFormat; label: string; icon: typeof FileText }[] = [
  { id: "pdf", label: "PDF", icon: FileText },
  { id: "docx", label: "Word", icon: FileText },
  { id: "pptx", label: "PowerPoint", icon: Presentation },
  { id: "xlsx", label: "Excel", icon: FileSpreadsheet }
];

interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments: Attachment[];
  status: "complete" | "streaming" | "stopped" | "error";
  error?: string | null;
  errorMessage?: string;
  usage?: { totalTokens: number; estimated: boolean };
  feedback?: "up" | "down" | null;
  projectId?: string | null;
  model?: string | null;
  sources?: Source[];
  stage?: string | null;
}

function AttIcon({ kind, name = "" }: { kind: string; name?: string }) {
  if (/\.xlsx?$|\.csv$/i.test(name)) return <FileSpreadsheet size={14} />;
  if (/\.pptx?$/i.test(name)) return <Presentation size={14} />;
  if (kind === "image") return <ImageIcon size={14} />;
  if (kind === "zip") return <FileArchive size={14} />;
  if (kind === "code") return <FileCode2 size={14} />;
  return <FileText size={14} />;
}

function AttachmentView({ a }: { a: Attachment }) {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  if (a.kind === "image") {
    return (
      <a className="att att-thumb" href={`/api/files/${a.fileId}/content`} target="_blank" rel="noreferrer">
        <img src={`/api/files/${a.fileId}/content`} alt={a.name} loading="lazy" />
      </a>
    );
  }
  if (a.kind !== "zip") {
    return (
      <a className="att att-link" href={`/api/files/${a.fileId}/content`} download={a.name} title={t("chat.download")}>
        <AttIcon kind={a.kind} name={a.name} />
        <span className="truncate">{a.name}</span>
        <Download size={13} className="dim" />
      </a>
    );
  }
  return (
    <div className="att">
      <AttIcon kind={a.kind} name={a.name} />
      <span className="truncate">{a.name}</span>
      {a.kind === "zip" && (
        <button
          className="link"
          style={{ fontSize: 12, whiteSpace: "nowrap" }}
          onClick={async () => {
            try {
              const r = await api.post(`/api/files/${a.fileId}/import-project`, {});
              navigate(`/app/projects/${r.projectId}`);
            } catch (e) {
              toast(errorText(e), "error");
            }
          }}
        >
          <FolderOpen size={12} style={{ display: "inline", verticalAlign: -2 }} /> {t("chat.importZip")}
        </button>
      )}
    </div>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function DocCard({ a }: { a: Attachment }) {
  const { t } = useI18n();
  const ext = (a.name.split(".").pop() || "").toLowerCase();
  const Icon = ext === "xlsx" ? FileSpreadsheet : ext === "pptx" ? Presentation : FileText;
  const label = { pdf: "PDF", docx: "Word", pptx: "PowerPoint", xlsx: "Excel" }[ext] || ext.toUpperCase();
  return (
    <a className="doc-card" href={`/api/files/${a.fileId}/content`} download={a.name}>
      <span className={`doc-ico doc-${ext}`}><Icon size={20} /></span>
      <span className="grow" style={{ minWidth: 0 }}>
        <span className="doc-name truncate">{a.name}</span>
        <span className="doc-meta">{label}{a.size ? ` · ${formatBytes(a.size)}` : ""}</span>
      </span>
      <span className="btn sm"><Download size={14} /> {t("chat.download")}</span>
    </a>
  );
}

function Sources({ sources }: { sources: Source[] }) {
  const { t } = useI18n();
  return (
    <div className="sources">
      <span className="sources-label"><Globe size={12} /> {t("chat.sources")}</span>
      {sources.map((s, i) => (
        <a key={s.url} className="source" href={s.url} target="_blank" rel="noopener noreferrer" title={s.title}>
          <span className="source-n">{i + 1}</span>
          <span className="truncate">{hostOf(s.url)}</span>
        </a>
      ))}
    </div>
  );
}

function MessageView({
  m, last, busy, onRegenerate, onEdit, project, onProjectUpdate, avatar
}: {
  avatar: ReactNode;
  m: Msg;
  last: boolean;
  busy: boolean;
  onRegenerate: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  project?: ProjectSummary;
  onProjectUpdate: (p: ProjectSummary) => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.content);
  const [feedback, setFeedback] = useState(m.feedback ?? null);
  const [speaking, setSpeaking] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(m.content);
    toast(t("common.copied"));
  };
  const sendFeedback = async (v: "up" | "down") => {
    const next = feedback === v ? null : v;
    setFeedback(next);
    await api.post(`/api/chat/messages/${m.id}/feedback`, { value: next }).catch(() => undefined);
  };
  if (m.role === "user") {
    return (
      <div className="msg user">
        <div className="msg-body">
          {m.attachments.length > 0 && (
            <div className="attachments">
              {m.attachments.map((a) => (
                <AttachmentView key={a.fileId} a={a} />
              ))}
            </div>
          )}
          {editing ? (
            <div className="stack" style={{ minWidth: "min(560px, 80vw)" }}>
              <textarea className="textarea" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button className="btn sm ghost" onClick={() => setEditing(false)}>{t("common.cancel")}</button>
                <button
                  className="btn sm primary"
                  disabled={!draft.trim() || busy}
                  onClick={() => {
                    setEditing(false);
                    onEdit(m.id, draft.trim());
                  }}
                >
                  {t("chat.saveSend")}
                </button>
              </div>
            </div>
          ) : (
            m.content && <div className="bubble">{m.content}</div>
          )}
          {!editing && (
            <div className="msg-actions">
              <button className="icon-btn" onClick={copy} title={t("chat.copy")} aria-label={t("chat.copy")}><Copy size={15} /></button>
              {!m.id.startsWith("tmp-") && (
                <button className="icon-btn" onClick={() => { setDraft(m.content); setEditing(true); }} disabled={busy} title={t("chat.edit")} aria-label={t("chat.edit")}>
                  <Pencil size={15} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
  const streaming = m.status === "streaming";
  return (
    <div className="msg">
      {avatar}
      <div className="msg-body">
        {streaming && !m.content ? (
          m.stage === "searching" ? (
            <div className="stage-line"><Globe size={14} className="pulse" /> {t("chat.searching")}</div>
          ) : m.stage === "document" ? (
            <div className="stage-line"><FilePlus2 size={14} className="pulse" /> {t("chat.creatingDoc")}</div>
          ) : (
            <div className="typing" aria-label={t("chat.thinking")}><i /><i /><i /></div>
          )
        ) : (
          <div className={streaming ? "cursor-host" : ""}>
            <Markdown text={m.content + (streaming ? " ▍" : "")} />
          </div>
        )}
        {m.attachments.length > 0 && (
          <div className="doc-list">
            {m.attachments.map((a) => <DocCard key={a.fileId} a={a} />)}
          </div>
        )}
        {m.sources && m.sources.length > 0 && <Sources sources={m.sources} />}
        {project && <ProjectCard initial={project} onUpdate={onProjectUpdate} />}
        {m.status === "stopped" && <div className="dim" style={{ fontSize: 12.5, marginTop: 6 }}>{t("chat.stopped")}</div>}
        {m.status === "error" && m.error === "insufficient_tokens" && <UpgradeCard />}
        {m.status === "error" && m.error !== "insufficient_tokens" && (
          <div className="alert error msg-error">
            <AlertTriangle size={16} />
            <div className="grow">
              {m.errorMessage || t("err.generic")}
            </div>
          </div>
        )}
        {!streaming && (
          <div className="msg-actions">
            {m.content && <button className="icon-btn" onClick={copy} title={t("chat.copy")} aria-label={t("chat.copy")}><Copy size={15} /></button>}
            {last && !m.id.startsWith("tmp-") && (
              <button className="icon-btn" onClick={() => onRegenerate(m.id)} disabled={busy} title={t("chat.regenerate")} aria-label={t("chat.regenerate")}>
                <RefreshCw size={15} />
              </button>
            )}
            {m.content && !m.id.startsWith("tmp-") && (
              <>
                <button className={`icon-btn ${feedback === "up" ? "active" : ""}`} onClick={() => sendFeedback("up")} title={t("chat.goodResponse")} aria-label={t("chat.goodResponse")}><ThumbsUp size={15} /></button>
                <button className={`icon-btn ${feedback === "down" ? "active" : ""}`} onClick={() => sendFeedback("down")} title={t("chat.badResponse")} aria-label={t("chat.badResponse")}><ThumbsDown size={15} /></button>
              </>
            )}
            {m.content && speechSynthesisSupported() && (
              <button
                className="icon-btn"
                title={speaking ? t("chat.stopReading") : t("chat.readAloud")}
                aria-label={speaking ? t("chat.stopReading") : t("chat.readAloud")}
                onClick={() => {
                  if (speaking) {
                    speechSynthesis.cancel();
                    setSpeaking(false);
                  } else {
                    setSpeaking(true);
                    speakText(m.content, speechLang(locale), () => setSpeaking(false));
                  }
                }}
              >
                {speaking ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
            )}
            {m.usage && m.usage.totalTokens > 0 && (
              <span className="msg-meta mono">{t("chat.usage", { n: formatNumber(m.usage.totalTokens, locale) })}{m.usage.estimated ? " ~" : ""}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface Pending {
  id: string;
  name: string;
  kind: string;
  uploading: boolean;
}

export function ChatPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, locale, errorText } = useI18n();
  const { user, config, plan, balance, setBalance, refreshBalance } = useSession();
  const { upsert, reload } = useConversations();
  const toast = useToast();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [projects, setProjects] = useState<Record<string, ProjectSummary>>({});
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState("");
  const [files, setFiles] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [build, setBuild] = useState(false);
  const [model, setModel] = useState<string>("");
  const [recording, setRecording] = useState<MediaRecorder | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [dictation, setDictation] = useState<Dictation | null>(null);
  const [assistant, setAssistant] = useState<AssistantInfo | null>(null);
  const [webSearch, setWebSearch] = useState(false);
  const [docFormat, setDocFormat] = useState<DocFormat | null>(null);
  const [docMenu, setDocMenu] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [title, setTitle] = useState("");
  const docMenuRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const skipLoad = useRef<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (cid: string) => {
    setLoading(true);
    try {
      const r = await api.get(`/api/chat/conversations/${cid}`);
      setMessages(r.messages);
      setAssistant(r.assistant || null);
      setTitle(r.conversation?.title || "");
      setProjects(Object.fromEntries(r.projects.map((p: any) => [p.id, p])));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) navigate("/app", { replace: true });
      else toast(errorText(e), "error");
    } finally {
      setLoading(false);
    }
  }, [navigate, toast, errorText]);

  useEffect(() => {
    if (id && skipLoad.current === id) {
      skipLoad.current = null;
      return;
    }
    abortRef.current?.abort();
    setBusy(false);
    if (!id) {
      setMessages([]);
      setProjects({});
      setAssistant(null);
      setTitle("");
      return;
    }
    void load(id);
  }, [id, load]);

  useEffect(() => {
    try {
      const pre = sessionStorage.getItem("obs_prefill");
      if (pre) {
        sessionStorage.removeItem("obs_prefill");
        setInput(pre);
        window.setTimeout(() => taRef.current?.focus(), 50);
      }
    } catch {}
  }, [id]);

  useEffect(() => {
    if (!docMenu) return;
    const close = (e: MouseEvent) => !docMenuRef.current?.contains(e.target as Node) && setDocMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [docMenu]);

  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 260)}px`;
  }, [input]);

  const onScroll = () => {
    const el = threadRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const runStream = async (url: string, body: unknown, assistantTmpId: string, cid: string): Promise<string | null> => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    stick.current = true;
    let realId = assistantTmpId;
    let text = "";
    let completed = false;
    try {
      await streamPost(
        url,
        body,
        {
          onEvent: (ev, data) => {
            if (ev === "start") {
              realId = data.messageId;
              setMessages((ms) => ms.map((m) => (m.id === assistantTmpId ? { ...m, id: realId } : m)));
            } else if (ev === "status") {
              setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, stage: data.stage } : m)));
              if (data.stage === "search_failed") toast(t("chat.searchFailed"), "info");
            } else if (ev === "sources") {
              setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, sources: data.sources, stage: null } : m)));
            } else if (ev === "delta") {
              text += data.text;
              setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, content: m.content + data.text, stage: null } : m)));
            } else if (ev === "done") {
              completed = true;
              setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, status: "complete", usage: data.usage, model: data.model } : m)));
              if (data.balance) setBalance(data.balance);
            } else if (ev === "error") {
              const msg = errorText(new ApiError(0, data.code, data.message, data.details));
              setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, status: "error", error: data.code, errorMessage: msg } : m)));
            }
          }
        },
        ctrl.signal
      );
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setMessages((ms) => ms.map((m) => (m.id === realId && m.status === "streaming" ? { ...m, status: "stopped" } : m)));
      } else {
        setMessages((ms) => ms.map((m) => (m.id === realId ? { ...m, status: "error", error: (e as ApiError).code, errorMessage: errorText(e) } : m)));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      upsert({ id: cid, lastMessageAt: new Date().toISOString() });
      void reload();
      if (!realId.startsWith("tmp-")) void load(cid);
      else void refreshBalance();
    }
    return completed ? text : null;
  };

  const ensureConversation = async () => {
    if (id) return id;
    const r = await api.post("/api/chat/conversations", {});
    skipLoad.current = r.conversation.id;
    upsert(r.conversation);
    navigate(`/app/c/${r.conversation.id}`, { replace: true });
    return r.conversation.id as string;
  };

  const send = async (textArg?: string, opts: { plain?: boolean } = {}): Promise<string | null> => {
    const text = (textArg ?? input).trim();
    const ready = opts.plain ? [] : files.filter((f) => !f.uploading);
    if ((!text && !ready.length) || busy || (!opts.plain && files.some((f) => f.uploading))) return null;
    if (build && !opts.plain) {
      if (text.length < 8) return null;
      setBusy(true);
      try {
        const r = await api.post("/api/projects/generate", { prompt: text, conversationId: id, language: user?.preferences.aiLanguage });
        setInput("");
        setBuild(false);
        skipLoad.current = null;
        if (r.conversationId !== id) navigate(`/app/c/${r.conversationId}`);
        else await load(r.conversationId);
        void reload();
      } catch (e) {
        toast(errorText(e), "error");
        if ((e as ApiError).code === "insufficient_tokens") void refreshBalance();
      } finally {
        setBusy(false);
      }
      return null;
    }
    if (!opts.plain) {
      setInput("");
      setFiles([]);
    }
    let cid: string;
    try {
      cid = await ensureConversation();
    } catch (e) {
      toast(errorText(e), "error");
      return null;
    }
    if (docFormat && !opts.plain) {
      const format = docFormat;
      const tmpUser = `tmp-u-${Date.now()}`;
      const tmpAi = `tmp-a-${Date.now()}`;
      setMessages((ms) => [
        ...ms,
        { id: tmpUser, role: "user", content: text, attachments: ready.map((f) => ({ fileId: f.id, kind: f.kind, name: f.name, mime: "", size: 0 })), status: "complete" },
        { id: tmpAi, role: "assistant", content: "", attachments: [], status: "streaming", stage: "document" }
      ]);
      if (!messages.length) upsert({ id: cid, title: text.slice(0, 60) });
      setBusy(true);
      stick.current = true;
      try {
        const r = await api.post(`/api/chat/conversations/${cid}/document`, { content: text, format, attachments: ready.map((f) => f.id) });
        setMessages((ms) => ms.map((m) => (m.id === tmpAi ? r.message : m)));
        if (r.balance) setBalance(r.balance);
        setDocFormat(null);
      } catch (e) {
        const err = e as ApiError;
        setMessages((ms) => ms.map((m) => (m.id === tmpAi ? { ...m, status: "error", error: err.code, errorMessage: errorText(e) } : m)));
        if (err.code === "insufficient_tokens") void refreshBalance();
      } finally {
        setBusy(false);
        upsert({ id: cid, lastMessageAt: new Date().toISOString() });
        void reload();
        void load(cid);
      }
      return null;
    }
    const tmpUser = `tmp-u-${Date.now()}`;
    const tmpAi = `tmp-a-${Date.now()}`;
    setMessages((ms) => [
      ...ms,
      { id: tmpUser, role: "user", content: text, attachments: ready.map((f) => ({ fileId: f.id, kind: f.kind, name: f.name, mime: "", size: 0 })), status: "complete" },
      { id: tmpAi, role: "assistant", content: "", attachments: [], status: "streaming" }
    ]);
    if (!messages.length) upsert({ id: cid, title: text.slice(0, 60) || ready[0]?.name || "New conversation" });
    const search = webSearch && Boolean(config?.features?.webSearch) && !opts.plain;
    if (search) setMessages((ms) => ms.map((m) => (m.id === tmpAi ? { ...m, stage: "searching" } : m)));
    return runStream(`/api/chat/conversations/${cid}/messages`, { content: text, attachments: ready.map((f) => f.id), model: model || undefined, webSearch: search }, tmpAi, cid);
  };

  const regenerate = async (messageId: string) => {
    if (!id || busy) return;
    const tmpAi = `tmp-a-${Date.now()}`;
    setMessages((ms) => {
      const idx = ms.findIndex((m) => m.id === messageId);
      return [...ms.slice(0, idx), { id: tmpAi, role: "assistant", content: "", attachments: [], status: "streaming" }];
    });
    await runStream(`/api/chat/messages/${messageId}/regenerate`, { model: model || undefined, webSearch: webSearch && Boolean(config?.features?.webSearch) }, tmpAi, id);
  };

  const editAndResend = async (messageId: string, text: string) => {
    if (!id || busy) return;
    const tmpAi = `tmp-a-${Date.now()}`;
    setMessages((ms) => {
      const idx = ms.findIndex((m) => m.id === messageId);
      return [...ms.slice(0, idx), { ...ms[idx]!, content: text }, { id: tmpAi, role: "assistant", content: "", attachments: [], status: "streaming" }];
    });
    await runStream(`/api/chat/messages/${messageId}/edit`, { content: text, model: model || undefined, webSearch: webSearch && Boolean(config?.features?.webSearch) }, tmpAi, id);
  };

  const stop = () => abortRef.current?.abort();

  const onPickFiles = async (list: FileList | null) => {
    if (!list) return;
    for (const file of Array.from(list).slice(0, 10)) {
      const tmp = `up-${Math.random()}`;
      const kind = file.type.startsWith("image/") ? "image" : /\.zip$/i.test(file.name) ? "zip" : /\.(pdf|txt|md)$/i.test(file.name) ? "document" : "code";
      setFiles((f) => [...f, { id: tmp, name: file.name, kind, uploading: true }]);
      try {
        const r = await api.upload("/api/files", "file", file, file.name);
        setFiles((f) => f.map((x) => (x.id === tmp ? { id: r.file.id, name: r.file.name, kind: r.file.kind, uploading: false } : x)));
      } catch (e) {
        setFiles((f) => f.filter((x) => x.id !== tmp));
        toast(`${t("chat.uploadFailed")}: ${errorText(e)}`, "error");
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const toggleRecording = async () => {
    if (dictation) {
      dictation.stop();
      return;
    }
    if (recording) {
      recording.stop();
      return;
    }
    if (speechRecognitionSupported()) {
      const base = input.trim();
      const d = dictate(speechLang(locale, user?.preferences.aiLanguage), (txt) => setInput(base ? `${base} ${txt}` : txt), { continuous: true });
      setDictation(d);
      d.promise
        .catch((err) => toast(err?.code === "not-allowed" ? t("voice.denied") : t("voice.error"), "error"))
        .finally(() => {
          setDictation(null);
          taRef.current?.focus();
        });
      return;
    }
    if (!config?.voice.transcription) {
      toast(t("chat.voiceUnavailable"), "info");
      return;
    }
    if (!plan?.voiceInput) {
      toast(t("err.plan_upgrade_required"), "info");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecording(null);
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 1000) return;
        setTranscribing(true);
        try {
          const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
          const r = await api.upload("/api/files/transcribe", "audio", blob, `voice.${ext}`, { language: user?.preferences.aiLanguage || "auto" });
          setInput((v) => (v ? `${v} ${r.text}` : r.text));
          taRef.current?.focus();
        } catch (e) {
          toast(errorText(e), "error");
        } finally {
          setTranscribing(false);
        }
      };
      rec.start();
      setRecording(rec);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const icons = [Layers, Code2, Bug, Sparkles];
  const rawSuggestions = (config?.ai.suggestions?.[locale] || []).filter(Boolean);
  const suggestions = (rawSuggestions.length ? rawSuggestions : [`build: ${t("chat.suggest1")}`, t("chat.suggest2"), t("chat.suggest3"), t("chat.suggest4")]).map((s, i) => {
    const build = /^build:\s*/i.test(s);
    return { icon: build ? Hammer : icons[i % icons.length]!, text: s.replace(/^build:\s*/i, ""), build };
  });
  const personaName = user?.preferences.aiName || "";
  const personaPhoto = user?.preferences.aiAvatarUrl || null;
  const aiAvatar = assistant ? (
    <AssistantAvatar name={assistant.name} color={assistant.color} src={assistant.avatarUrl} size={30} />
  ) : personaName || personaPhoto ? (
    <AssistantAvatar name={personaName || "OBSYDIA"} src={personaPhoto} size={30} />
  ) : (
    <img className="msg-ai-avatar mark" src="/obsydia-avatar.png" alt="" />
  );
  const voiceAvailable = speechRecognitionSupported() && speechSynthesisSupported();
  const searchOn = Boolean(config?.features?.webSearch);
  const welcomeTitle = (locale === "fr" ? config?.ai.welcomeMessageFr : config?.ai.welcomeMessage) || config?.ai.welcomeMessage;
  const welcomeSub = config?.ai.welcomeSubtitle?.[locale] ?? t("brand.tagline");
  const models = config?.ai.models || [];
  const placeholder = build
    ? t("chat.placeholderBuild")
    : docFormat
      ? t("chat.placeholderDoc", { format: DOC_FORMATS.find((f) => f.id === docFormat)!.label })
      : t("chat.placeholder", { name: assistant?.name || personaName || config?.ai.displayName || "OBSYDIA" });
  const showWelcome = messages.length === 0 && !loading && (!id || assistant);

  return (
    <div className="chat">
      {id && (messages.length > 0 || voiceAvailable) && (
        <div className="chat-actions">
          {assistant && (
            <Link to="/app/assistants" className="chat-asst" title={assistant.description}>
              <AssistantAvatar name={assistant.name} color={assistant.color} src={assistant.avatarUrl} size={20} /> <span className="truncate">{assistant.name}</span>
            </Link>
          )}
          {messages.length > 0 && (
            <button className="icon-btn chat-action" onClick={() => setShareOpen(true)} title={t("share.title")} aria-label={t("share.title")}>
              <Share2 size={17} />
            </button>
          )}
        </div>
      )}
      {id && <ShareDialog conversationId={id} open={shareOpen} onClose={() => setShareOpen(false)} title={title || "OBSYDIA AI"} />}
      <VoiceMode
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        lang={user?.preferences.aiLanguage}
        title={assistant ? assistant.name : personaName || undefined}
        onAsk={(text) => send(text, { plain: true })}
      />
      <div className="thread" ref={threadRef} onScroll={onScroll}>
        {showWelcome && assistant ? (
          <div className="welcome">
            <AssistantAvatar name={assistant.name} color={assistant.color} src={assistant.avatarUrl} size={64} />
            <h1 style={{ marginTop: 18 }}>{assistant.name}</h1>
            {assistant.description && <p>{assistant.description}</p>}
            <div className="dim" style={{ fontSize: 12.5, margin: "6px 0 24px" }}>{t("assistants.by", { name: assistant.authorName || "—" })}</div>
            {assistant.starters.length > 0 && (
              <div className="suggestions">
                {assistant.starters.map((s) => (
                  <button key={s} className="suggestion" onClick={() => void send(s)}>
                    <Sparkles size={16} />
                    <span>{s}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : showWelcome ? (
          <div className="welcome">
            {personaName || personaPhoto ? <AssistantAvatar name={personaName || "OBSYDIA"} src={personaPhoto} size={56} /> : <Mark size={56} />}
            <h1 style={{ marginTop: 20 }}>{personaName ? t("persona.welcome", { name: personaName }) : welcomeTitle}</h1>
            {welcomeSub && <p>{welcomeSub}</p>}
            <div className="suggestions">
              {suggestions.map((s) => (
                <button
                  key={s.text}
                  className="suggestion"
                  onClick={() => {
                    setInput(s.text);
                    if (s.build) setBuild(true);
                    taRef.current?.focus();
                  }}
                >
                  <s.icon size={16} />
                  <span>{s.text}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="thread-inner">
            {loading && messages.length === 0
              ? [1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 18, width: `${90 - i * 15}%`, margin: "18px 0" }} />)
              : messages.map((m) => (
                  <MessageView
                    avatar={aiAvatar}
                    key={m.id}
                    m={m}
                    last={m.id === lastAssistant?.id}
                    busy={busy}
                    onRegenerate={regenerate}
                    onEdit={editAndResend}
                    project={m.projectId && m.role === "assistant" ? projects[m.projectId] : undefined}
                    onProjectUpdate={() => id && load(id)}
                  />
                ))}
            {Object.values(projects)
              .filter((p) => !messages.some((m) => m.role === "assistant" && m.projectId === p.id))
              .map((p) => (
                <div className="msg" key={p.id}>
                  {aiAvatar}
                  <div className="msg-body">
                    <ProjectCard initial={p} onUpdate={() => id && load(id)} />
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
      <div className="composer-wrap">
        {balance && balance.remaining < Math.max(1500, balance.total * 0.05) && <UpgradeCard compact />}
        <div className={`composer ${build ? "build" : ""} ${docFormat ? "doc" : ""}`}>
          {docFormat && (
            <div className="composer-files">
              <span className="chip chip-mode">
                {(() => {
                  const f = DOC_FORMATS.find((x) => x.id === docFormat)!;
                  return (
                    <>
                      <f.icon size={13} /> {t("chat.docMode", { format: f.label })}
                    </>
                  );
                })()}
                <button onClick={() => setDocFormat(null)} aria-label={t("common.close")}><X size={12} /></button>
              </span>
            </div>
          )}
          {files.length > 0 && (
            <div className="composer-files">
              {files.map((f) => (
                <span key={f.id} className="chip">
                  {f.uploading ? <Loader2 size={13} className="spin" /> : <AttIcon kind={f.kind} />}
                  <span className="truncate">{f.name}</span>
                  <button onClick={() => setFiles((l) => l.filter((x) => x.id !== f.id))} aria-label={t("common.delete")}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={taRef}
            rows={1}
            value={input}
            placeholder={recording || dictation ? t("chat.recording") : transcribing ? t("chat.transcribing") : placeholder}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                void send();
              }
            }}
            aria-label={placeholder}
          />
          <div className="composer-bar">
            <input ref={fileRef} type="file" multiple hidden accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.md,.zip,.js,.mjs,.cjs,.jsx,.ts,.tsx,.json,.html,.css,.scss,.py,.java,.go,.rs,.php,.rb,.c,.cpp,.h,.cs,.sql,.yml,.yaml,.sh,.vue,.svelte,.xml,.csv" onChange={(e) => onPickFiles(e.target.files)} />
            <button className="icon-btn" onClick={() => fileRef.current?.click()} title={`${t("chat.attach")} — ${t("chat.attachmentKinds")}`} aria-label={t("chat.attach")} disabled={build}>
              <Paperclip size={18} />
            </button>
            <button className={`icon-btn ${recording || dictation ? "rec" : ""}`} onClick={toggleRecording} title={t("chat.voice")} aria-label={t("chat.voice")} disabled={transcribing}>
              {transcribing ? <Loader2 size={18} className="spin" /> : <Mic size={18} />}
            </button>
            <div className="doc-menu-host" ref={docMenuRef}>
              <button className={`icon-btn ${docFormat ? "active" : ""}`} onClick={() => setDocMenu((v) => !v)} title={t("chat.createDoc")} aria-label={t("chat.createDoc")} aria-expanded={docMenu} disabled={build}>
                <FilePlus2 size={18} />
              </button>
              {docMenu && (
                <div className="menu doc-menu">
                  <div className="menu-label">{t("chat.createDoc")}</div>
                  {DOC_FORMATS.map((f) => (
                    <button
                      key={f.id}
                      onClick={() => {
                        setDocFormat(f.id);
                        setBuild(false);
                        setDocMenu(false);
                        taRef.current?.focus();
                      }}
                    >
                      <f.icon size={14} /> <span className="grow">{f.label}</span> {docFormat === f.id && <Check size={13} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {searchOn && (
              <button className={`toggle-chip ${webSearch ? "on" : ""}`} onClick={() => setWebSearch((v) => !v)} title={t("chat.webSearchHint")} aria-pressed={webSearch} disabled={build || Boolean(docFormat)}>
                <Globe size={14} /> <span className="chip-text">{t("chat.webSearch")}</span>
              </button>
            )}
            <button
              className={`toggle-chip ${build ? "on" : ""}`}
              onClick={() => {
                setBuild((b) => !b);
                setDocFormat(null);
              }}
              title={t("chat.buildModeHint")}
              aria-pressed={build}
            >
              <Hammer size={14} /> <span className="chip-text">{t("chat.buildMode")}</span>
            </button>
            <div className="grow" />
            {models.length > 1 && (
              <select className="model-select" value={model || config?.ai.model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
                {models.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            )}
            {voiceAvailable && !busy && !input.trim() && !files.length ? (
              <button className="send voice-send" onClick={() => setVoiceOpen(true)} aria-label={t("voice.title")} title={t("voice.title")}>
                <AudioLines size={18} />
              </button>
            ) : busy && !build && !docFormat ? (
              <button className="send stop" onClick={stop} aria-label={t("chat.stop")} title={t("chat.stop")}>
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button className="send" onClick={() => send()} disabled={busy || (!input.trim() && !files.length) || files.some((f) => f.uploading)} aria-label={t("chat.send")}>
                {busy ? <Loader2 size={16} className="spin" /> : <ArrowUp size={18} />}
              </button>
            )}
          </div>
        </div>
        <div className="composer-note">{t("chat.disclaimer")}</div>
      </div>
    </div>
  );
}
