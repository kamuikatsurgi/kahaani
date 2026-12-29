import { useEffect, useState } from "react";
import strings from "./elder-strings.json";
import { api, clock, FilePick, Icon, LANGS, Player, Postmark, useLoad, usePoll } from "./lib.jsx";
import { useRecorder, keep, kept, forget } from "./recorder.js";

const words = (lang) => { const s = strings[lang] ?? strings["en-IN"]; return (k, v = {}) => s[k].replace(/\{(\w+)\}/g, (_, x) => v[x] ?? ""); };

export function Elder({ token }) {
  const { data, error, reload } = useLoad(`/elder/${token}`);
  const [view, setView] = useState("home"); // home, stories, voice
  usePoll(view !== "voice" && !!data, reload, 15000);
  useEffect(() => { if (data) { document.documentElement.lang = data.lang.slice(0, 2); try { localStorage.setItem("elder", token); } catch { /* private mode */ } } }, [data?.lang]);
  if (error) return <main className="elder"><p className="elder-say">{error.message}</p><button className="elder-btn" onClick={reload}>↻</button></main>;
  if (!data) return <main className="elder" aria-busy="true" />;
  const t = words(data.lang);
  if (view === "stories") return <Stories {...{ data, t, token, reload }} back={() => setView("home")} />;
  if (view === "voice") return <Voice {...{ data, t, token, reload }} back={() => { reload(); setView("home"); }} />;
  return <Home {...{ data, t, token, reload, setView }} />;
}

// The big button and everything around one recording.
function Record({ t, target, onSent, children, startLabel }) {
  const r = useRecorder(), key = `${target.token}`;
  const [phase, setPhase] = useState("idle"), [unsent, setUnsent] = useState(null), [why, setWhy] = useState(null);
  useEffect(() => { kept(key).then((k) => k && setUnsent(k)); }, [key]);
  // Saved the moment they stop speaking, in case the page closes before they press send.
  useEffect(() => { if (r.state === "ready" && r.clip) keep(key, { path: target.path, blob: r.clip.blob, key: r.clip.key }); }, [r.state, r.clip]);
  // Back online: send it without asking them to do anything.
  useEffect(() => { if (phase !== "failed" || !unsent) return; const f = () => send(unsent); addEventListener("online", f); return () => removeEventListener("online", f); }, [phase, unsent]);
  async function send(item) {
    setPhase("sending"); setWhy(null);
    await keep(key, item);
    try { await api(`${item.path}${item.path.includes("?") ? "&" : "?"}key=${item.key}`, { method: "POST", raw: item.blob }); await forget(key); setUnsent(null); r.reset(); setPhase("sent"); }
    catch (e) {
      // A recording the server can never accept shouldn't be offered again.
      if (e.status === 400 || e.status === 404) { await forget(key); setUnsent(null); r.reset(); setPhase("idle"); } else { setUnsent(item); setPhase("failed"); }
      if (e.status) setWhy(e.message);
    }
  }
  if (phase === "sending") return <p className="elder-say" role="status">{t("sending")}</p>;
  if (phase === "sent") return <div className="elder-done" role="status"><span className="tick"><Icon name="check" size={56} /></span><p className="elder-say">{t("sent")}</p><button className="elder-btn main" onClick={() => { setPhase("idle"); onSent(); }}>{t("next")}</button></div>;
  if (unsent && r.state === "idle") return <div className="elder-done" role="alert"><p className="elder-say">{t("failedSend")}</p>{why && <p className="elder-why" lang="en">{why}</p>}<button className="elder-btn main" onClick={() => send(unsent)}>{t("tryAgain")}</button></div>;
  if (r.state === "ready") return <div className="elder-review">
    <p className="elder-label">{t("check")}</p><Player big src={r.clip.url} seconds={r.seconds} label={t("check")} />
    <button className="elder-btn main" onClick={() => send({ path: target.path, blob: r.clip.blob, key: r.clip.key })}><Icon name="send" size={32} />{t("send")}</button>
    <button className="elder-btn" onClick={r.start}>{t("again")}</button>
  </div>;
  const on = r.state === "recording";
  return <>
    {!on && children}
    <div className="record-area">
      <button className={`record ${on ? "on" : ""}`} style={{ "--level": r.level }} disabled={r.state === "starting" || r.state === "preparing"} onClick={on ? r.stop : r.start} aria-label={on ? t("stop") : startLabel ?? t("record")}><Icon name={on ? "stop" : "mic"} size={84} /></button>
      {on && <p className="rec-time" role="timer">{clock(r.seconds)}</p>}
      <p className="elder-label" role="status">{on ? `${t("recording")}. ${t("stop")}.` : r.state === "preparing" ? t("working") : startLabel ?? t("record")}</p>
      {["blocked", "broken", "silent", "unreadable", "long"].includes(r.state) && <p className="elder-why" role="alert">{t({ blocked: "micBlocked", silent: "silent" }[r.state] ?? "tryAgain")}</p>}
      {!on && r.state !== "starting" && r.state !== "preparing" && <FilePick className="elder-link" onFile={r.load}>{t("uploadFile")}</FilePick>}
      {why && r.state === "idle" && <p className="elder-why" role="alert" lang="en">{why}</p>}
    </div>
  </>;
}

