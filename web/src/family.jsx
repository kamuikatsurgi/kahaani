import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { FilePick, api, clock, Confirm, CopyButton, day, ErrorNote, go, Icon, langName, LangSelect, Link, Player, Postmark, useAction, useLoad, usePoll, VoiceSelect, whatsapp } from "./lib.jsx";
import { useRecorder } from "./recorder.js";
import { inviteMessage } from "./elder.jsx";

const STEPS = { listening: "Writing down the words", translating: "Translating and voicing", asking: "Preparing the next question" };
const WHY = { credits: "Kahaani has run out of Sarvam credits. The recording is safe, and you can retry once credits are added.", busy: "The language service is busy. The recording is safe.", no_speech: "We couldn't hear any words in this recording.", failed: "Something went wrong while preparing this story. The recording is safe." };
const voiceNote = (s) => (s.voice === "own" ? `In ${s.teller.name}'s own voice, copied by AI and translated from ${langName(s.lang)}` : s.voice === "standard" ? `Translated from ${langName(s.lang)} by AI, read by a computer voice` : `${s.teller.name}'s own recording in ${langName(s.lang)}`);

export function Family({ id, rest, me }) {
  const { data: fam, error, reload } = useLoad(`/families/${id}`);
  if (error) return error.status === 401 ? <Redirect to={`/signin?next=${encodeURIComponent(location.pathname)}`} /> : <main className="page"><h1>We couldn't open this family</h1><p>{error.message}</p><Link to="/" className="btn">Go home</Link></main>;
  if (!fam) return <main className="page" aria-busy="true" />;
  const [tab, sub] = rest;
  const p = { fam, reload, base: `/families/${id}` };
  const tabs = [["", "Stories"], ["ask", "Ask the archive"], ["book", "Family book"], ["people", "People"], ["settings", "Settings"]];
  return <>
    <header className="top no-print"><Link to="/" className="brand">Kahaani</Link><span className="fam-name">{fam.name}</span>
      <nav aria-label="Family">{tabs.map(([k, t]) => <Link key={k} to={`/f/${id}${k && `/${k}`}`} aria-current={(tab ?? "") === k || (k === "" && tab === "s") ? "page" : undefined}>{t}</Link>)}</nav></header>
    {fam.demo && <p className="demo-bar no-print">This is a sample family with computer-generated voices. The copy is yours for a day, so try anything. <Link to="/signin?new=1">Start your own family</Link></p>}
    {tab === "s" ? <Story {...p} sid={sub} key={sub} /> : tab === "ask" ? <Ask {...p} /> : tab === "book" ? <Book {...p} /> : tab === "people" ? <People {...p} /> : tab === "settings" ? <Settings {...p} me={me} /> : <Stories {...p} />}
  </>;
}
export function Redirect({ to }) { useEffect(() => go(to, true), []); return null; }

// ---------- timeline ----------
function Stories({ fam, base, reload }) {
  const [q, setQ] = useState(""), [term, setTerm] = useState("");
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const { data, error, reload: again } = useLoad(`${base}/stories${term ? `?q=${encodeURIComponent(term)}` : ""}`);
  const [all, setAll] = useState([]);
  useEffect(() => { if (data && !term) setAll(data.stories); }, [data]);
  const working = data?.stories.some((s) => s.status === "processing" || s.translating);
  usePoll(!!data, () => { again(); reload(); }, working ? 3000 : 20000);
  const tags = useMemo(() => { const c = {}; for (const s of all) for (const x of [...s.people, ...s.places]) c[x] = (c[x] ?? 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 14).map((x) => x[0]); }, [all]);
  const elders = fam.members.filter((m) => m.role === "elder");
  return <main className="page two">
    <section aria-label="Stories">
      <div className="search"><label className="sr" htmlFor="q">Search stories</label><input id="q" type="search" placeholder="Search in any language" value={q} onChange={(e) => setQ(e.target.value)} />
        {tags.length > 0 && <div className="tags" aria-label="People and places">{tags.map((x) => <button key={x} type="button" aria-pressed={q === x} onClick={() => setQ(q === x ? "" : x)}>{x}</button>)}</div>}</div>
      {error && <ErrorNote>{error.message}</ErrorNote>}
      {data?.stories.length === 0 && (term ? <p className="empty">No story mentions "{term}". Try another word, or <Link to={`/f/${fam.id}/ask`}>ask the archive</Link>.</p>
        : <div className="empty"><h1>No stories yet</h1><p>{elders.length ? `Send ${elders[0].name} their private link. Their first story will appear here.` : "Start by adding the person whose stories you want to hear."}</p></div>)}
      <ol className="stories">{data?.stories.map((s) => <li key={s.id}><StoryCard s={s} fam={fam} base={base} again={again} /></li>)}</ol>
    </section>
    <aside>
      {elders.map((e) => <ElderCard key={e.id} e={e} fam={fam} base={base} reload={reload} />)}
      <AddElder fam={fam} base={base} reload={reload} open={!elders.length} />
      <OwnStory base={base} again={again} />
    </aside>
  </main>;
}

