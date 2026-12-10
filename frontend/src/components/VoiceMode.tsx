import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mic, MicOff, X } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { dictate, speakText, speechLang, unlockSpeech, type Dictation } from "../lib/speech";

type Phase = "listening" | "thinking" | "speaking" | "paused" | "error";

export function VoiceMode({ open, onClose, onAsk, lang: pref, title }: { open: boolean; onClose: () => void; onAsk: (text: string) => Promise<string | null>; lang?: string; title?: string }) {
  const { t, locale } = useI18n();
  const [phase, setPhase] = useState<Phase>("paused");
  const [heard, setHeard] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const active = useRef(false);
  const rec = useRef<Dictation | null>(null);
  const lang = speechLang(locale, pref);

  const listen = useCallback(() => {
    if (!active.current) return;
    setPhase("listening");
    setHeard("");
    setError("");
    const d = dictate(lang, setHeard);
    rec.current = d;
    d.promise
      .then(async (text) => {
        rec.current = null;
        if (!active.current) return;
        if (!text) {
          setPhase("paused");
          return;
        }
        setPhase("thinking");
        setAnswer("");
        const reply = await onAsk(text);
        if (!active.current) return;
        if (!reply) {
          setPhase("paused");
          return;
        }
        setAnswer(reply);
        setPhase("speaking");
        speakText(reply, lang, () => {
          if (active.current) listen();
        });
      })
      .catch((err) => {
        rec.current = null;
        if (!active.current) return;
        setPhase("error");
        setError(err?.code === "not-allowed" || err?.code === "service-not-allowed" ? t("voice.denied") : t("voice.error"));
      });
  }, [lang, onAsk, t]);

  useEffect(() => {
    if (!open) return;
    active.current = true;
    unlockSpeech();
    listen();
    return () => {
      active.current = false;
      rec.current?.abort();
      rec.current = null;
      speechSynthesis.cancel();
    };
  }, [open, listen]);

  if (!open) return null;

  const toggle = () => {
    if (phase === "listening") {
      rec.current?.stop();
      return;
    }
    if (phase === "speaking") speechSynthesis.cancel();
    listen();
  };

  const label =
    phase === "listening" ? t("voice.listening") : phase === "thinking" ? t("voice.thinking") : phase === "speaking" ? t("voice.speaking") : phase === "error" ? error : t("voice.tap");

  return createPortal(
    <div className="voice" role="dialog" aria-modal="true" aria-label={t("voice.title")}>
      <div className="voice-top">
        <span className="voice-title">{title || t("voice.title")}</span>
        <button className="icon-btn" onClick={onClose} aria-label={t("common.close")}><X size={20} /></button>
      </div>
      <div className="voice-center">
        <button className={`voice-orb ${phase}`} onClick={toggle} aria-label={label}>
          <span className="voice-ring r1" />
          <span className="voice-ring r2" />
          <img src="/obsydia-avatar.png" alt="" />
        </button>
        <div className="voice-state">{label}</div>
        <div className="voice-text">{phase === "listening" || phase === "thinking" ? heard : phase === "speaking" ? answer.slice(0, 280) + (answer.length > 280 ? "…" : "") : ""}</div>
      </div>
      <div className="voice-bottom">
        <button className={`voice-btn ${phase === "listening" ? "on" : ""}`} onClick={toggle} aria-label={phase === "listening" ? t("voice.pause") : t("voice.talk")}>
          {phase === "listening" ? <MicOff size={22} /> : <Mic size={22} />}
        </button>
        <button className="voice-btn end" onClick={onClose} aria-label={t("voice.end")}><X size={22} /></button>
      </div>
    </div>,
    document.body
  );
}
