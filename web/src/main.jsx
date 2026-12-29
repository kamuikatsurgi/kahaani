import { useEffect, useState } from "react";
import { Component } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/rozha-one/400.css";
import "@fontsource/mukta/400.css";
import "@fontsource/mukta/600.css";
import "./style.css";
import { api, ErrorNote, go, LANGS, langName, LangSelect, Link, Player, Postmark, setLangs, useAction, useLoad, useLocation, VoiceSelect } from "./lib.jsx";
import { Elder } from "./elder.jsx";
import { Family, Redirect } from "./family.jsx";
import seed from "../../seed/seed.json";
import hiAudio from "../../seed/s3-hi-IN.m4a";
import enAudio from "../../seed/s3-en-IN.m4a";
import taAudio from "../../seed/s3-ta-IN.m4a";

function App() {
  const loc = useLocation(), [path, query] = loc.split("?"), [root, a, ...rest] = path.split("/").slice(1), params = new URLSearchParams(query);
  const [config, setConfig] = useState(null), [me, setMe] = useState(null), [bad, setBad] = useState(null);
  const refresh = async () => { const m = await api("/me"); setMe(m); return m; };
  const load = () => { setBad(null); Promise.all([api("/config"), refresh()]).then(([c]) => { setLangs(c.languages); setConfig(c); }).catch((e) => setBad(e.message)); };
  useEffect(load, []);
  if (bad) return <main className="page"><h1>Kahaani didn't load</h1><p>{bad}</p><button className="btn main" onClick={load}>Try again</button></main>;
  if (!config) return null;
  const p = { config, me, refresh, params };
  if (root === "e" && a) return <Elder token={a} />;
  if (root === "listen" && a) return <Listen share={a} />;
  if (root === "f" && a) return <Family id={a} rest={rest} me={me} key={a} />;
  if (root === "signin") return <SignIn {...p} />;
  if (root === "start") return <Start {...p} />;
  if (root === "join" && a) return <Join token={a} {...p} />;
  if (root === "privacy") return <Privacy />;
  if (root === "") {
    // An elder who added the page to their home screen lands here.
    let elder; try { elder = localStorage.getItem("elder"); } catch { /* private mode */ }
    if (elder && !me.user && matchMedia("(display-mode: standalone)").matches) return <Redirect to={`/e/${elder}`} />;
    return <Landing {...p} />;
  }
  return <main className="page"><h1>There's nothing here</h1><Link className="btn" to="/">Go to the start</Link></main>;
}

function Landing({ config, me, refresh }) {
  const a = useAction(), real = me.user && !me.user.demo;
  const demo = () => a.run(async () => { const d = me.user?.demo && me.families[0] ? { family: me.families[0].id } : await api("/demo", { method: "POST" }); await refresh(); go(`/f/${d.family}`); });
  const s = seed.stories.find((x) => x.key === "s3"), en = s.renditions.find((r) => r.lang === "en-IN"), ta = s.renditions.find((r) => r.lang === "ta-IN");
  const versions = [{ lang: "hi-IN", label: "Nani tells it in Hindi", title: s.title, text: s.transcript, src: hiAudio }, { lang: "en-IN", label: "You hear it in English", ...en, src: enAudio }, { lang: "ta-IN", label: "Your cousin hears it in Tamil", ...ta, src: taAudio }];
  const [v, setV] = useState(0), cur = versions[v];
  return <main className="landing">
    <header className="top"><span className="brand">Kahaani</span><nav>{me.user ? me.families.map((f) => <Link key={f.id} to={`/f/${f.id}`}>{f.name}</Link>) : <Link to="/signin">Sign in</Link>}</nav></header>
    <section className="hero"><div><h1>Your grandmother's stories, in a language you understand</h1>
      <p className="lede">She presses one button and talks. You hear it in your language, and your reply reaches her in hers.</p>
      <div className="row"><Link className="btn main large" to={real ? "/start" : "/signin?new=1"}>Start your family</Link>{config.demo && <button className="btn large" disabled={a.busy} onClick={demo}>{a.busy ? "Opening…" : "Try a sample family"}</button>}</div><ErrorNote>{a.error}</ErrorNote></div>
      <figure className="inland"><Postmark name="Nani" date={Date.now() - s.daysAgo * 864e5} size={116} />
        <div className="switch" role="group" aria-label="Language">{versions.map((x, i) => <button key={x.lang} aria-pressed={v === i} onClick={() => setV(i)}>{langName(x.lang)}</button>)}</div>
        <figcaption>{cur.label}</figcaption><h2 lang={cur.lang}>{cur.title}</h2><Player key={cur.lang} src={cur.src} label={cur.title} /><p lang={cur.lang} className="story-text">{cur.text}</p><p className="meta">Sample story with a computer-generated voice</p></figure></section>
    <section className="how"><h2>Made for the person who won't install an app</h2><div className="cols">
      <div><h3>They get a link</h3><p>Send it on WhatsApp. It opens to one large button and a question read aloud in their language. There's no account or password.</p></div>
      <div><h3>Everyone hears their own version</h3><p>Each story is written down, translated and voiced for every language in the family. The original recording is always kept beside it.</p></div>
      <div><h3>The conversation goes both ways</h3><p>Reply by voice and they hear it in their language. The next question grows out of what they last told you.</p></div>
      <div><h3>The stories stay</h3><p>Search them, ask the archive a question, or print a book with codes that play the original voice.</p></div></div>
      <p className="langs">{LANGS.map((l) => <span key={l.code} lang={l.code}>{l.native}</span>)}</p></section>
    <section className="how voice"><h2>In their own voice, only if they agree</h2><p>An elder can choose to have translations read in a computer copy of their own voice. They read a consent sentence aloud first, every such recording is labelled, and they can switch it off and have the copy deleted at any time.</p></section>
    <footer><Link to="/privacy">How we handle your recordings</Link><span>Built with Sarvam AI</span></footer>
  </main>;
}