function StoryCard({ s, fam, base, again }) {
  const to = `/f/${fam.id}/s/${s.id}`;
  return <article className={`letter ${s.heard || s.teller.id === fam.me.id ? "" : "unheard"}`}>
    <Postmark name={s.teller.name} date={s.created} />
    <div className="letter-body">
      {s.status === "ready" ? <>
        <h2><Link to={to}>{s.title}</Link></h2>
        {s.translating ? <p className="working" role="status">Translating this into {langName(fam.me.lang)}…</p> : <p className="excerpt">{s.text}</p>}
        {s.translating ? <Player src={s.original} seconds={s.seconds} label={`${s.title}, original`} /> : <Player src={s.audio} seconds={s.voice === "original" ? s.seconds : 0} label={s.title} onHeard={() => api(`${base}/stories/${s.id}/heard`, { method: "POST" }).catch(() => {})} />}
        <p className="meta">{voiceNote(s)}{s.replies > 0 && ` · ${s.replies} ${s.replies === 1 ? "reply" : "replies"}`}</p>
      </> : <Pending s={s} base={base} again={again} />}
    </div>
    {s.photo && <Link to={to} className="thumb" aria-label={`Photo for ${s.title}`}><img src={s.photo} alt="" loading="lazy" /></Link>}
  </article>;
}

function Pending({ s, base, again }) {
  const a = useAction();
  return s.status === "failed" ? <><h2>{s.title ?? `${s.teller.name}'s recording`}</h2><ErrorNote>{WHY[s.error] ?? WHY.failed}</ErrorNote><Player src={s.original} seconds={s.seconds} label="original recording" />
    <div className="row"><button className="btn" disabled={a.busy} onClick={() => a.run(async () => { await api(`${base}/stories/${s.id}/retry`, { method: "POST" }); again(); })}>Try again</button>
      <Confirm question="Delete this recording?" yes="Delete" onYes={() => a.run(async () => { await api(`${base}/stories/${s.id}`, { method: "DELETE" }); again(); })}>Delete</Confirm></div><ErrorNote>{a.error}</ErrorNote></>
    : <><h2>{s.title ?? `${s.teller.name} is telling you something`}</h2><p className="working" role="status">{STEPS[s.step] ?? "Waiting its turn"}…</p><Player src={s.original} seconds={s.seconds} label="original recording" /></>;
}

