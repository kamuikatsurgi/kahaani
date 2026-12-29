import { newId, now } from "./db.js";
import { friendlyError } from "./sarvam.js";
import { wordMatch, joinWavs } from "./audio.js";

const MATCH = 0.85; // below this, a cloned clip has probably gained or lost words

// Turns recordings into episodes. Each step saves its result before the next one
// starts, so a retry or a restart carries on instead of paying for work twice.
export function createPipeline({ db, ai, media, notify = () => {}, log = console }) {
  const queue = [];
  const queued = new Set(), active = new Set(), again = new Set();
  let running = 0;
  let idle = [];

  const member = (id) => db.get("SELECT * FROM members WHERE id=?", id);
  const story = (id) => db.get("SELECT * FROM stories WHERE id=?", id);
  const step = (id, s) => db.run("UPDATE stories SET step=? WHERE id=?", s, id);

  async function voice(teller, text, lang) {
    // Only with consent that is still in place.
    if (teller.consent_audio && teller.consent_at) {
      try {
        const sample = media.read(teller.consent_audio), pieces = ai.clonePieces(text), clips = new Array(pieces.length);
        const say = async (piece) => {
          let good = null;
          for (let i = 0; i < 2 && !good; i++) {
            const clip = await ai.speakAs(sample, piece, lang);
            if (wordMatch(piece, await ai.hearBack(clip, lang)) >= MATCH) good = clip;
          }
          if (!good) throw new Error("Cloned speech did not match its script");
          return good;
        };
        for (let i = 0; i < pieces.length; i += 3)
          (await Promise.all(pieces.slice(i, i + 3).map(say))).forEach((clip, k) => { clips[i + k] = clip; });
        return { audio: joinWavs(clips), voice: "own" };
      } catch (e) {
        if (e.statusCode === 402) throw e;
        log.warn(`Using a standard voice: ${e.message}`);
      }
    }
    return { audio: await ai.speak(text, lang, teller.gender), voice: "standard" };
  }

  async function render(s, lang) {
    const teller = member(s.member_id);
    let r = db.get("SELECT * FROM renditions WHERE story_id=? AND lang=?", s.id, lang);
    if (!r) {
      const t = await ai.translateStory(s.transcript, s.lang, lang, teller.name, teller.gender);
      const cur = story(s.id);
      if (!cur) return;
      if (cur.transcript !== s.transcript) return render(cur, lang);
      db.run("INSERT OR IGNORE INTO renditions (story_id,lang,title,text,notes,draft) VALUES (?,?,?,?,?,?)", s.id, lang, t.title, t.text, JSON.stringify(t.notes), t.parts ? JSON.stringify(t.parts) : null);
      r = db.get("SELECT * FROM renditions WHERE story_id=? AND lang=?", s.id, lang);
    }
    if (!r.audio) {
      const spoken = r.text, v = await voice(teller, spoken, lang);
      // The story may have been deleted, or consent withdrawn, while we waited.
      if (!story(s.id)) return;
      if (v.voice === "own" && !member(teller.id)?.consent_at) return render(s, lang);
      // Someone corrected the text meanwhile: read the corrected version instead.
      const latest = db.get("SELECT text FROM renditions WHERE story_id=? AND lang=?", s.id, lang)?.text;
      if (latest !== spoken) return render(story(s.id), lang);
      db.run("UPDATE renditions SET audio=?, voice=? WHERE story_id=? AND lang=?", media.save(v.audio, "wav"), v.voice, s.id, lang);
    }
  }

  // The family can already listen. Compare each translation with the original once more,
  // and swap in the corrected words and voice together.
  async function check(id) {
    const s = story(id);
    if (!s) return;
    const teller = member(s.member_id);
    await Promise.all(db.all("SELECT * FROM renditions WHERE story_id=? AND draft IS NOT NULL AND audio IS NOT NULL", id).map(async (r) => {
      const same = () => { const c = db.get("SELECT text, draft FROM renditions WHERE story_id=? AND lang=?", id, r.lang); return c && c.draft === r.draft && c.text === r.text; };
      const better = await ai.checkStory(JSON.parse(r.draft), s.lang, r.lang, teller.name, teller.gender);
      if (!same()) return; // corrected by the family, retranslated or deleted meanwhile
      if (wordMatch(r.text, better.text) === 1) { db.run("UPDATE renditions SET draft=NULL, notes=? WHERE story_id=? AND lang=?", JSON.stringify(better.notes), id, r.lang); return; }
      const v = await voice(teller, better.text, r.lang);
      if (!same() || (v.voice === "own" && !member(teller.id)?.consent_at)) return;
      const old = db.get("SELECT audio FROM renditions WHERE story_id=? AND lang=?", id, r.lang).audio;
      db.run("UPDATE renditions SET title=?, text=?, notes=?, audio=?, voice=?, draft=NULL WHERE story_id=? AND lang=?", better.title, better.text, JSON.stringify(better.notes), media.save(v.audio, "wav"), v.voice, id, r.lang);
      media.clean([old]);
    }));
  }

  async function addQuestion({ elder, text, original = null, source, askedBy = null }) {
    const audio = await ai.speak(text, elder.lang, "female");
    if (!member(elder.id)) return null;
    const id = newId();
    db.insert("questions", { id, family_id: elder.family_id, elder_id: elder.id, asked_by: askedBy, source, original, text, audio: media.save(audio, "wav"), created: now() });
    return id;
  }

  async function process(id) {
    let s = story(id);
    if (!s) return;
    const teller = member(s.member_id);
    if (!s.transcript) {
      step(id, "listening");
      const { text: t, lang } = await ai.transcribe(media.read(s.audio), s.lang);
      if (t.length < 2) throw Object.assign(new Error("No speech"), { code: "NO_SPEECH" });
      db.run("UPDATE stories SET transcript=?, lang=? WHERE id=?", t, lang, id);
      s = story(id);
    }
    // Cataloguing and every translation run side by side. Whatever succeeds is saved,
    // even if another part fails, so a retry only repeats what is missing.
    step(id, "translating");
    async function catalogue() {
      if (s.title) return;
      const d = await ai.describe(s.transcript, s.lang, teller.name, teller.lang);
      db.run("UPDATE stories SET title=?, people=?, places=?, year=?, next_question=?, next_question_en=? WHERE id=?", d.title, JSON.stringify(d.people), JSON.stringify(d.places), d.year, d.next_question, d.next_question_en, id);
    }
    const langs = db.all("SELECT DISTINCT lang FROM members WHERE family_id=? AND lang<>?", s.family_id, s.lang).map((r) => r.lang);
    const parts = await Promise.allSettled([catalogue(), ...langs.map((l) => render(s, l))]);
    const bad = parts.find((p) => p.status === "rejected");
    if (bad) throw bad.reason;
    s = story(id);
    if (!s) return;
    if (teller.role === "elder" && !s.parent_id && !s.asked && s.next_question) {
      step(id, "asking");
      await addQuestion({ elder: teller, text: s.next_question, original: s.next_question_en || null, source: "follow-up" });
      db.run("UPDATE stories SET next_question=NULL, asked=1 WHERE id=?", id);
    }
    const first = db.run("UPDATE stories SET status='ready', step=NULL, error=NULL WHERE id=? AND status='processing'", id).changes;
    if (first) notify(id);
    if (db.get("SELECT 1 x FROM renditions WHERE story_id=? AND draft IS NOT NULL", id) && !checks.includes(id)) { checks.push(id); setImmediate(pumpChecks); }
  }

  // Checks are slow, so they have their own lane and never hold up a new story.
  const checks = [];
  let checking = 0;
  const settle = () => { if (!running && !queue.length && !checking && !checks.length && !again.size) { idle.forEach((f) => f()); idle = []; } };
  function pumpChecks() {
    while (checking < 2 && checks.length) {
      const id = checks.shift();
      checking++;
      check(id).catch((e) => {
        log.error(`Check of story ${id} failed: ${e.statusCode ?? ""} ${e.message?.slice(0, 200)}`);
        db.run("UPDATE stories SET tries=tries+1 WHERE id=?", id);
      }).finally(() => { checking--; pumpChecks(); });
    }
    settle();
  }

  function pump() {
    while (running < 2 && queue.length) {
      const id = queue.shift();
      running++;
      active.add(id);
      process(id).catch((e) => {
        log.error(`Story ${id} stopped at ${story(id)?.step}: ${e.statusCode ?? ""} ${e.message?.slice(0, 200)}`);
        // A finished story stays readable if only an extra language failed. sweep() tries that again.
        db.run("UPDATE stories SET status='failed', error=? WHERE id=? AND status='processing'", friendlyError(e), id);
        db.run("UPDATE stories SET tries=tries+1 WHERE id=?", id);
      }).finally(() => { running--; queued.delete(id); active.delete(id); if (again.delete(id)) enqueue(id); pump(); });
    }
    settle();
  }
  function enqueue(id) {
    if (active.has(id)) { again.add(id); return; }
    if (!queued.has(id)) { queued.add(id); queue.push(id); setImmediate(pump); }
  }

  return {
    enqueue, addQuestion,
    retry(id) { db.run("UPDATE stories SET status='processing', error=NULL WHERE id=?", id); enqueue(id); },
    // Unfinished work: after a restart, when someone brings a new language, after a
    // correction, and hourly for anything that failed for a passing reason.
    sweep(familyId = null) {
      if (familyId) db.run("UPDATE stories SET tries=0 WHERE family_id=? AND status='ready'", familyId);
      for (const r of db.all("SELECT id FROM stories WHERE status='processing'")) enqueue(r.id);
      for (const r of db.all(`SELECT id FROM stories s WHERE status='ready' AND tries<5 AND (? IS NULL OR family_id=?) AND (s.title IS NULL OR EXISTS
        (SELECT 1 FROM members m WHERE m.family_id=s.family_id AND m.lang<>s.lang AND NOT EXISTS
          (SELECT 1 FROM renditions r WHERE r.story_id=s.id AND r.lang=m.lang AND r.audio IS NOT NULL AND r.draft IS NULL)))
        ORDER BY created DESC LIMIT 30`, familyId, familyId)) enqueue(r.id);
    },
    retryFailed() {
      for (const r of db.all("SELECT id FROM stories WHERE status='failed' AND error<>'no_speech' AND tries<5")) {
        db.run("UPDATE stories SET status='processing', error=NULL WHERE id=?", r.id);
        enqueue(r.id);
      }
    },
    whenIdle: () => (running || queue.length || queued.size || checking || checks.length ? new Promise((r) => idle.push(r)) : Promise.resolve()),
  };
}
