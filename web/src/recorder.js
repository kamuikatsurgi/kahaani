import { useEffect, useRef, useState } from "react";

const MAX = 600; // seconds, matches the server

// Phones record in different formats, so everything becomes 16 kHz mono WAV here.
async function toWav(blob) {
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  const n = audio.length, chans = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const put = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  put(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); put(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    let x = 0;
    for (const c of chans) x += c[i];
    x = Math.max(-1, Math.min(1, x / chans.length));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  // Same test as the server: is any fifth of a second as loud as quiet speech?
  let silent = true;
  for (let s = 0; silent && s + 3200 <= n; s += 3200) {
    let sum = 0;
    for (let i = s; i < s + 3200; i++) sum += Math.abs(v.getInt16(44 + i * 2, true));
    if (sum / 3200 > 100) silent = false;
  }
  return silent ? null : new Blob([v], { type: "audio/wav" });
}

// ---------- unsent recordings survive a closed tab ----------
const store = (mode, fn) => new Promise((ok, no) => {
  const o = indexedDB.open("kahaani", 1);
  o.onupgradeneeded = () => o.result.createObjectStore("unsent");
  o.onerror = () => no(o.error);
  o.onsuccess = () => { const t = o.result.transaction("unsent", mode), r = fn(t.objectStore("unsent")); t.oncomplete = () => { ok(r.result); o.result.close(); }; t.onerror = () => { no(t.error); o.result.close(); }; };
});
export const keep = (key, value) => store("readwrite", (s) => s.put(value, key)).catch(() => {});
export const kept = (key) => store("readonly", (s) => s.get(key)).catch(() => null);
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
export const forget = (key) => store("readwrite", (s) => s.delete(key)).catch(() => {});

export function useRecorder() {
  const [state, setState] = useState("idle"); // idle, starting, recording, preparing, ready, silent, blocked, broken, unreadable, long
  const [seconds, setSeconds] = useState(0), [level, setLevel] = useState(0), [clip, setClip] = useState(null);
  const live = useRef(null), url = useRef(null);
  const release = () => {
    const l = live.current;
    live.current = null;
    if (!l) return;
    clearInterval(l.timer);
    l.stream.getTracks().forEach((t) => t.stop());
    l.ctx.close().catch(() => {});
    l.lock?.release().catch(() => {});
  };
  const setFile = (blob) => { if (url.current) URL.revokeObjectURL(url.current); url.current = blob ? URL.createObjectURL(blob) : null; setClip(blob ? { blob, url: url.current, key: newKey() } : null); };
  useEffect(() => () => { const r = live.current?.rec; if (r && r.state !== "inactive") { r.onstop = null; r.stop(); } release(); if (url.current) URL.revokeObjectURL(url.current); }, []);

  async function start() {
    if (live.current || state === "starting") return;
    document.querySelectorAll("audio").forEach((a) => a.pause()); // or the microphone hears it
    setFile(null); setSeconds(0); setState("starting");
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { return setState("blocked"); }
    try {
      const rec = new MediaRecorder(stream), chunks = [], ctx = new AudioContext(), meter = ctx.createAnalyser(), data = new Uint8Array(512), began = Date.now();
      meter.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(meter);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        release(); setState("preparing");
        try { const wav = await toWav(new Blob(chunks, { type: rec.mimeType })); setFile(wav); setState(wav ? "ready" : "silent"); } catch { setState("broken"); }
      };
      const timer = setInterval(() => {
        meter.getByteTimeDomainData(data);
        let m = 0; for (const x of data) m = Math.max(m, Math.abs(x - 128));
        setLevel(m / 128);
        const s = (Date.now() - began) / 1000;
        setSeconds(s);
        if (s >= MAX) stop();
      }, 100);
      // A phone call or an unplugged microphone ends the track: keep what was said so far.
      stream.getTracks().forEach((t) => { t.onended = stop; });
      live.current = { rec, stream, ctx, timer };
      rec.start(1000);
      setState("recording");
      navigator.wakeLock?.request("screen").then((lock) => { if (live.current) live.current.lock = lock; else lock.release(); }).catch(() => {});
    } catch { stream.getTracks().forEach((t) => t.stop()); live.current = null; setState("broken"); }
  }
  function stop() { const r = live.current?.rec; if (r && r.state !== "inactive") r.stop(); }
  // An existing recording, such as a voice message, goes through the same checks.
  async function load(file) {
    if (!file || live.current) return;
    document.querySelectorAll("audio").forEach((a) => a.pause());
    setFile(null); setState("preparing");
    try {
      const wav = await toWav(file), length = wav ? (wav.size - 44) / 32000 : 0;
      if (length > MAX) return setState("long");
      setSeconds(length); setFile(wav); setState(wav ? "ready" : "silent");
    } catch { setState("unreadable"); }
  }
  function reset() { setFile(null); setSeconds(0); setState("idle"); }
  return { state, seconds, level, clip, start, stop, load, reset };
}