function ElderCard({ e, fam, base, reload }) {
  const [text, setText] = useState(""), a = useAction();
  const link = location.origin + e.link, waiting = fam.questions.filter((q) => q.elderId === e.id);
  return <section className="card"><h2>{e.name}</h2><p className="meta">Speaks {langName(e.lang)}{e.ownVoice && ". Agreed to share their voice"}</p>
    <div className="row"><a className="btn main" href={whatsapp(`${inviteMessage(e)}\n${link}`)} target="_blank" rel="noreferrer">Send link on WhatsApp</a><CopyButton text={link} /><a className="btn quiet" href={e.link} target="_blank" rel="noreferrer">See their page</a></div>
    {waiting.length > 0 && <><h3>Waiting for an answer</h3><ul className="waiting">{waiting.map((q) => <li key={q.id}><span>{q.original ?? q.text}</span>
      <button className="x" aria-label={`Remove question: ${q.original ?? q.text}`} onClick={() => a.run(async () => { await api(`${base}/questions/${q.id}`, { method: "DELETE" }); reload(); })}>×</button></li>)}</ul></>}
    <form onSubmit={(ev) => { ev.preventDefault(); a.run(async () => { await api(`${base}/questions`, { method: "POST", body: { elderId: e.id, text } }); setText(""); reload(); }); }}>
      <label className="field"><span>Ask {e.name} something</span><textarea rows="2" maxLength="300" value={text} onChange={(ev) => setText(ev.target.value)} placeholder="How did you and Nana meet?" required /></label>
      <button className="btn" disabled={a.busy}>{a.busy ? "Translating…" : `Ask in ${langName(e.lang)}`}</button><ErrorNote>{a.error}</ErrorNote></form>
  </section>;
}

function AddElder({ fam, base, reload, open: start }) {
  const [open, setOpen] = useState(start), [name, setName] = useState(""), [lang, setLang] = useState(""), [gender, setGender] = useState("female"), a = useAction();
  if (!open) return <button className="btn" onClick={() => setOpen(true)}>Add a storyteller</button>;
  return <form className="card" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api(`${base}/elders`, { method: "POST", body: { name, lang, gender } }); setName(""); setLang(""); setOpen(false); reload(); }); }}>
    <h2>Add a storyteller</h2><p className="meta">They get a private link. No app, account or password.</p>
    <label className="field"><span>What do you call them?</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength="60" placeholder="Nani" required /></label>
    <LangSelect id="elder-lang" label="Language they speak" value={lang} onChange={setLang} /><VoiceSelect label="Read their translations in" value={gender} onChange={setGender} />
    <div className="row"><button className="btn main" disabled={a.busy}>{a.busy ? "Preparing their first question…" : "Create their link"}</button>{!start && <button type="button" className="btn quiet" onClick={() => setOpen(false)}>Cancel</button>}</div><ErrorNote>{a.error}</ErrorNote>
  </form>;
}

function OwnStory({ base, again }) {
  const [open, setOpen] = useState(false);
  return open ? <section className="card"><h2>Your story</h2><VoiceNote path={`${base}/stories`} label="Record your story" onSent={() => { setOpen(false); again(); }} /></section> : <button className="btn quiet" onClick={() => setOpen(true)}>Tell a story yourself</button>;
}

export function VoiceNote({ path, label, onSent }) {
  const r = useRecorder(), a = useAction();
  if (r.state === "ready") return <div className="voicenote"><Player src={r.clip.url} seconds={r.seconds} label="your recording" /><div className="row">
    <button className="btn main" disabled={a.busy} onClick={() => a.run(async () => { await api(`${path}${path.includes("?") ? "&" : "?"}key=${r.clip.key}`, { method: "POST", raw: r.clip.blob }); r.reset(); onSent(); })}>{a.busy ? "Sending…" : "Send"}</button><button className="btn quiet" disabled={a.busy} onClick={r.start}>Record again</button></div><ErrorNote>{a.error}</ErrorNote></div>;
  const on = r.state === "recording";
  return <div className="voicenote"><button className={`btn rec ${on ? "on" : ""}`} disabled={r.state === "starting" || r.state === "preparing"} onClick={on ? r.stop : r.start}><Icon name={on ? "stop" : "mic"} size={20} />{on ? `Stop (${clock(r.seconds)})` : r.state === "preparing" ? "Preparing…" : label}</button>
    {r.state === "blocked" && <ErrorNote>The microphone is off for this site. Allow it in your browser's settings, then try again.</ErrorNote>}{r.state === "silent" && <ErrorNote>We couldn't hear anything. Check the microphone and try again.</ErrorNote>}{r.state === "broken" && <ErrorNote>That recording didn't work. Try again.</ErrorNote>}{r.state === "unreadable" && <ErrorNote>We couldn't read that file. Try an MP3, M4A or WAV file.</ErrorNote>}{r.state === "long" && <ErrorNote>Recordings can be up to 10 minutes long.</ErrorNote>}
    {!on && r.state !== "starting" && r.state !== "preparing" && <FilePick onFile={r.load}>Upload an audio file</FilePick>}</div>;
}