function Home({ data, t, token, reload, setView }) {
  const reply = data.replies[0], q = data.question;
  const [held, setHeld] = useState(null); // keeps a reply on screen after it is marked heard
  const showing = held ?? reply;
  const done = () => { setHeld(null); reload(); };
  return <main className="elder">
    <header className="elder-top"><p>{t("hello", { name: data.name })}</p></header>
    {showing ? <section className="elder-card" key={showing.id}>
      <Record t={t} target={{ token, path: `/elder/${token}/stories?reply=${showing.id}` }} onSent={done} startLabel={t("replyBack")}>
        <Postmark name={showing.teller.name} date={showing.created} size={110} />
        <h1>{t("repliedTo", { name: showing.teller.name })}</h1>
        <Player big src={showing.audio} seconds={showing.seconds} label={showing.title} onHeard={() => { setHeld(showing); api(`/elder/${token}/heard/${showing.id}`, { method: "POST" }).catch(() => {}); }} />
        <p className="elder-text">{showing.text}</p>
      </Record>
      <button className="elder-link" onClick={async () => { await api(`/elder/${token}/heard/${showing.id}`, { method: "POST" }).catch(() => {}); done(); }}>{t("next")}</button>
    </section> : <section className="elder-card" key={q?.id ?? "free"}>
      <Record t={t} target={{ token, path: `/elder/${token}/stories${q ? `?question=${q.id}` : ""}` }} onSent={reload}>
        {q?.askedBy && <p className="elder-label">{t("askedBy", { name: q.askedBy })}</p>}
        <h1>{q?.text ?? t("noQuestion")}</h1>
        {q?.audio && <div className="elder-listen"><Player big src={q.audio} label={t("listen")} /><span>{t("listen")}</span></div>}
      </Record>
    </section>}
    <nav className="elder-nav">
      {data.stories.length > 0 && <button className="elder-link" onClick={() => setView("stories")}>{t("myStories")}</button>}
      <button className="elder-link" onClick={() => setView("voice")}>{data.ownVoice ? t("voiceOn") : t("voiceTitle")}</button>
    </nav>
  </main>;
}

function Stories({ data, t, token, reload, back }) {
  const [ask, setAsk] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  return <main className="elder"><button className="elder-link" onClick={back}><Icon name="back" />{t("back")}</button><h1>{t("myStories")}</h1>
    <ul className="elder-stories">{data.stories.map((s) => <li key={s.id}>
      <h2>{s.title ?? (s.status === "failed" ? t(s.error === "no_speech" ? "silent" : "sent") : t("working"))}</h2><Player src={s.original} seconds={s.seconds} label={s.title ?? t("working")} />
      {ask === s.id ? <div className="elder-review"><p>{t("deleteSure")}</p>{error && <p className="elder-why" role="alert" lang="en">{error}</p>}
        <button className="elder-btn danger" disabled={busy} onClick={async () => { setBusy(true); setError(null); try { await api(`/elder/${token}/stories/${s.id}`, { method: "DELETE" }); setAsk(null); reload(); } catch (e) { setError(e.message); } setBusy(false); }}>{t("delete")}</button>
        <button className="elder-btn" onClick={() => setAsk(null)}>{t("cancel")}</button></div>
        : <button className="elder-link" onClick={() => { setError(null); setAsk(s.id); }}>{t("delete")}</button>}
    </li>)}</ul></main>;
}

function Voice({ data, t, token, reload, back }) {
  const r = useRecorder();
  const [phase, setPhase] = useState("idle"), [error, setError] = useState(null);
  const call = async (method, raw, then) => { setPhase("busy"); setError(null); try { await api(`/elder/${token}/voice`, { method, raw }); setPhase(then); reload(); } catch (e) { setError(e.message); r.reset(); setPhase("idle"); } };
  const on = r.state === "recording";
  return <main className="elder"><button className="elder-link" onClick={back}><Icon name="back" />{t("back")}</button>
    <section className="elder-card">
      {phase === "busy" ? <p className="elder-say" role="status">{t("working")}</p>
        : phase === "done" ? <div className="elder-done"><span className="tick"><Icon name="check" size={56} /></span><p className="elder-say">{t("voiceDone")}</p><button className="elder-btn main" onClick={back}>{t("next")}</button></div>
          : data.ownVoice ? <><h1>{t("voiceOn")}</h1>{error && <p className="elder-why" role="alert" lang="en">{error}</p>}<button className="elder-btn" onClick={() => call("DELETE", undefined, "idle")}>{t("voiceOff")}</button></>
            : r.state === "ready" ? <div className="elder-review"><p className="elder-label">{t("check")}</p><Player big src={r.clip.url} seconds={r.seconds} label={t("check")} />
              <button className="elder-btn main" onClick={() => call("POST", r.clip.blob, "done")}><Icon name="check" size={32} />{t("next")}</button><button className="elder-btn" onClick={r.start}>{t("again")}</button></div>
              : <>{!on && <><h1>{t("voiceTitle")}</h1><p className="elder-text">{t("voiceWhy")}</p></>}<p className="elder-label">{t("voiceRead")}</p><blockquote>{t("consentSentence")}</blockquote>
                {error && <p className="elder-why" role="alert" lang="en">{error}</p>}
                <div className="record-area"><button className={`record small ${on ? "on" : ""}`} style={{ "--level": r.level }} disabled={r.state === "starting" || r.state === "preparing"} onClick={on ? r.stop : r.start} aria-label={on ? t("stop") : t("voiceRead")}><Icon name={on ? "stop" : "mic"} size={56} /></button>
                  {on && <p className="elder-label">{t("stop")}</p>}{["blocked", "silent"].includes(r.state) && <p className="elder-why" role="alert">{t(r.state === "blocked" ? "micBlocked" : "silent")}</p>}</div></>}
    </section></main>;
}
export const inviteMessage = (m) => words(m.lang)("inviteMessage", { name: m.name });
