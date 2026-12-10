type Rec = any;

export function speechRecognitionSupported() {
  return typeof window !== "undefined" && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export function speechSynthesisSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function speechLang(locale: string, pref?: string) {
  const l = pref && pref !== "auto" ? pref : locale;
  return l === "fr" ? "fr-FR" : "en-US";
}

export interface Dictation {
  promise: Promise<string>;
  stop: () => void;
  abort: () => void;
}

export function dictate(lang: string, onInterim?: (text: string) => void, opts: { continuous?: boolean } = {}): Dictation {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const rec: Rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = Boolean(opts.continuous);
  rec.maxAlternatives = 1;
  let finalText = "";
  let aborted = false;
  const promise = new Promise<string>((resolve, reject) => {
    rec.onresult = (e: any) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      onInterim?.((finalText + interim).trim());
    };
    rec.onerror = (e: any) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      reject(Object.assign(new Error(e.error || "speech_error"), { code: e.error }));
    };
    rec.onend = () => resolve(aborted ? "" : finalText.trim());
  });
  try {
    rec.start();
  } catch (err) {
    return { promise: Promise.reject(err), stop: () => undefined, abort: () => undefined };
  }
  return {
    promise,
    stop: () => {
      try {
        rec.stop();
      } catch {}
    },
    abort: () => {
      aborted = true;
      try {
        rec.abort();
      } catch {}
    }
  };
}

export function cleanForSpeech(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[\d+\]/g, "")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/[#*_>|~]/g, " ")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function pickVoice(lang: string) {
  const voices = speechSynthesis.getVoices();
  const base = lang.slice(0, 2);
  return (
    voices.find((v) => v.lang === lang && /natural|neural|premium|enhanced|google/i.test(v.name)) ||
    voices.find((v) => v.lang === lang) ||
    voices.find((v) => v.lang.startsWith(base)) ||
    null
  );
}

export function speakText(text: string, lang: string, onEnd: () => void) {
  const clean = cleanForSpeech(text).slice(0, 8000);
  speechSynthesis.cancel();
  if (!clean) {
    onEnd();
    return;
  }
  const chunks = clean.match(/[^.!?…]+[.!?…]*\s*/g)?.reduce<string[]>((acc, s) => {
    const last = acc[acc.length - 1];
    if (last && last.length + s.length < 220) acc[acc.length - 1] = last + s;
    else acc.push(s);
    return acc;
  }, []) || [clean];
  const voice = pickVoice(lang);
  let i = 0;
  const next = () => {
    if (i >= chunks.length) return onEnd();
    const u = new SpeechSynthesisUtterance(chunks[i++]!);
    u.lang = lang;
    if (voice) u.voice = voice;
    u.rate = 1.03;
    u.onend = next;
    u.onerror = () => onEnd();
    speechSynthesis.speak(u);
  };
  next();
}

export function unlockSpeech() {
  if (!speechSynthesisSupported()) return;
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  speechSynthesis.speak(u);
}