const safeNext = (n) => (n && /^\/(?![/\\])/.test(n) ? n : null);
function SignIn({ config, params, me, refresh }) {
  const [fresh, setFresh] = useState(params.has("new")), [f, setF] = useState({ name: "", email: "", password: "" }), a = useAction(), next = safeNext(params.get("next"));
  const done = async () => { const m = await refresh(); go(next ?? (m.families[0] ? `/f/${m.families[0].id}` : "/start"), true); };
  useEffect(() => { if (me.user && !me.user.demo) done(); }, []);
  useEffect(() => {
    if (!config.googleClientId) return;
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => { google.accounts.id.initialize({ client_id: config.googleClientId, callback: ({ credential }) => a.run(async () => { await api("/google", { method: "POST", body: { credential } }); await done(); }) }); google.accounts.id.renderButton(document.getElementById("google"), { theme: "outline", size: "large", width: 320 }); };
    document.head.append(s);
  }, []);
  const field = (k, label, type, extra) => <label className="field"><span>{label}</span><input type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} required {...extra} /></label>;
  return <main className="page narrow"><Link to="/" className="brand">Kahaani</Link><form className="card auth" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api(fresh ? "/signup" : "/login", { method: "POST", body: f }); await done(); }); }}>
    <h1>{fresh ? "Create your account" : "Sign in"}</h1><div id="google" />
    {fresh && field("name", "Your name", "text", { autoComplete: "name", maxLength: 60 })}{field("email", "Email", "email", { autoComplete: "email" })}{field("password", fresh ? "Password (at least 8 characters)" : "Password", "password", { autoComplete: fresh ? "new-password" : "current-password", minLength: fresh ? 8 : undefined })}
    <button className="btn main" disabled={a.busy}>{fresh ? "Create account" : "Sign in"}</button><ErrorNote>{a.error}</ErrorNote>
    <p>{fresh ? "Already have an account?" : "New here?"} <button type="button" className="textlink" onClick={() => { setFresh(!fresh); a.clear(); }}>{fresh ? "Sign in" : "Create an account"}</button></p></form></main>;
}

function Start({ me, refresh }) {
  const [name, setName] = useState(""), [mine, setMine] = useState(me.user?.name ?? ""), [lang, setLang] = useState("en-IN"), [gender, setGender] = useState("female"), a = useAction();
  if (!me.user || me.user.demo) return <Redirect to="/signin?new=1&next=/start" />;
  return <main className="page narrow"><Link to="/" className="brand">Kahaani</Link><form className="card auth" onSubmit={(e) => { e.preventDefault(); a.run(async () => { const { id } = await api("/families", { method: "POST", body: { name, myName: mine, lang, gender } }); await refresh(); go(`/f/${id}`); }); }}>
    <h1>Start your family</h1><label className="field"><span>Family name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength="60" placeholder="The Shahs" required /></label><label className="field"><span>What does your family call you?</span><input value={mine} onChange={(e) => setMine(e.target.value)} maxLength="60" required /></label>
    <LangSelect id="lang" label="Hear and read stories in" value={lang} onChange={setLang} /><VoiceSelect label="Read your translated replies in" value={gender} onChange={setGender} /><button className="btn main" disabled={a.busy}>Continue</button><ErrorNote>{a.error}</ErrorNote></form></main>;
}

