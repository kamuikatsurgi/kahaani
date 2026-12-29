import { useCallback, useEffect, useRef, useState } from "react";

// ---------- API ----------
export async function api(path, { method = "GET", body, raw } = {}) {
  let r;
  try {
    r = await fetch(`/api${path}`, { method, headers: raw ? { "Content-Type": raw.type } : body ? { "Content-Type": "application/json" } : {}, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  } catch { throw new Error("You seem to be offline. Check your connection and try again."); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error ?? "Something went wrong. Try again."), { status: r.status });
  return data;
}

export function useLoad(path, deps = []) {
  const [state, set] = useState({ loading: true });
  const latest = useRef(0);
  const load = useCallback(async () => {
    const n = ++latest.current;
    try { const data = await api(path); if (n === latest.current) set({ data }); }
    catch (error) { if (n === latest.current) set((s) => (s.data && (!error.status || error.status >= 500 || error.status === 429) ? s : { error })); }
  }, [path, ...deps]);
  useEffect(() => { set({ loading: true }); load(); return () => { latest.current++; }; }, [load]);
  return { ...state, reload: load };
}

export function usePoll(active, fn, ms = 3000) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => { if (!active) return; const t = setInterval(() => document.hidden || f.current(), ms); return () => clearInterval(t); }, [active, ms]);
}

// Runs an action, tracking whether it is busy and what went wrong.
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const run = async (fn) => { setBusy(true); setError(null); try { return await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  return { busy, error, run, clear: () => setError(null) };
}

// ---------- routing ----------
export function go(to, replace) { history[replace ? "replaceState" : "pushState"](null, "", to); dispatchEvent(new PopStateEvent("popstate")); scrollTo(0, 0); }
export function useLocation() {
  const [l, set] = useState(location.pathname + location.search);
  useEffect(() => { const f = () => set(location.pathname + location.search); addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);
  return l;
}
export function Link({ to, children, ...p }) {
  return <a href={to} {...p} onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); go(to); } }}>{children}</a>;
}

// ---------- languages ----------
export let LANGS = [];
export const setLangs = (l) => { LANGS = l; };
export const langName = (c) => LANGS.find((l) => l.code === c)?.name ?? c;
export function LangSelect({ value, onChange, id, label }) {
  return <label className="field" htmlFor={id}><span>{label}</span>
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} required>
      <option value="" disabled>Choose a language</option>
      {LANGS.map((l) => <option key={l.code} value={l.code}>{l.native === l.name ? l.name : `${l.native} (${l.name})`}</option>)}
    </select></label>;
}
export function VoiceSelect({ value, onChange, label }) {
  return <fieldset className="field choice"><legend>{label}</legend>
    {[["female", "A woman's voice"], ["male", "A man's voice"]].map(([v, t]) => <label key={v}><input type="radio" name="voice" checked={value === v} onChange={() => onChange(v)} />{t}</label>)}
  </fieldset>;
}

// ---------- small pieces ----------
export const day = (t) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const ErrorNote = ({ children }) => (children ? <p className="error" role="alert">{children}</p> : null);

const PATHS = {
  play: <path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none" />, pause: <path d="M8 5v14M16 5v14" strokeWidth="4" />, stop: <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" />,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
  send: <path d="M4 12h15M13 6l6 6-6 6" />, back: <path d="M20 12H5M11 6l-6 6 6 6" />, check: <path d="M5 13l4.5 4.5L19 7" />,
};
export const Icon = ({ name, size = 24 }) => <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>;

// The postmark carries who told the story and when.
export function Postmark({ name, date, size = 92 }) {
  const id = `pm-${name}-${date}`.replace(/\W/g, "");
  const d = new Date(date);
  return <svg className="postmark" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`${name}, ${day(date)}`}>
    <defs><path id={id} d="M50 50m-35 0a35 35 0 1 1 70 0" /></defs>
    <circle cx="50" cy="50" r="46" /><circle cx="50" cy="50" r="28" />
    <text className="pm-name"><textPath href={`#${id}`} startOffset="50%" textAnchor="middle">{name.slice(0, 14)}</textPath></text>
    <text x="50" y="50" textAnchor="middle" className="pm-day">{d.getDate()}</text>
    <text x="50" y="64" textAnchor="middle" className="pm-month">{d.toLocaleDateString("en", { month: "short" })} {String(d.getFullYear()).slice(2)}</text>
    <path d="M22 84 Q36 90 50 84 T78 84" />
  </svg>;
}

let playing = null;
export function Player({ src, seconds, label, onHeard, big, autoPlay }) {
  const ref = useRef(null), sent = useRef(false);
  const [on, setOn] = useState(false), [at, setAt] = useState(0), [len, setLen] = useState(seconds || 0), [bad, setBad] = useState(false);
  useEffect(() => { setOn(false); setAt(0); setBad(false); if (seconds) setLen(seconds); }, [src]);
  const heard = () => { if (!sent.current) { sent.current = true; onHeard?.(); } };
  const toggle = () => {
    const a = ref.current;
    if (!a.paused) return a.pause();
    if (playing && playing !== a) playing.pause();
    playing = a;
    setBad(false);
    a.play().catch(() => setBad(true));
  };
  return <div className={`player ${big ? "big" : ""}`}>
    <audio ref={ref} src={src} preload="metadata" autoPlay={autoPlay} onPlay={() => setOn(true)} onPause={() => setOn(false)}
      onLoadedMetadata={(e) => Number.isFinite(e.target.duration) && setLen(e.target.duration)}
      onTimeUpdate={(e) => { setAt(e.target.currentTime); if (len && e.target.currentTime > len * 0.6) heard(); }}
      onEnded={() => { setOn(false); setAt(0); heard(); }} />
    <button type="button" className="play" onClick={toggle} aria-label={`${on ? "Pause" : "Play"}: ${label}`}><Icon name={on ? "pause" : "play"} size={big ? 36 : 22} /></button>
    <input type="range" min="0" max={len || 1} step="0.1" value={at} aria-label={`Position in ${label}`} style={{ "--p": `${(at / (len || 1)) * 100}%` }}
      onChange={(e) => { ref.current.currentTime = +e.target.value; setAt(+e.target.value); }} />
    <span className="time">{clock(on || at ? at : len)}</span>
    {bad && <ErrorNote>This recording didn't load. Check your connection and press play again.</ErrorNote>}
  </div>;
}

// A file picker that looks like a link and works from the keyboard.
export const FilePick = ({ onFile, children, className = "textlink" }) => <label className={`filepick ${className}`}>{children}<input type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.opus,.aac" onChange={(e) => { onFile(e.target.files[0]); e.target.value = ""; }} /></label>;

export async function copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }
export const whatsapp = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
export function CopyButton({ text, children = "Copy link" }) {
  const [s, set] = useState(null);
  return <button type="button" className="btn quiet" onClick={async () => { set((await copy(text)) ? "Copied" : "Copy failed"); setTimeout(() => set(null), 2000); }}>{s ?? children}</button>;
}
// Two presses for anything that can't be undone.
export function Confirm({ children, question, yes, no = "Keep", onYes, busy, className = "btn quiet" }) {
  const [open, set] = useState(false);
  if (!open) return <button type="button" className={className} onClick={() => set(true)}>{children}</button>;
  return <span className="confirm" role="group" aria-label={question}><span>{question}</span>
    <button type="button" className="btn danger" disabled={busy} onClick={async () => { await onYes(); set(false); }}>{yes}</button>
    <button type="button" className="btn quiet" onClick={() => set(false)} autoFocus>{no}</button></span>;
}
