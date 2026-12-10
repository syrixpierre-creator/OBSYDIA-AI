import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Eye, Loader2, MessageSquare, Sparkles, ArrowRight, FileText } from "lucide-react";
import { api, formatDate, formatNumber } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";
import { Logo, Mark } from "../components/Logo";
import { Markdown } from "../components/Markdown";
import { AssistantAvatar } from "../components/AssistantAvatar";

function PublicFrame({ children, cta }: { children: React.ReactNode; cta: string }) {
  const { t } = useI18n();
  const { user } = useSession();
  return (
    <div className="pub">
      <header className="pub-head">
        <Logo />
        {user ? (
          <Link to="/app" className="btn sm primary">{t("nav.openApp")}</Link>
        ) : (
          <div className="row" style={{ gap: 8 }}>
            <Link to="/login" className="btn sm ghost">{t("nav.login")}</Link>
            <Link to={cta} className="btn sm primary">{t("nav.signup")}</Link>
          </div>
        )}
      </header>
      {children}
    </div>
  );
}

function CtaCard({ to, title, body }: { to: string; title: string; body: string }) {
  const { t } = useI18n();
  const { user } = useSession();
  return (
    <div className="pub-cta">
      <Mark size={34} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="pub-cta-title">{title}</div>
        <div className="muted" style={{ fontSize: 14 }}>{body}</div>
      </div>
      <Link to={user ? "/app" : to} className="btn primary lg">
        {user ? t("nav.openApp") : t("share.ctaButton")} <ArrowRight size={16} />
      </Link>
    </div>
  );
}

export function PublicShare() {
  const { slug } = useParams();
  const { t, locale } = useI18n();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    api.get(`/api/public/shares/${slug}`).then((r) => {
      setD(r.share);
      document.title = `${r.share.title} · OBSYDIA AI`;
    }).catch(() => setErr(true));
  }, [slug]);
  const cta = d?.referralCode ? `/register?ref=${encodeURIComponent(d.referralCode)}` : "/register";

  return (
    <PublicFrame cta={cta}>
      <main className="pub-main">
        {err ? (
          <div className="card empty" style={{ marginTop: 40 }}>
            <MessageSquare size={26} color="var(--text-tertiary)" />
            <h3>{t("share.notFound")}</h3>
            <p>{t("share.notFoundD")}</p>
            <Link to="/" className="btn primary" style={{ marginTop: 16 }}>{t("share.discover")}</Link>
          </div>
        ) : !d ? (
          <div className="center-screen" style={{ minHeight: 300 }}><Loader2 className="spin" size={20} /></div>
        ) : (
          <>
            <div className="pub-title">
              <span className="badge"><Sparkles size={11} /> {t("share.sharedChat")}</span>
              <h1>{d.title}</h1>
              <div className="dim row" style={{ gap: 10, fontSize: 13, flexWrap: "wrap" }}>
                <span>{t("assistants.by", { name: d.authorName || "—" })}</span>
                <span>·</span>
                <span>{formatDate(d.updatedAt || d.createdAt, locale, false)}</span>
                <span>·</span>
                <span className="row" style={{ gap: 4 }}><Eye size={13} /> {formatNumber(d.views, locale)}</span>
              </div>
            </div>
            <div className="pub-thread">
              {d.messages.map((m: any, i: number) =>
                m.role === "user" ? (
                  <div key={i} className="msg user"><div className="msg-body"><div className="bubble">{m.content}</div></div></div>
                ) : (
                  <div key={i} className="msg">
                    <img className="msg-ai-avatar mark" src="/obsydia-avatar.png" alt="" />
                    <div className="msg-body">
                      <Markdown text={m.content} />
                      {m.attachments?.length > 0 && (
                        <div className="dim row" style={{ gap: 6, fontSize: 12.5, marginTop: 6 }}><FileText size={13} /> {m.attachments.join(", ")}</div>
                      )}
                    </div>
                  </div>
                )
              )}
            </div>
            <CtaCard to={cta} title={t("share.ctaTitle")} body={t("share.ctaBody")} />
          </>
        )}
      </main>
    </PublicFrame>
  );
}

export function PublicAssistant() {
  const { slug } = useParams();
  const { t, locale } = useI18n();
  const { user } = useSession();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    api.get(`/api/public/assistants/${slug}`).then((r) => {
      setD(r.assistant);
      document.title = `${r.assistant.name} · OBSYDIA AI`;
    }).catch(() => setErr(true));
  }, [slug]);
  const next = `/app/assistants?open=${encodeURIComponent(slug || "")}`;
  const go = user ? next : `/register?next=${encodeURIComponent(next)}`;

  return (
    <PublicFrame cta="/register">
      <main className="pub-main narrow">
        {err ? (
          <div className="card empty" style={{ marginTop: 40 }}>
            <MessageSquare size={26} color="var(--text-tertiary)" />
            <h3>{t("assistants.notFound")}</h3>
            <Link to="/" className="btn primary" style={{ marginTop: 16 }}>{t("share.discover")}</Link>
          </div>
        ) : !d ? (
          <div className="center-screen" style={{ minHeight: 300 }}><Loader2 className="spin" size={20} /></div>
        ) : (
          <div className="card pub-asst">
            <AssistantAvatar name={d.name} color={d.color} src={d.avatarUrl} size={76} />
            <h1>{d.name}</h1>
            {d.description && <p className="muted">{d.description}</p>}
            <div className="dim" style={{ fontSize: 13 }}>{t("assistants.by", { name: d.authorName || "—" })} · {t("assistants.uses", { n: formatNumber(d.uses, locale) })}</div>
            {d.starters?.length > 0 && (
              <div className="pub-starters">
                {d.starters.map((s: string) => <div key={s} className="suggestion static"><Sparkles size={14} /> <span>{s}</span></div>)}
              </div>
            )}
            <Link to={go} className="btn primary lg" style={{ marginTop: 20 }}>
              <MessageSquare size={16} /> {t("assistants.chatWith", { name: d.name })}
            </Link>
          </div>
        )}
      </main>
    </PublicFrame>
  );
}
