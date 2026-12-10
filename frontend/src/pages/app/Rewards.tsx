import { useEffect, useState } from "react";
import { Award, Flame, Gift, Loader2, Trophy, Users, Sparkles, Lock, Check } from "lucide-react";
import { api, formatNumber, relativeTime } from "../../lib/api";
import { useI18n, type TKey } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import { useToast } from "../../components/Toast";

interface Status {
  streak: number;
  best: number;
  claimedToday: boolean;
  nextReward: number;
  dailyTokens: number;
  streakBonusTokens: number;
  streakBonusEvery: number;
  claimsToStreakBonus: number;
  totalTokens: number;
  totalClaims: number;
  nextClaimAt: string;
  badges: { id: string; earned: boolean }[];
}

type Board = Record<"referrers" | "streaks" | "creators", { name: string; plan: string; score: number }[]>;

export function Rewards() {
  const { t, locale, errorText } = useI18n();
  const { setBalance } = useSession();
  const toast = useToast();
  const [s, setS] = useState<Status | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [tab, setTab] = useState<keyof Board>("streaks");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get("/api/rewards").then(setS).catch((e) => toast(errorText(e), "error"));
    api.get("/api/rewards/leaderboard").then(setBoard).catch(() => undefined);
  }, []);

  const claim = async () => {
    setBusy(true);
    try {
      const r = await api.post("/api/rewards/claim", {});
      setS(r.status);
      if (r.balance) setBalance(r.balance);
      toast(t("rewards.claimed", { n: formatNumber(r.tokens ?? r.status.dailyTokens, locale) }));
      window.dispatchEvent(new Event("obs:rewards"));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const week = s ? Array.from({ length: s.streakBonusEvery }, (_, i) => i) : [];
  const done = s ? (s.claimedToday ? s.streak % s.streakBonusEvery || s.streakBonusEvery : s.streak % s.streakBonusEvery) : 0;

  return (
    <div className="content">
      <div className="page">
        <div className="page-head">
          <div>
            <h1>{t("rewards.title")}</h1>
            <p>{t("rewards.sub")}</p>
          </div>
        </div>
        {!s ? (
          <div className="center-screen" style={{ minHeight: 200 }}><Loader2 className="spin" size={20} /></div>
        ) : (
          <>
            <div className="card reward-hero">
              <div className="reward-flame"><Flame size={30} /></div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="reward-streak">{s.streak === 1 ? t("rewards.streakOne") : t("rewards.streak", { n: s.streak })}</div>
                <div className="muted" style={{ fontSize: 13.5 }}>
                  {s.claimedToday ? t("rewards.comeBack", { when: relativeTime(s.nextClaimAt, locale) }) : t("rewards.todayReward", { n: formatNumber(s.nextReward, locale) })}
                </div>
                <div className="reward-week">
                  {week.map((i) => {
                    const filled = i < done;
                    const last = i === s.streakBonusEvery - 1;
                    return (
                      <div key={i} className={`reward-day ${filled ? "on" : ""} ${last ? "bonus" : ""}`}>
                        {filled ? <Check size={13} /> : last ? <Gift size={13} /> : i + 1}
                      </div>
                    );
                  })}
                </div>
                <div className="dim" style={{ fontSize: 12.5, marginTop: 8 }}>
                  {t("rewards.bonusHint", { n: s.claimsToStreakBonus, tokens: formatNumber(s.streakBonusTokens, locale) })}
                </div>
              </div>
              <button className="btn primary lg" disabled={s.claimedToday || busy} onClick={claim}>
                {busy ? <Loader2 size={16} className="spin" /> : s.claimedToday ? <Check size={16} /> : <Gift size={16} />}
                {s.claimedToday ? t("rewards.claimedToday") : t("rewards.claim", { n: formatNumber(s.nextReward, locale) })}
              </button>
            </div>
            <div className="grid cols-4" style={{ margin: "16px 0" }}>
              <div className="card stat"><span className="label">{t("rewards.current")}</span><div className="v">{s.streak}</div></div>
              <div className="card stat"><span className="label">{t("rewards.best")}</span><div className="v">{s.best}</div></div>
              <div className="card stat"><span className="label">{t("rewards.days")}</span><div className="v">{s.totalClaims}</div></div>
              <div className="card stat"><span className="label">{t("rewards.earned")}</span><div className="v">{formatNumber(s.totalTokens, locale)}</div></div>
            </div>
            <h2 className="section-title">{t("rewards.badges")}</h2>
            <div className="badge-grid">
              {s.badges.map((b) => (
                <div key={b.id} className={`badge-tile ${b.earned ? "earned" : ""}`}>
                  <div className="badge-ico">{b.earned ? <Award size={20} /> : <Lock size={16} />}</div>
                  <div className="badge-name">{t(`badge.${b.id}` as TKey)}</div>
                  <div className="badge-desc">{t(`badge.${b.id}.d` as TKey)}</div>
                </div>
              ))}
            </div>
            <h2 className="section-title" style={{ marginTop: 28 }}>{t("rewards.leaderboard")}</h2>
            <div className="seg" style={{ marginBottom: 12 }}>
              {(["streaks", "referrers", "creators"] as const).map((k) => (
                <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
                  {k === "streaks" ? <Flame size={13} /> : k === "referrers" ? <Users size={13} /> : <Sparkles size={13} />} {t(`rewards.lb.${k}` as TKey)}
                </button>
              ))}
            </div>
            <div className="card">
              {board && board[tab].length ? (
                board[tab].map((r, i) => (
                  <div key={i} className="lb-row">
                    <span className={`lb-rank r${i + 1}`}>{i < 3 ? <Trophy size={14} /> : i + 1}</span>
                    <span className="grow truncate">{r.name || "—"}</span>
                    {r.plan !== "free" && <span className="badge">{t(`plan.${r.plan}` as TKey)}</span>}
                    <span className="mono lb-score">{formatNumber(r.score, locale)}</span>
                  </div>
                ))
              ) : (
                <div className="empty"><Trophy size={22} color="var(--text-tertiary)" /><p style={{ marginTop: 10 }}>{t("rewards.lbEmpty")}</p></div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