// ---------- one story ----------
async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
}

function Versions({ s, onHeard, path, reload }) {
  const translated = s.voice !== "original" && s.audio, [orig, setOrig] = useState(false), own = orig || !translated;
  const [edit, setEdit] = useState(null), a = useAction();
  const parts = useMemo(() => {
    if (own || !s.notes.length) return [s.text ?? s.transcript ?? ""].map((t) => [t]);
    const esc = s.notes.map((n) => n.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return s.text.split(new RegExp(`(${esc.join("|")})`, "gi")).map((t) => [t, s.notes.find((n) => n.word.toLowerCase() === t.toLowerCase())]);
  }, [s, own]);
  if (edit) return <form className="edit" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api(path, { method: "PATCH", body: { ...edit, original: own } }); setEdit(null); reload(); }); }}>
    <p>{own ? "Correct what was misheard. Translations will be made again from your version." : "Correct this translation. It will be read aloud again from your version."}</p>
    <label className="field"><span>Title</span><input value={edit.title} maxLength="120" onChange={(e) => setEdit({ ...edit, title: e.target.value })} required /></label>
    <label className="field"><span>Story</span><textarea rows="10" maxLength="20000" value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} required /></label>
    <div className="row"><button className="btn main" disabled={a.busy}>Save correction</button><button type="button" className="btn quiet" onClick={() => setEdit(null)}>Cancel</button></div><ErrorNote>{a.error}</ErrorNote></form>;
  return <>
    {s.translating && <p className="working" role="status">Translating this for you…</p>}
    {translated && <div className="switch" role="group" aria-label="Version"><button aria-pressed={!orig} onClick={() => setOrig(false)}>Translation</button><button aria-pressed={orig} onClick={() => setOrig(true)}>{langName(s.lang)} original</button></div>}
    <Player src={own ? s.original : s.audio} seconds={own ? s.seconds : 0} label={s.title} onHeard={onHeard} />
    <p className="meta">{voiceNote(own ? { ...s, voice: "original" } : s)}{!own && s.checking && ". Being double-checked against the original"}</p>
    <div className="story-text" lang={own ? s.lang : undefined}>{own ? s.transcript : parts.map(([t, n], i) => (n ? <mark key={i} title={n.meaning}>{t}</mark> : t))}</div>
    {!own && s.notes.length > 0 && <dl className="notes">{s.notes.map((n) => <div key={n.word}><dt>{n.word}</dt><dd>{n.meaning}</dd></div>)}</dl>}
    <button type="button" className="textlink" onClick={() => setEdit(own ? { title: s.originalTitle, text: s.transcript } : { title: s.title, text: s.text })}>Correct the words</button>
  </>;
}