function Join({ token, me, refresh }) {
  const { data, error } = useLoad(`/invites/${token}`), [name, setName] = useState(me.user?.name ?? ""), [lang, setLang] = useState("en-IN"), [gender, setGender] = useState("female"), a = useAction();
  if (error) return <main className="page narrow"><h1>This invite doesn't work</h1><p>{error.message}</p></main>;
  if (!data) return null;
  if (!me.user || me.user.demo) return <main className="page narrow"><h1>Join {data.family}</h1><p>Create an account so your family knows it's you.</p><div className="row"><Link className="btn main" to={`/signin?new=1&next=/join/${token}`}>Create an account</Link><Link className="btn" to={`/signin?next=/join/${token}`}>I have one</Link></div></main>;
  return <main className="page narrow"><form className="card auth" onSubmit={(e) => { e.preventDefault(); a.run(async () => { const { id } = await api(`/invites/${token}`, { method: "POST", body: { name, lang, gender } }); await refresh(); go(`/f/${id}`); }); }}><h1>Join {data.family}</h1>
    <label className="field"><span>What does your family call you?</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength="60" required /></label><LangSelect id="lang" label="Hear and read stories in" value={lang} onChange={setLang} /><VoiceSelect label="Read your translated replies in" value={gender} onChange={setGender} /><button className="btn main" disabled={a.busy}>Join</button><ErrorNote>{a.error}</ErrorNote></form></main>;
}

function Listen({ share }) {
  const { data, error } = useLoad(`/listen/${share}`), [lang, setLang] = useState(null);
  if (error) return <main className="page narrow"><h1>Nothing to play</h1><p>{error.message}</p></main>;
  if (!data) return null;
  const v = data.versions.find((x) => x.lang === lang) ?? data.versions[0];
  return <main className="page narrow listen"><p className="meta">A story from {data.teller}</p><h1 lang={v.lang}>{v.title}</h1>{data.photo && <img className="photo" src={data.photo} alt="" />}
    <div className="switch" role="group" aria-label="Language">{data.versions.map((x) => <button key={x.lang} aria-pressed={x === v} onClick={() => setLang(x.lang)}>{langName(x.lang)}</button>)}</div>
    <Player big key={v.lang} src={v.audio} label={v.title} /><p className="meta">{v.voice === "original" ? `${data.teller}'s own recording` : v.voice === "own" ? `Translated by AI, in an AI copy of ${data.teller}'s voice, used with consent` : "Translated by AI, read by a computer voice"}</p><div className="story-text" lang={v.lang}>{v.text}</div>
    <p><Link to="/">Keep your own family's stories with Kahaani</Link></p></main>;
}

function Privacy() {
  return <main className="page narrow prose"><Link to="/" className="brand">Kahaani</Link><h1>How we handle your recordings</h1>
    <h2>Who can hear them</h2><p>Only members of your family, and the storyteller through their private link. A story becomes public only if someone in the family creates a public link for it or adds listening codes to the family book. Public links can be turned off.</p>
    <h2>Private links</h2><p>Anyone who has a storyteller's private link can record as them and hear their stories, so share it only with them. The person who started the family can replace it at any time.</p>
    <h2>Where they go</h2><p>Recordings are stored on the Kahaani server. Audio and text are sent to Sarvam AI to be written down, translated and voiced.</p>
    <h2>Voice copies</h2><p>We copy a storyteller's voice only after they read a consent sentence aloud. We keep that recording as proof. That recording is sent to Sarvam each time a translation is spoken in their voice, and we don't save a voice copy there. Turning it off deletes the recording and every clip made with it.</p>
    <h2>Accuracy</h2><p>Transcripts, translations and answers are made by AI and can be wrong. The original recording is always kept beside them.</p>
    <h2>Leaving</h2><p>You can download everything from Settings. Deleting a story, a person or a family removes its recordings from our server straight away. Sample families are deleted after a day.</p></main>;
}

if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js").catch(() => {});
class Safety extends Component {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(e) { console.error(e); }
  render() { return this.state.broken ? <main className="page"><h1>This page stopped working</h1><p>Your stories are safe.</p><button className="btn main" onClick={() => location.reload()}>Reload</button></main> : this.props.children; }
}
createRoot(document.getElementById("root")).render(<Safety><App /></Safety>);
