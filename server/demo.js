import fs from "node:fs";
import path from "node:path";
import { newId, newToken, now, hash } from "./db.js";

// Every visitor gets their own copy of the sample family, so they can record,
// reply and delete freely. Copies expire after a day.
export function createDemo({ db, media, seedDir }) {
  const file = path.join(seedDir, "seed.json");
  const seed = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : null;
  const names = {};
  const load = (f) => {
    if (!f) return null;
    // Stable names, so all copies share one file.
    // The content hash means a rebuilt sample never plays an old clip.
    names[f] ??= `seed-${hash(fs.readFileSync(path.join(seedDir, f))).slice(0, 12)}-${f}`;
    if (!fs.existsSync(media.full(names[f]))) fs.copyFileSync(path.join(seedDir, f), media.full(names[f]));
    return names[f];
  };
  return {
    available: !!seed,
    create() {
      const t = now(), user = newId(), family = newId(), ids = {};
      const id = (k) => (k ? (ids[k] ??= newId()) : null);
      db.tx(() => {
        db.insert("users", { id: user, name: "You", demo: 1, created: t });
        db.insert("families", { id: family, name: seed.family, demo: 1, weekly: 0, created: t });
        for (const m of seed.members)
          db.insert("members", { id: id(m.key), family_id: family, user_id: m.you ? user : null, name: m.name, lang: m.lang, role: m.role, gender: m.gender, token: m.role === "elder" ? newToken() : null, created: t });
        for (const q of seed.questions)
          db.insert("questions", { id: id(q.key), family_id: family, elder_id: id(q.elder), source: q.source, original: q.original ?? null, text: q.text, audio: load(q.audio), answered: q.answered ? 1 : 0, created: t - (q.daysAgo ?? 0) * 864e5 });
        for (const s of seed.stories) {
          db.insert("stories", { id: id(s.key), family_id: family, member_id: id(s.member), parent_id: id(s.parent), question_id: id(s.question), status: "ready", lang: s.lang, audio: load(s.audio), seconds: s.seconds, transcript: s.transcript, title: s.title, people: JSON.stringify(s.people), places: JSON.stringify(s.places), year: s.year, photo: load(s.photo), created: t - s.daysAgo * 864e5 });
          for (const r of s.renditions)
            db.insert("renditions", { story_id: id(s.key), lang: r.lang, title: r.title, text: r.text, notes: JSON.stringify(r.notes), audio: load(r.audio), voice: r.voice });
        }
      });
      return user;
    },
  };
}