function Story({ fam, base, sid }) {
  const path = `${base}/stories/${sid}`, { data, error, reload } = useLoad(path), a = useAction(), file = useRef(null), [link, setLink] = useState(null);
  const busy = data && [data.story, ...data.replies].some((s) => s.status === "processing" || s.translating || s.checking);
  usePoll(!!data, reload, busy ? 3000 : 20000);
  if (error) return <main className="page"><p>{error.message}</p><Link className="btn" to={`/f/${fam.id}`}>Back to stories</Link></main>;
  if (!data) return <main className="page" aria-busy="true" />;
  const s = data.story, may = (x) => fam.me.role === "owner" || x.teller.id === fam.me.id;
  const heard = (x) => api(`${base}/stories/${x.id}/heard`, { method: "POST" }).catch(() => {});
  return <main className="page story">
    <Link to={`/f/${fam.id}`} className="backlink"><Icon name="back" size={18} />All stories</Link>
    <article>
      <div className="story-head"><div>{s.question && <p className="question">{s.question}</p>}<h1>{s.title ?? `${s.teller.name}'s recording`}</h1>
        <p className="meta">{s.teller.name}{s.year && `, about ${s.year}`}{s.places.length > 0 && `, ${s.places.join(", ")}`}</p></div><Postmark name={s.teller.name} date={s.created} size={120} /></div>
      {s.photo && <img className="photo" src={s.photo} alt={`Added to "${s.title}"`} />}
      {s.status === "ready" ? <Versions s={s} onHeard={() => heard(s)} path={path} reload={reload} /> : <Pending s={s} base={base} again={reload} />}
      {s.heardBy.length > 0 && <p className="meta">Heard by {s.heardBy.join(", ")}</p>}
      <div className="row tools">
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) a.run(async () => { let j; try { j = await shrink(f); } catch { throw new Error("We couldn't open that photo. Try a JPEG or PNG."); } await api(`${path}/photo`, { method: "PUT", raw: j }); reload(); }); }} />
        <button className="btn quiet" disabled={a.busy} onClick={() => file.current.click()}>{s.photo ? "Change photo" : "Add a photo"}</button>
        {s.photo && <button className="btn quiet" onClick={() => a.run(async () => { await api(`${path}/photo`, { method: "DELETE" }); reload(); })}>Remove photo</button>}
        {s.status === "ready" && !s.shared && !link && <button className="btn quiet" onClick={() => a.run(async () => { setLink((await api(`${path}/share`, { method: "POST" })).link); reload(); })}>Create a public link</button>}
        {may(s) && <Confirm question="Delete this story and its replies for everyone?" yes="Delete" onYes={() => a.run(async () => { await api(path, { method: "DELETE" }); go(`/f/${fam.id}`); })}>Delete story</Confirm>}
      </div>
      {(s.shared || link) && <div className="share"><p>Anyone with the public link can hear this story.</p><div className="row">
        {link ? <><CopyButton text={location.origin + link} /><a className="btn quiet" href={whatsapp(`${s.title}: a story from ${s.teller.name}\n${location.origin}${link}`)} target="_blank" rel="noreferrer">Share on WhatsApp</a></> : <button className="btn quiet" onClick={() => a.run(async () => setLink((await api(`${path}/share`, { method: "POST" })).link))}>Show link</button>}
        <button className="btn quiet" onClick={() => a.run(async () => { await api(`${path}/share`, { method: "DELETE" }); setLink(null); reload(); })}>Turn off link</button></div></div>}
      <ErrorNote>{a.error}</ErrorNote>
    </article>
    <section className="replies" aria-label="Replies"><h2>Replies</h2>
      {data.replies.map((r) => <article key={r.id} className="reply"><h3>{r.teller.name}, {day(r.created)}</h3>{r.status === "ready" ? <Versions s={r} onHeard={() => heard(r)} path={`${base}/stories/${r.id}`} reload={reload} /> : <Pending s={r} base={base} again={reload} />}
        {r.status === "ready" && may(r) && <Confirm question="Delete this reply?" yes="Delete" onYes={() => a.run(async () => { await api(`${base}/stories/${r.id}`, { method: "DELETE" }); reload(); })}>Delete</Confirm>}</article>)}
      {s.status === "ready" && <><p>{s.teller.id === fam.me.id ? "Add something more." : `Speak in ${langName(fam.me.lang)}. ${s.teller.name} will hear it in ${langName(s.teller.lang)}.`}</p><VoiceNote path={`${base}/stories?reply=${s.id}`} label="Record a reply" onSent={reload} /></>}
    </section>
  </main>;
}

// ---------- ask ----------
function Ask({ fam, base }) {
  const [q, setQ] = useState(""), [r, setR] = useState(null), a = useAction();
  return <main className="page narrow"><h1>Ask the archive</h1><p>Ask in any language. Answers come only from your family's own stories, with the recordings to check them against.</p>
    <form className="askbox" onSubmit={(e) => { e.preventDefault(); a.run(async () => { setR(null); setR({ q, ...(await api(`${base}/ask`, { method: "POST", body: { question: q } })) }); }); }}>
      <label className="field"><span>Your question</span><input value={q} onChange={(e) => setQ(e.target.value)} maxLength="300" placeholder="What happened on Nani's wedding day?" required /></label><button className="btn main" disabled={a.busy}>{a.busy ? "Listening back…" : "Ask"}</button></form>
    <ErrorNote>{a.error}</ErrorNote>
    {r && <section className="answer" aria-live="polite"><h2>{r.q}</h2><p className="answer-text">{r.answer}</p>
      {r.stories.length > 0 && <><h3>Hear it from them</h3>{r.stories.map((s) => <div key={s.id} className="source"><Link to={`/f/${fam.id}/s/${s.parentId ?? s.id}`}>{s.title}</Link><span className="meta">{s.teller.name}, {day(s.created)}</span><Player src={s.original} seconds={s.seconds} label={`${s.title}, original`} /></div>)}</>}
      <p className="meta">Written by AI from {r.searched} {r.searched === 1 ? "recording" : "recordings"}{r.total > r.searched && ` (the newest of ${r.total})`}.</p></section>}
  </main>;
}

// ---------- book ----------
function Book({ fam, base }) {
  const [links, setLinks] = useState(false), [stories, setStories] = useState(null), [codes, setCodes] = useState({}), a = useAction();
  useEffect(() => { let on = true; a.run(async () => {
    const { stories } = await api(`${base}/book`, { method: "POST", body: { links } });
    const c = {};
    if (links) for (const s of stories) c[s.id] = await QRCode.toDataURL(location.origin + s.link, { margin: 0, width: 240, color: { dark: "#14284b" } });
    if (on) { setCodes(c); setStories(stories); }
  }); return () => { on = false; }; }, [links]);
  return <main className="page narrow book">
    <section className="no-print"><h1>Family book</h1><p>Print your stories or save them as a PDF. {stories && `${stories.length} ${stories.length === 1 ? "story" : "stories"} so far.`}</p>
      <label className="check"><input type="checkbox" checked={links} onChange={(e) => setLinks(e.target.checked)} /><span>Add a code to each story that plays the original voice. This creates a public link for every story, so anyone holding the book can listen. You can turn links off later on each story's page.</span></label>
      <button className="btn main" disabled={!stories?.length || a.busy} onClick={() => print()}>Print or save as PDF</button><ErrorNote>{a.error}</ErrorNote></section>
    {stories?.length > 0 && <div className="sheets"><section className="cover"><p>Stories from</p><h1>{fam.name}</h1><p>{[...new Set(stories.map((s) => s.teller.name))].join(", ")}</p></section>
      {stories.map((s) => <section key={s.id} className="chapter"><header><div>{s.question && <p className="question">{s.question}</p>}<h2>{s.title}</h2><p className="meta">{s.teller.name}, recorded {day(s.created)}</p></div><Postmark name={s.teller.name} date={s.created} /></header>
        {s.photo && <img className="photo" src={s.photo} alt="" />}<div className="story-text">{s.text ?? s.transcript}</div>
        {s.notes.length > 0 && <dl className="notes">{s.notes.map((n) => <div key={n.word}><dt>{n.word}</dt><dd>{n.meaning}</dd></div>)}</dl>}
        {s.voice !== "original" && s.text && <div className="orig" lang={s.lang}>{s.transcript}</div>}
        {codes[s.id] && <figure><img src={codes[s.id]} alt={`Code that plays ${s.title}`} /><figcaption>Scan to hear {s.teller.name} tell it</figcaption></figure>}</section>)}</div>}
  </main>;
}

// ---------- people ----------
function EditElder({ m, base, reload, close }) {
  const [name, setName] = useState(m.name), [lang, setLang] = useState(m.lang), [gender, setGender] = useState(m.gender), a = useAction();
  return <form className="card" onSubmit={(e) => { e.preventDefault(); a.run(async () => { await api(`${base}/members/${m.id}`, { method: "PATCH", body: { name, lang, gender } }); reload(); close(); }); }}>
    <label className="field"><span>What do you call them?</span><input value={name} maxLength="60" onChange={(e) => setName(e.target.value)} required /></label><LangSelect id={`lang-${m.id}`} label="Language they speak" value={lang} onChange={setLang} /><VoiceSelect label="Read their translations in" value={gender} onChange={setGender} />
    <div className="row"><button className="btn main" disabled={a.busy}>{a.busy ? "Saving…" : "Save"}</button><button type="button" className="btn quiet" onClick={close}>Cancel</button></div><ErrorNote>{a.error}</ErrorNote></form>;
}
function People({ fam, base, reload }) {
  const [editing, setEditing] = useState(null);
  const a = useAction(), owner = fam.me.role === "owner", [link, setLink] = useState(null);
  const act = (path, method, then) => a.run(async () => { const r = await api(`${base}${path}`, { method }); then?.(r); reload(); });
  return <main className="page narrow"><h1>People</h1><ErrorNote>{a.error}</ErrorNote>
    <ul className="people">{fam.members.map((m) => <li key={m.id}><div><h2>{m.name}{m.id === fam.me.id && m.name !== "You" && " (you)"}</h2><p className="meta">{langName(m.lang)}{m.role === "elder" ? ", storyteller" : m.role === "owner" ? ", started this family" : ""}</p></div>
      <div className="row">
        {m.link && <CopyButton text={location.origin + m.link}>Copy private link</CopyButton>}
        {m.role === "elder" && owner && <button className="btn quiet" onClick={() => setEditing(m.id)}>Edit</button>}
        {m.role === "member" && owner && <Confirm question={`Put ${m.name} in charge of this family? You can't undo this yourself.`} yes="Hand over" no="Cancel" onYes={() => act(`/members/${m.id}/owner`, "POST")}>Put in charge</Confirm>}
        {m.role === "elder" && owner && <Confirm question="The old link will stop working." yes="Make a new link" no="Cancel" onYes={() => act(`/members/${m.id}/new-link`, "POST")}>Replace link</Confirm>}
        {m.ownVoice && <Confirm question={`Delete the copy of ${m.name}'s voice? Stories will be read in a standard voice.`} yes="Delete voice" onYes={() => act(`/members/${m.id}/voice`, "DELETE")}>Delete voice copy</Confirm>}
        {m.role !== "owner" && (owner || m.id === fam.me.id) && <Confirm question={`Remove ${m.name} and delete all their stories?`} yes="Remove" onYes={() => act(`/members/${m.id}`, "DELETE", () => m.id === fam.me.id && go("/"))}>{m.id === fam.me.id ? "Leave family" : "Remove"}</Confirm>}
      </div>{editing === m.id && <EditElder m={m} base={base} reload={reload} close={() => setEditing(null)} />}</li>)}</ul>
    {!fam.demo && <section className="card"><h2>Invite family</h2><p>Parents, cousins, anyone who wants to listen and reply in their own language. Links work for 7 days.</p>
      {link ? <div className="row"><CopyButton text={location.origin + link}>Copy invite link</CopyButton><a className="btn main" href={whatsapp(`Join ${fam.name} on Kahaani, where we're keeping our family's stories.\n${location.origin}${link}`)} target="_blank" rel="noreferrer">Send on WhatsApp</a></div>
        : <button className="btn main" disabled={a.busy} onClick={() => act("/invites", "POST", (r) => setLink(r.link))}>Create invite link</button>}
      {owner && <button className="btn quiet" onClick={() => act("/invites", "DELETE", () => setLink(null))}>Cancel all open invites</button>}</section>}
  </main>;
}

// ---------- settings ----------
function Settings({ fam, base, reload, me }) {
  const a = useAction(), owner = fam.me.role === "owner", [name, setName] = useState(fam.me.name), [lang, setLang] = useState(fam.me.lang), [gender, setGender] = useState(fam.me.gender), [fname, setFname] = useState(fam.name), [saved, setSaved] = useState(null);
  const save = (path, body, what) => a.run(async () => { setSaved(null); await api(`${base}${path}`, { method: "PATCH", body }); setSaved(what); reload(); });
  return <main className="page narrow"><h1>Settings</h1><ErrorNote>{a.error}</ErrorNote>{saved && <p className="ok" role="status">{saved}</p>}
    <form className="card" onSubmit={(e) => { e.preventDefault(); save("/me", { name, lang, gender }, lang !== fam.me.lang ? "Saved. Recent stories are being translated for you." : "Saved."); }}><h2>You in this family</h2>
      <label className="field"><span>Name</span><input value={name} maxLength="60" onChange={(e) => setName(e.target.value)} required /></label><LangSelect id="my-lang" label="Hear and read stories in" value={lang} onChange={setLang} /><VoiceSelect label="Read your translated replies in" value={gender} onChange={setGender} /><button className="btn main" disabled={a.busy}>Save</button></form>
    <Notifications base={base} />
    {owner && <form className="card" onSubmit={(e) => { e.preventDefault(); save("", { name: fname }, "Saved."); }}><h2>Family</h2><label className="field"><span>Family name</span><input value={fname} maxLength="60" onChange={(e) => setFname(e.target.value)} required /></label>
      <label className="check"><input type="checkbox" checked={fam.weekly} onChange={(e) => save("", { weekly: e.target.checked }, "Saved.")} /><span>Prepare a new question each week when a storyteller has none waiting</span></label><button className="btn" disabled={a.busy}>Save name</button></form>}
    <section className="card"><h2>Your data</h2><p>Download every recording, translation and photo as a zip file.</p><a className="btn" href={`/api${base}/export`} download>Download everything</a></section>
    {me.user?.password && <Password />}
    <section className="card"><h2>Account</h2>{me.user && !me.user.demo && <p className="meta">{me.user.email}</p>}<div className="row"><button className="btn quiet" onClick={async () => { await api("/logout", { method: "POST" }).catch(() => {}); location.href = "/"; }}>Sign out</button>
      {owner && <Confirm question={`Delete ${fam.name} and every story in it? This can't be undone.`} yes="Delete family" onYes={() => a.run(async () => { await api(base, { method: "DELETE" }); location.href = "/"; })}>Delete family</Confirm>}
      {!owner && <Confirm question="Delete your account? Stories you recorded stay with the family unless you leave it first." yes="Delete account" onYes={() => a.run(async () => { await api("/me", { method: "DELETE" }); location.href = "/"; })}>Delete account</Confirm>}</div></section>
  </main>;
}
function Password() {
  const [current, setCurrent] = useState(""), [next, setNext] = useState(""), [done, setDone] = useState(false), a = useAction();
  return <form className="card" onSubmit={(e) => { e.preventDefault(); setDone(false); a.run(async () => { await api("/password", { method: "POST", body: { current, next } }); setCurrent(""); setNext(""); setDone(true); }); }}><h2>Password</h2>
    <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></label><label className="field"><span>New password (at least 8 characters)</span><input type="password" autoComplete="new-password" minLength="8" value={next} onChange={(e) => setNext(e.target.value)} required /></label>
    <button className="btn" disabled={a.busy}>Change password</button>{done && <p className="ok" role="status">Password changed. Other devices are signed out.</p>}<ErrorNote>{a.error}</ErrorNote></form>;
}
function Notifications({ base }) {
  const a = useAction(), [on, setOn] = useState(null), can = "serviceWorker" in navigator && "PushManager" in window;
  useEffect(() => { if (can) navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setOn(!!s && Notification.permission === "granted" && localStorage.getItem(`push${base}`) === "1")); }, []);
  const toggle = () => a.run(async () => {
    if (on) { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); await api(`${base}/push`, { method: "DELETE", body: { endpoint: s?.endpoint } }); localStorage.removeItem(`push${base}`); return setOn(false); }
    if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser's settings.");
    const { vapid } = await api("/config"), key = Uint8Array.from(atob(vapid.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const reg = await navigator.serviceWorker.ready, sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    await api(`${base}/push`, { method: "POST", body: sub.toJSON() }); localStorage.setItem(`push${base}`, "1"); setOn(true);
  });
  return <section className="card"><h2>Notifications</h2>{can ? <><p>Get told when a new story or reply arrives.</p><button className="btn" disabled={a.busy || on === null} onClick={toggle}>{on ? "Turn off on this device" : "Turn on for this device"}</button></> : <p>To get notifications on an iPhone, add Kahaani to your Home Screen from the Share menu, then open it from there.</p>}<ErrorNote>{a.error}</ErrorNote></section>;
}
