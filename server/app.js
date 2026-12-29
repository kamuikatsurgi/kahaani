import express from "express";
import fs from "node:fs";
import path from "node:path";
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";
import { newId, newToken, hash, now } from "./db.js";
import { LANGUAGES, isLang } from "./languages.js";
import { parseWav, isSilent } from "./audio.js";
import { WEEKLY, WELCOME } from "./prompts.js";
import { writeZip } from "./zip.js";
import { friendlyError } from "./sarvam.js";

const DAY = 864e5;
class Problem extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, status, message) => { if (!ok) throw new Problem(status, message); };
const text = (v, max, label) => {
  const s = typeof v === "string" ? v.trim() : "";
  need(s && s.length <= max, 400, `${label} is needed, up to ${max} characters.`);
  return s;
};
const json = (s) => JSON.parse(s || "[]");

export function createApp({ db, ai, media, pipeline, demo, push, config = {} }) {
  const limits = { familyMinutes: 60, familyStories: 40, familyAsks: 60, demoMinutes: 4, demoAsks: 8, demoMinutesTotal: 20, demosPerIp: 100, totalMinutes: 180, ...config.limits };
  const googleId = config.googleClientId || null;
  const app = express();
  app.disable("x-powered-by");
  if (config.trustProxy) app.set("trust proxy", config.trustProxy);

  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin", "Permissions-Policy": "microphone=(self), camera=(self)",
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
      "Content-Security-Policy": "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    if (config.secure) res.set("Strict-Transport-Security", "max-age=31536000");
    next();
  });

  // ---------- helpers ----------
  const today = () => new Date().toISOString().slice(0, 10);
  const used = (scope, kind) => db.get("SELECT n FROM usage WHERE scope=? AND day=? AND kind=?", scope, today(), kind)?.n ?? 0;
  const spend = (scope, kind, n = 1) => db.run("INSERT INTO usage VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET n=n+excluded.n", scope, today(), kind, n);
  function allow(scope, kind, max, message, n = 1) {
    need(used(scope, kind) + n <= max, 429, message);
    spend(scope, kind, n);
  }
  const recent = new Map();
  function throttle(key, max, minutes) {
    const t = now(), hits = (recent.get(key) ?? []).filter((x) => t - x < minutes * 6e4);
    need(hits.length < max, 429, "Too many tries. Wait a few minutes and try again.");
    hits.push(t);
    recent.set(key, hits);
    if (recent.size > 5000) for (const [k, v] of recent) if (t - v.at(-1) > 36e5) recent.delete(k);
  }

  const cookie = (req) => /(?:^|;\s*)kahaani=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
  function signIn(res, userId, days = 60) {
    const t = newToken();
    db.insert("sessions", { token: hash(t), user_id: userId, expires: now() + days * DAY });
    res.cookie("kahaani", t, { httpOnly: true, sameSite: "lax", secure: !!config.secure, maxAge: days * DAY, path: "/" });
  }
  const passHash = (p, salt = randomBytes(16).toString("hex")) => `${salt}:${scryptSync(p, salt, 64).toString("hex")}`;
  const passOk = (p, stored) => timingSafeEqual(Buffer.from(passHash(p, stored.split(":")[0])), Buffer.from(stored));
  const dummy = passHash("no such person");

  function user(req) {
    const t = cookie(req);
    const u = t && db.get("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?", hash(t), now());
    need(u, 401, "Sign in to continue.");
    return u;
  }
  // The viewer's own member row. Everyone else gets the same 404, so family ids reveal nothing.
  function member(req, familyId = req.params.family, ownerOnly = false) {
    const m = db.get("SELECT m.*, f.demo, f.name family_name, f.weekly FROM members m JOIN families f ON f.id=m.family_id WHERE m.family_id=? AND m.user_id=?", familyId, user(req).id);
    need(m, 404, "We couldn't find that family.");
    need(!ownerOnly || m.role === "owner", 403, "Only the person who started this family can do that.");
    return m;
  }
  function elder(req) {
    const m = db.get("SELECT m.*, f.demo, f.name family_name FROM members m JOIN families f ON f.id=m.family_id WHERE m.token=? AND m.role='elder'", req.params.token);
    need(m, 404, "This link no longer works. Ask your family for a new one.");
    return m;
  }
  const storyIn = (familyId, id) => {
    const s = db.get("SELECT * FROM stories WHERE id=? AND family_id=?", id, familyId);
    need(s, 404, "We couldn't find that story.");
    return s;
  };

  function view(s, lang, viewerId, base) {
    const r = s.lang === lang ? null : db.get("SELECT * FROM renditions WHERE story_id=? AND lang=?", s.id, lang);
    const teller = db.get("SELECT id, name, role, lang FROM members WHERE id=?", s.member_id);
    const url = (n) => (n ? `${base}/${n}` : null);
    return {
      id: s.id, parentId: s.parent_id, status: s.status, step: s.step, error: s.error, created: s.created, seconds: s.seconds,
      teller, lang: s.lang, title: r?.title ?? s.title, originalTitle: s.title,
      text: s.lang === lang ? s.transcript : r?.text ?? null, transcript: s.transcript, notes: json(r?.notes),
      audio: url(s.lang === lang ? s.audio : r?.audio), checking: !!r?.draft, voice: s.lang === lang ? "original" : r?.voice ?? null, translating: s.status === "ready" && s.lang !== lang && !r?.audio, original: url(s.audio),
      people: json(s.people), places: json(s.places), year: s.year, photo: url(s.photo), shared: !!s.share,
      question: s.question_id ? db.get("SELECT COALESCE(original, text) t FROM questions WHERE id=?", s.question_id)?.t ?? null : null,
      heard: viewerId ? !!db.get("SELECT 1 x FROM heard WHERE story_id=? AND member_id=?", s.id, viewerId) : undefined,
      heardBy: db.all("SELECT m.name FROM heard h JOIN members m ON m.id=h.member_id WHERE h.story_id=? AND m.id<>?", s.id, s.member_id).map((x) => x.name),
    };
  }
  const familyMedia = (id) => `/api/families/${id}/media`;

  function addRecording(teller, buf, { parentId = null, questionId = null, key = null } = {}) {
    need(Buffer.isBuffer(buf) && buf.length, 400, "The recording was empty. Try again.");
    // A phone that lost the reply sends the same recording again. Keep one copy.
    const before = key && db.get("SELECT id FROM stories WHERE member_id=? AND client_key=?", teller.id, key);
    if (before) return before.id;
    need(!media.full_disk(), 507, "Kahaani is out of storage space. Keep your recording and try again later.");
    let wav;
    try { wav = parseWav(buf); } catch { throw new Problem(400, "We couldn't read that recording. Try again."); }
    need(wav.seconds >= 1, 400, "That was too short. Hold on a little longer.");
    need(wav.seconds <= 605, 400, "Recordings can be up to 10 minutes long.");
    need(!isSilent(buf), 400, "We couldn't hear anything in that recording. Check the microphone and try again.");
    const minutes = wav.seconds / 60;
    need(used("all", "minutes") + minutes <= limits.totalMinutes, 429, "Kahaani has reached today's recording limit. It resets tomorrow.");
    if (teller.demo) allow("demo", "minutes", limits.demoMinutesTotal, "The demo is very busy today. Create a free account to keep recording.", minutes);
    allow(teller.family_id, "minutes", teller.demo ? limits.demoMinutes : limits.familyMinutes, teller.demo ? "You've used the demo's recording time. Create a free account to keep going." : "Your family has reached today's recording limit. It resets tomorrow.", minutes);
    allow(teller.family_id, "stories", limits.familyStories, "Your family has reached today's recording limit. It resets tomorrow.");
    spend("all", "minutes", minutes);
    const id = newId();
    db.insert("stories", { id, client_key: key, family_id: teller.family_id, member_id: teller.id, parent_id: parentId, question_id: questionId, lang: teller.lang, audio: media.save(buf, "wav"), seconds: wav.seconds, created: now() });
    if (questionId) db.run("UPDATE questions SET answered=1 WHERE id=?", questionId);
    pipeline.enqueue(id);
    return id;
  }
  const askLimit = (m) => allow(m.family_id, "asks", m.demo ? limits.demoAsks : limits.familyAsks, "That's all the questions for today. Try again tomorrow.");
  async function sarvam(fn) {
    try { return await fn(); } catch (e) {
      if (e instanceof Problem) throw e;
      const why = friendlyError(e);
      console.error("Sarvam request failed:", e.statusCode ?? "", e.message?.slice(0, 200));
      throw new Problem(503, why === "credits" ? "Kahaani has run out of Sarvam credits. Your stories are safe." : "The language service didn't respond. Try again in a minute.");
    }
  }
  const sendMedia = (res, name) => {
    let f;
    try { f = media.full(name); } catch { throw new Problem(404, "Not found."); }
    res.set("Cache-Control", "private, max-age=3600");
    res.sendFile(path.basename(f), { root: path.dirname(f), dotfiles: "deny" }, (e) => { if (e && !res.headersSent) res.status(404).end(); });
  };
  const eraseVoice = async (m) => {
    if (!m.voice_id) return;
    try { await ai.deleteVoice(m.voice_id); } catch (e) { console.error("Voice deletion failed:", e.message); throw new Problem(503, "We couldn't delete the voice at Sarvam, so nothing was changed. Try again in a minute."); }
  };

  // ---------- routes ----------
  const api = express.Router();
  app.use("/api", api);
  api.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    // Cookies are SameSite=Lax; this also blocks cross-site writes outright.
    const o = req.headers.origin;
    if (req.method !== "GET" && o) {
      let host; try { host = new URL(o).host; } catch { /* opaque origin */ }
      if (host !== req.headers.host && !config.devOrigins?.includes(o)) return next(new Problem(403, "That request came from another site."));
    }
    next();
  });
  api.use(express.json({ limit: "100kb" }));
  const wavBody = express.raw({ type: "audio/wav", limit: "20mb" });
  // Checked before the upload is read, so strangers can't fill memory.
  const first = (check) => (req, res, next) => { try { check(req); next(); } catch (e) { next(e); } };
  const memberFirst = first((req) => member(req)), elderFirst = first((req) => { elder(req); throttle(`up:${req.params.token}`, 40, 10); });
  const uploadKey = (req) => (/^[\w-]{8,60}$/.test(req.query.key ?? "") ? req.query.key : null);
  const jpgBody = express.raw({ type: "image/jpeg", limit: "6mb" });
  const on = (method, url, ...h) => { const fn = h.pop(); api[method](url, ...h, async (req, res, next) => { try { const r = await fn(req, res); if (r !== undefined && !res.headersSent) res.json(r); } catch (e) { next(e); } }); };

  on("get", "/config", () => ({ googleClientId: googleId, demo: demo.available, vapid: push.publicKey, languages: Object.entries(LANGUAGES).map(([code, l]) => ({ code, name: l.name, native: l.native })) }));
  on("get", "/health", () => { db.get("SELECT 1 x"); return { ok: true }; });

  // accounts
  on("get", "/me", (req) => {
    let u; try { u = user(req); } catch { return { user: null, families: [] }; }
    return { user: { name: u.name, email: u.email, demo: !!u.demo, password: !!u.pass }, families: db.all("SELECT f.id, f.name, m.role FROM members m JOIN families f ON f.id=m.family_id WHERE m.user_id=? ORDER BY f.created", u.id) };
  });
  on("post", "/signup", (req, res) => {
    throttle(`signup:${req.ip}`, 40, 60);
    const name = text(req.body.name, 60, "Your name"), email = text(req.body.email, 200, "Your email").toLowerCase();
    need(/^\S+@\S+\.\S+$/.test(email), 400, "That email doesn't look right.");
    need(typeof req.body.password === "string" && req.body.password.length >= 8 && req.body.password.length <= 200, 400, "Use a password of at least 8 characters.");
    need(!db.get("SELECT 1 x FROM users WHERE email=?", email), 409, "That email already has an account. Sign in instead.");
    const id = newId();
    db.insert("users", { id, email, name, pass: passHash(req.body.password), created: now() });
    signIn(res, id);
    return { ok: true };
  });
  on("post", "/login", (req, res) => {
    const email = String(req.body.email ?? "").trim().toLowerCase(), pass = String(req.body.password ?? "").slice(0, 200);
    throttle(`login:${req.ip}`, 30, 15); throttle(`login:${email}`, 10, 15);
    const u = db.get("SELECT * FROM users WHERE email=?", email);
    const ok = passOk(pass, u?.pass ?? dummy);
    need(u?.pass && ok, 401, "That email and password don't match.");
    signIn(res, u.id);
    return { ok: true };
  });
  on("post", "/google", async (req, res) => {
    need(googleId, 404, "Google sign-in isn't set up.");
    throttle(`google:${req.ip}`, 30, 15);
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(String(req.body.credential ?? ""))}`);
    const g = await r.json().catch(() => ({}));
    need(r.ok && g.aud === googleId && ["accounts.google.com", "https://accounts.google.com"].includes(g.iss) && g.email_verified === "true" && g.sub, 401, "Google couldn't confirm that sign-in.");
    let u = db.get("SELECT * FROM users WHERE google_sub=?", g.sub);
    if (!u) {
      // Never attach to a password account: that email was not verified by us.
      need(!db.get("SELECT 1 x FROM users WHERE email=?", g.email.toLowerCase()), 409, "That email already has a password. Sign in with it instead.");
      u = { id: newId() };
      db.insert("users", { id: u.id, email: g.email.toLowerCase(), name: (g.name || g.email).slice(0, 60), google_sub: g.sub, created: now() });
    }
    signIn(res, u.id);
    return { ok: true };
  });
  on("post", "/logout", (req, res) => {
    const t = cookie(req);
    if (t) db.run("DELETE FROM sessions WHERE token=?", hash(t));
    res.clearCookie("kahaani", { path: "/" });
    return { ok: true };
  });
  on("post", "/password", (req, res) => {
    const u = user(req);
    throttle(`pass:${u.id}`, 10, 15);
    need(u.pass, 400, "You sign in with Google, so there's no password to change.");
    need(passOk(String(req.body.current ?? "").slice(0, 200), u.pass), 401, "Your current password isn't right.");
    need(typeof req.body.next === "string" && req.body.next.length >= 8 && req.body.next.length <= 200, 400, "Use a password of at least 8 characters.");
    db.run("UPDATE users SET pass=? WHERE id=?", passHash(req.body.next), u.id);
    db.run("DELETE FROM sessions WHERE user_id=?", u.id); // signs out every other device
    signIn(res, u.id);
    return { ok: true };
  });
  on("delete", "/me", (req, res) => {
    const u = user(req);
    need(!db.get("SELECT 1 x FROM members WHERE user_id=? AND role='owner'", u.id), 409, "Delete the families you started first, then your account.");
    db.run("DELETE FROM users WHERE id=?", u.id);
    res.clearCookie("kahaani", { path: "/" });
    return { ok: true };
  });
  on("post", "/demo", (req, res) => {
    need(demo.available, 404, "The sample family isn't available.");
    allow(`ip:${hash(req.ip).slice(0, 16)}`, "demos", limits.demosPerIp, "You've opened the demo many times today. Create a free account instead.");
    const id = demo.create();
    signIn(res, id, 1);
    return { family: db.get("SELECT family_id id FROM members WHERE user_id=?", id).id };
  });

  // families
  on("post", "/families", (req) => {
    const u = user(req);
    need(!u.demo, 403, "Create a free account to start your own family.");
    const name = text(req.body.name, 60, "A family name"), mine = text(req.body.myName ?? u.name, 60, "Your name");
    need(isLang(req.body.lang), 400, "Choose your language.");
    need(db.get("SELECT count(*) n FROM members WHERE user_id=?", u.id).n < 10, 400, "You can be in up to 10 families.");
    const id = newId();
    db.tx(() => {
      db.insert("families", { id, name, created: now() });
      db.insert("members", { id: newId(), family_id: id, user_id: u.id, name: mine, lang: req.body.lang, role: "owner", gender: req.body.gender === "male" ? "male" : "female", created: now() });
    });
    return { id };
  });
  on("get", "/families/:family", (req) => {
    const me = member(req);
    const members = db.all("SELECT * FROM members WHERE family_id=? ORDER BY created", me.family_id);
    return {
      id: me.family_id, name: me.family_name, demo: !!me.demo, weekly: !!me.weekly, me: { id: me.id, name: me.name, lang: me.lang, role: me.role, gender: me.gender },
      members: members.map((m) => ({ id: m.id, name: m.name, lang: m.lang, role: m.role, gender: m.gender, ownVoice: !!m.consent_at, link: m.token ? `/e/${m.token}` : null })),
      questions: db.all("SELECT q.id, q.elder_id elderId, q.text, q.original, q.source, m.name askedBy FROM questions q LEFT JOIN members m ON m.id=q.asked_by WHERE q.family_id=? AND answered=0 ORDER BY q.created", me.family_id),
    };
  });
  on("patch", "/families/:family", (req) => {
    const me = member(req, undefined, true);
    if (req.body.name !== undefined) db.run("UPDATE families SET name=? WHERE id=?", text(req.body.name, 60, "A family name"), me.family_id);
    if (req.body.weekly !== undefined) db.run("UPDATE families SET weekly=? WHERE id=?", req.body.weekly ? 1 : 0, me.family_id);
    return { ok: true };
  });
  on("delete", "/families/:family", async (req) => {
    const me = member(req, undefined, true);
    for (const m of db.all("SELECT * FROM members WHERE family_id=?", me.family_id)) await eraseVoice(m);
    const files = media.ofFamily(me.family_id);
    db.run("DELETE FROM families WHERE id=?", me.family_id);
    media.clean(files);
    return { ok: true };
  });
  on("patch", "/families/:family/me", (req) => {
    const me = member(req);
    const name = text(req.body.name ?? me.name, 60, "Your name"), lang = req.body.lang ?? me.lang;
    need(isLang(lang), 400, "Choose a language.");
    db.run("UPDATE members SET name=?, lang=?, gender=? WHERE id=?", name, lang, (req.body.gender ?? me.gender) === "male" ? "male" : "female", me.id);
    if (lang !== me.lang) pipeline.sweep(me.family_id);
    return { ok: true };
  });

  // invites
  on("post", "/families/:family/invites", (req) => {
    const me = member(req);
    need(!me.demo, 403, "Create a free account to invite your own family.");
    const token = newToken();
    db.insert("invites", { token: hash(token), family_id: me.family_id, expires: now() + 7 * DAY });
    return { link: `/join/${token}` };
  });
  on("delete", "/families/:family/invites", (req) => { db.run("DELETE FROM invites WHERE family_id=?", member(req, undefined, true).family_id); return { ok: true }; });
  const invite = (req) => {
    const i = db.get("SELECT i.*, f.name FROM invites i JOIN families f ON f.id=i.family_id WHERE token=? AND expires>?", hash(req.params.token), now());
    need(i, 404, "This invite has expired. Ask for a new one.");
    return i;
  };
  on("get", "/invites/:token", (req) => { throttle(`inv:${req.ip}`, 60, 15); return { family: invite(req).name }; });
  on("post", "/invites/:token", (req) => {
    const u = user(req), i = invite(req);
    need(!u.demo, 403, "Create a free account to join this family.");
    if (!db.get("SELECT 1 x FROM members WHERE family_id=? AND user_id=?", i.family_id, u.id)) {
      need(isLang(req.body.lang), 400, "Choose your language.");
      need(db.get("SELECT count(*) n FROM members WHERE family_id=?", i.family_id).n < 30, 400, "This family is full.");
      db.insert("members", { id: newId(), family_id: i.family_id, user_id: u.id, name: text(req.body.name ?? u.name, 60, "Your name"), lang: req.body.lang, role: "member", gender: req.body.gender === "male" ? "male" : "female", created: now() });
      pipeline.sweep(i.family_id);
    }
    return { id: i.family_id };
  });

  // elders
  on("post", "/families/:family/elders", async (req) => {
    const me = member(req);
    need(isLang(req.body.lang), 400, "Choose the language they speak.");
    need(db.get("SELECT count(*) n FROM members WHERE family_id=?", me.family_id).n < 30, 400, "This family is full.");
    askLimit(me);
    const m = { id: newId(), family_id: me.family_id, name: text(req.body.name, 60, "Their name"), lang: req.body.lang, role: "elder", gender: req.body.gender === "male" ? "male" : "female", token: newToken(), created: now() };
    db.insert("members", m);
    // The first question. If Sarvam is down, the link still works without one.
    try { await pipeline.addQuestion({ elder: m, text: await ai.translateQuestion(WELCOME, m.lang, m.name), original: WELCOME, source: "welcome" }); } catch (e) { console.error("Welcome question failed:", e.statusCode ?? "", e.message?.slice(0, 200)); }
    pipeline.sweep(me.family_id);
    return { id: m.id, link: `/e/${m.token}` };
  });
  const memberRow = (req, me) => { const m = db.get("SELECT * FROM members WHERE id=? AND family_id=?", req.params.member, me.family_id); need(m, 404, "We couldn't find that person."); return m; };
  on("post", "/families/:family/members/:member/new-link", (req) => {
    const m = memberRow(req, member(req, undefined, true));
    need(m.role === "elder", 400, "Only elders have private links.");
    const token = newToken();
    db.run("UPDATE members SET token=? WHERE id=?", token, m.id);
    return { link: `/e/${token}` };
  });
  on("patch", "/families/:family/members/:member", async (req) => {
    const me = member(req, undefined, true), m = memberRow(req, me);
    need(m.role === "elder", 400, "People with accounts change their own details in Settings.");
    const name = text(req.body.name ?? m.name, 60, "Their name"), lang = req.body.lang ?? m.lang;
    need(isLang(lang), 400, "Choose the language they speak.");
    db.run("UPDATE members SET name=?, lang=?, gender=? WHERE id=?", name, lang, (req.body.gender ?? m.gender) === "male" ? "male" : "female", m.id);
    if (lang !== m.lang) {
      askLimit(me);
      pipeline.sweep(me.family_id);
      // Waiting questions are in the old language, so ask them again in the new one.
      const waiting = db.all("SELECT * FROM questions WHERE elder_id=? AND answered=0", m.id), now_ = { ...m, name, lang };
      await sarvam(async () => { for (const q of waiting) {
        await pipeline.addQuestion({ elder: now_, text: await ai.translateQuestion(q.original ?? q.text, lang), original: q.original, source: q.source, askedBy: q.asked_by });
        db.run("DELETE FROM questions WHERE id=?", q.id);
        media.clean([q.audio]);
      } });
    }
    return { ok: true };
  });
  on("post", "/families/:family/members/:member/owner", (req) => {
    const me = member(req, undefined, true), m = memberRow(req, me);
    need(m.user_id && m.id !== me.id, 400, "Choose a family member who has an account.");
    db.tx(() => { db.run("UPDATE members SET role='member' WHERE id=?", me.id); db.run("UPDATE members SET role='owner' WHERE id=?", m.id); });
    return { ok: true };
  });
  on("delete", "/families/:family/members/:member/voice", async (req) => { await removeVoice(memberRow(req, member(req))); return { ok: true }; });
  on("delete", "/families/:family/members/:member", async (req) => {
    const me = member(req), m = memberRow(req, me);
    need(me.role === "owner" || me.id === m.id, 403, "Only the person who started this family can do that.");
    need(m.role !== "owner", 400, "The person who started the family can't be removed. Delete the family instead.");
    await eraseVoice(m);
    const files = db.all("SELECT id FROM stories WHERE member_id=?", m.id).flatMap((s) => media.ofStory(s.id))
      .concat(db.all("SELECT audio FROM questions WHERE elder_id=?", m.id).map((q) => q.audio), m.consent_audio);
    db.run("DELETE FROM members WHERE id=?", m.id);
    media.clean(files);
    return { ok: true };
  });

  // questions
  on("post", "/families/:family/questions", async (req) => {
    const me = member(req), q = text(req.body.text, 300, "A question");
    const e = db.get("SELECT * FROM members WHERE id=? AND family_id=? AND role='elder'", req.body.elderId ?? "", me.family_id);
    need(e, 404, "Choose who to ask.");
    askLimit(me);
    return { id: await sarvam(async () => pipeline.addQuestion({ elder: e, text: await ai.translateQuestion(q, e.lang, e.name), original: q, source: "family", askedBy: me.id })) };
  });
  on("delete", "/families/:family/questions/:question", (req) => {
    const me = member(req), q = db.get("SELECT audio FROM questions WHERE id=? AND family_id=?", req.params.question, me.family_id);
    need(q, 404, "That question is already gone.");
    db.run("DELETE FROM questions WHERE id=?", req.params.question);
    media.clean([q.audio]);
    return { ok: true };
  });

  // stories
  on("get", "/families/:family/stories", (req) => {
    const me = member(req), q = String(req.query.q ?? "").trim().slice(0, 100);
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const rows = q
      ? db.all(`SELECT DISTINCT p.* FROM stories p JOIN stories s ON s.id=p.id OR s.parent_id=p.id JOIN members m ON m.id=s.member_id LEFT JOIN renditions r ON r.story_id=s.id
          WHERE p.family_id=? AND p.parent_id IS NULL AND (s.transcript LIKE ? ESCAPE '\\' OR s.title LIKE ? ESCAPE '\\' OR r.text LIKE ? ESCAPE '\\' OR r.title LIKE ? ESCAPE '\\' OR s.people LIKE ? ESCAPE '\\' OR s.places LIKE ? ESCAPE '\\' OR m.name LIKE ? ESCAPE '\\')
          ORDER BY p.created DESC LIMIT 500`, me.family_id, like, like, like, like, like, like, like)
      : db.all("SELECT * FROM stories WHERE family_id=? AND parent_id IS NULL ORDER BY created DESC LIMIT 500", me.family_id);
    return { stories: rows.map((s) => ({ ...view(s, me.lang, me.id, familyMedia(me.family_id)), replies: db.get("SELECT count(*) n FROM stories WHERE parent_id=?", s.id).n })) };
  });
  on("get", "/families/:family/stories/:story", (req) => {
    const me = member(req), s = storyIn(me.family_id, req.params.story), base = familyMedia(me.family_id);
    return { story: view(s, me.lang, me.id, base), replies: db.all("SELECT * FROM stories WHERE parent_id=? ORDER BY created", s.id).map((r) => view(r, me.lang, me.id, base)) };
  });
  on("post", "/families/:family/stories", memberFirst, wavBody, (req) => {
    const me = member(req);
    let parentId = null;
    if (req.query.reply) { const p = storyIn(me.family_id, String(req.query.reply)); parentId = p.parent_id ?? p.id; }
    return { id: addRecording(me, req.body, { parentId, key: uploadKey(req) }) };
  });
  // Fix a misheard name or a wrong word. Changing the original translates it again;
  // changing a translation only re-reads that one aloud.
  on("patch", "/families/:family/stories/:story", (req) => {
    const me = member(req), s = storyIn(me.family_id, req.params.story);
    need(s.status === "ready", 409, "Wait until this story is ready, then correct it.");
    const title = text(req.body.title, 120, "A title"), words = text(req.body.text, 20000, "The story"), original = !!req.body.original || s.lang === me.lang;
    askLimit(me);
    if (original) {
      db.run("UPDATE stories SET title=?, tries=0 WHERE id=?", title, s.id);
      if (words !== s.transcript) {
        const old = db.all("SELECT audio FROM renditions WHERE story_id=?", s.id).map((x) => x.audio);
        db.tx(() => { db.run("UPDATE stories SET transcript=? WHERE id=?", words, s.id); db.run("DELETE FROM renditions WHERE story_id=?", s.id); });
        media.clean(old);
      }
    } else {
      const v = db.get("SELECT * FROM renditions WHERE story_id=? AND lang=?", s.id, me.lang);
      need(v, 409, "The translation isn't ready yet.");
      const notes = json(v.notes).filter((n) => words.toLowerCase().includes(n.word.toLowerCase()));
      db.run("UPDATE stories SET tries=0 WHERE id=?", s.id);
      db.run("UPDATE renditions SET title=?, text=?, notes=?, audio=?, draft=NULL WHERE story_id=? AND lang=?", title, words, JSON.stringify(notes), words === v.text ? v.audio : null, s.id, me.lang);
      if (words !== v.text) media.clean([v.audio]);
    }
    pipeline.enqueue(s.id);
    return { ok: true };
  });
  on("post", "/families/:family/stories/:story/retry", (req) => {
    const s = storyIn(member(req).family_id, req.params.story);
    need(s.status === "failed", 409, "This story is already being worked on.");
    db.run("UPDATE stories SET tries=0 WHERE id=?", s.id);
    pipeline.retry(s.id);
    return { ok: true };
  });
  on("post", "/families/:family/stories/:story/heard", (req) => { const me = member(req); db.run("INSERT OR IGNORE INTO heard VALUES (?,?,?)", storyIn(me.family_id, req.params.story).id, me.id, now()); return { ok: true }; });
  on("delete", "/families/:family/stories/:story", (req) => {
    const me = member(req), s = storyIn(me.family_id, req.params.story);
    need(me.role === "owner" || s.member_id === me.id, 403, "Only the storyteller or the person who started this family can delete it.");
    const files = media.ofStory(s.id);
    db.run("DELETE FROM stories WHERE id=?", s.id);
    media.clean(files);
    return { ok: true };
  });
  on("put", "/families/:family/stories/:story/photo", memberFirst, jpgBody, (req) => {
    const s = storyIn(member(req).family_id, req.params.story);
    need(Buffer.isBuffer(req.body) && req.body.length > 100 && req.body[0] === 0xff && req.body[1] === 0xd8 && req.body[2] === 0xff, 400, "Choose a photo.");
    db.run("UPDATE stories SET photo=? WHERE id=?", media.save(req.body, "jpg"), s.id);
    media.clean([s.photo]);
    return { ok: true };
  });
  on("delete", "/families/:family/stories/:story/photo", (req) => { const s = storyIn(member(req).family_id, req.params.story); db.run("UPDATE stories SET photo=NULL WHERE id=?", s.id); media.clean([s.photo]); return { ok: true }; });
  const share = (s) => { if (!s.share) { s.share = newToken(); db.run("UPDATE stories SET share=? WHERE id=?", s.share, s.id); } return `/listen/${s.share}`; };
  on("post", "/families/:family/stories/:story/share", (req) => ({ link: share(storyIn(member(req).family_id, req.params.story)) }));
  on("delete", "/families/:family/stories/:story/share", (req) => { db.run("UPDATE stories SET share=NULL WHERE id=?", storyIn(member(req).family_id, req.params.story).id); return { ok: true }; });
  on("get", "/families/:family/media/:name", (req, res) => { const me = member(req); need(media.ofFamily(me.family_id).includes(req.params.name), 404, "Not found."); sendMedia(res, req.params.name); });

  // Printing a book needs a public listening link behind each QR code, so it is a deliberate action.
  on("post", "/families/:family/book", (req) => {
    const me = member(req);
    const rows = db.all("SELECT s.* FROM stories s JOIN members m ON m.id=s.member_id WHERE s.family_id=? AND s.parent_id IS NULL AND s.status='ready' ORDER BY s.created", me.family_id);
    return { stories: rows.map((s) => ({ ...view(s, me.lang, me.id, familyMedia(me.family_id)), link: req.body.links ? share(s) : null })) };
  });
  on("post", "/families/:family/ask", async (req) => {
    const me = member(req), q = text(req.body.question, 300, "A question");
    const rows = db.all("SELECT s.*, m.name teller FROM stories s JOIN members m ON m.id=s.member_id WHERE s.family_id=? AND s.transcript IS NOT NULL ORDER BY s.created DESC", me.family_id);
    need(rows.length, 400, "There are no stories to search yet.");
    askLimit(me);
    // Newest first, up to about 100,000 characters, which fits the model's context.
    const pack = [];
    let size = 0;
    for (const s of rows) {
      const t = db.get("SELECT text FROM renditions WHERE story_id=? AND lang='en-IN'", s.id)?.text ?? s.transcript;
      if ((size += t.length) > 100000) break;
      pack.push({ id: s.id, teller: s.teller, recorded: new Date(s.created).toISOString().slice(0, 10), text: t });
    }
    const a = await sarvam(() => ai.answer(q, pack, me.lang));
    const ids = a.found ? [...new Set(a.story_ids)].filter((i) => pack.some((p) => p.id === i)).slice(0, 4) : [];
    return { found: a.found, answer: a.answer, searched: pack.length, total: rows.length, stories: ids.map((i) => view(storyIn(me.family_id, i), me.lang, me.id, familyMedia(me.family_id))) };
  });
  on("get", "/families/:family/export", async (req, res) => {
    const me = member(req), files = [];
    const stories = db.all("SELECT s.*, m.name teller FROM stories s JOIN members m ON m.id=s.member_id WHERE s.family_id=? ORDER BY s.created", me.family_id).map((s) => {
      const base = `${new Date(s.created).toISOString().slice(0, 10)}-${s.id}`;
      const add = (n, label) => { if (!n) return null; const name = `${base}/${label}.${n.split(".").pop()}`; files.push({ name, read: () => media.read(n) }); return name; };
      return { id: s.id, replyTo: s.parent_id, teller: s.teller, recorded: new Date(s.created).toISOString(), language: s.lang, title: s.title, transcript: s.transcript, people: json(s.people), places: json(s.places), year: s.year, recording: add(s.audio, "original"), photo: add(s.photo, "photo"),
        translations: db.all("SELECT * FROM renditions WHERE story_id=?", s.id).map((r) => ({ language: r.lang, title: r.title, text: r.text, notes: json(r.notes), voice: r.voice, recording: add(r.audio, r.lang) })) };
    });
    files.push({ name: "stories.json", read: () => Buffer.from(JSON.stringify({ family: me.family_name, stories }, null, 2)) });
    res.set({ "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="kahaani-stories.zip"' });
    try { await writeZip(res, files); } catch (e) { console.error("Export stopped:", e.message); res.destroy(); }
  });

  // notifications
  on("post", "/families/:family/push", (req) => {
    const me = member(req), s = req.body;
    let url; try { url = new URL(s.endpoint); } catch { /* checked below */ }
    // Only real browser push services, so this can't be used to call other hosts.
    need(url?.protocol === "https:" && /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(url.hostname) && s.keys?.p256dh && s.keys?.auth, 400, "This browser's notifications aren't supported.");
    db.run("INSERT OR REPLACE INTO push VALUES (?,?,?)", s.endpoint, me.id, JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }));
    return { ok: true };
  });
  on("delete", "/families/:family/push", (req) => { db.run("DELETE FROM push WHERE member_id=? AND endpoint=?", member(req).id, String(req.body?.endpoint ?? "")); return { ok: true }; });

  // public listening page
  const shared = (req) => { const s = db.get("SELECT * FROM stories WHERE share=?", req.params.share); need(s, 404, "This link has been turned off."); return s; };
  on("get", "/listen/:share", (req) => {
    const s = shared(req), base = `/api/listen/${req.params.share}/media`;
    const versions = [s.lang, ...db.all("SELECT lang FROM renditions WHERE story_id=? AND audio IS NOT NULL", s.id).map((r) => r.lang)].map((l) => { const v = view(s, l, null, base); return { lang: l, title: v.title, text: v.text, audio: v.audio, voice: v.voice, notes: v.notes }; });
    return { teller: db.get("SELECT name FROM members WHERE id=?", s.member_id).name, photo: s.photo ? `${base}/${s.photo}` : null, versions };
  });
  on("get", "/listen/:share/media/:name", (req, res) => {
    const s = shared(req), n = req.params.name;
    need(n === s.audio || n === s.photo || db.get("SELECT 1 x FROM renditions WHERE story_id=? AND audio=?", s.id, n), 404, "Not found.");
    sendMedia(res, n);
  });

  // ---------- elder link ----------
  async function removeVoice(m) {
    await eraseVoice(m);
    const files = db.all("SELECT r.audio FROM renditions r JOIN stories s ON s.id=r.story_id WHERE s.member_id=? AND r.voice='own'", m.id).map((r) => r.audio);
    const ids = db.all("SELECT DISTINCT s.id FROM renditions r JOIN stories s ON s.id=r.story_id WHERE s.member_id=? AND r.voice='own'", m.id).map((r) => r.id);
    db.tx(() => {
      db.run("UPDATE members SET voice_id=NULL, consent_at=NULL, consent_audio=NULL WHERE id=?", m.id);
      // Cloned clips go too. The pipeline re-reads those stories in a standard voice.
      for (const id of ids) {
        db.run("UPDATE renditions SET audio=NULL, voice=NULL WHERE story_id=? AND voice='own'", id);
        db.run("UPDATE stories SET tries=0 WHERE id=?", id);
      }
    });
    media.clean([...files, m.consent_audio]);
    ids.forEach(pipeline.enqueue);
  }
  on("get", "/elder/:token", (req) => {
    const m = elder(req), base = `/api/elder/${m.token}/media`;
    const q = db.get("SELECT q.*, a.name asker FROM questions q LEFT JOIN members a ON a.id=q.asked_by WHERE elder_id=? AND answered=0 ORDER BY source='family' DESC, q.created DESC LIMIT 1", m.id);
    const replies = db.all(`SELECT r.* FROM stories r JOIN stories p ON p.id=r.parent_id WHERE p.member_id=? AND r.member_id<>? AND r.status='ready'
      AND (r.lang=? OR EXISTS (SELECT 1 FROM renditions v WHERE v.story_id=r.id AND v.lang=? AND v.audio IS NOT NULL))
      AND NOT EXISTS (SELECT 1 FROM heard h WHERE h.story_id=r.id AND h.member_id=?) ORDER BY r.created`, m.id, m.id, m.lang, m.lang, m.id);
    return {
      name: m.name, lang: m.lang, family: m.family_name, ownVoice: !!m.consent_at,
      question: q && { id: q.id, text: q.text, audio: q.audio && `${base}/${q.audio}`, askedBy: q.asker },
      replies: replies.map((r) => ({ ...view(r, m.lang, m.id, base), about: db.get("SELECT title FROM stories WHERE id=?", r.parent_id).title })),
      stories: db.all("SELECT * FROM stories WHERE member_id=? AND parent_id IS NULL ORDER BY created DESC LIMIT 50", m.id).map((s) => view(s, m.lang, m.id, base)),
    };
  });
  on("post", "/elder/:token/stories", elderFirst, wavBody, (req) => {
    const m = elder(req);
    let questionId = null, parentId = null;
    if (req.query.question) questionId = db.get("SELECT id FROM questions WHERE id=? AND elder_id=?", String(req.query.question), m.id)?.id ?? null;
    if (req.query.reply) { const p = storyIn(m.family_id, String(req.query.reply)); parentId = p.parent_id ?? p.id; }
    return { id: addRecording(m, req.body, { questionId, parentId, key: uploadKey(req) }) };
  });
  on("post", "/elder/:token/heard/:story", (req) => { const m = elder(req); db.run("INSERT OR IGNORE INTO heard VALUES (?,?,?)", storyIn(m.family_id, req.params.story).id, m.id, now()); return { ok: true }; });
  on("delete", "/elder/:token/stories/:story", (req) => {
    const m = elder(req), s = storyIn(m.family_id, req.params.story);
    need(s.member_id === m.id, 403, "You can only delete your own stories.");
    const files = media.ofStory(s.id);
    db.run("DELETE FROM stories WHERE id=?", s.id);
    media.clean(files);
    return { ok: true };
  });
  // The elder reads a consent sentence aloud. That recording is both the proof and the voice sample.
  on("post", "/elder/:token/voice", elderFirst, wavBody, async (req) => {
    const m = elder(req);
    need(Buffer.isBuffer(req.body) && req.body.length, 400, "The recording was empty.");
    let w; try { w = parseWav(req.body); } catch { throw new Problem(400, "We couldn't read that recording."); }
    need(w.seconds >= 5 && w.seconds <= 60, 400, "Please read the whole sentence aloud.");
    askLimit(m);
    const said = await sarvam(() => ai.transcribe(req.body, m.lang));
    need(consentHeard(said.text, m.lang), 422, "We couldn't hear the whole sentence. Please read it once more.");
    need(db.get("SELECT 1 x FROM members WHERE id=? AND token=?", m.id, m.token), 404, "This link no longer works.");
    const old = m.consent_audio;
    db.run("UPDATE members SET consent_at=?, consent_audio=? WHERE id=?", now(), media.save(req.body, "wav"), m.id);
    media.clean([old]);
    return { ok: true };
  });
  on("delete", "/elder/:token/voice", async (req) => { await removeVoice(elder(req)); return { ok: true }; });
  on("get", "/elder/:token/media/:name", (req, res) => {
    const m = elder(req), n = req.params.name;
    const mine = db.get(`SELECT 1 x FROM questions WHERE elder_id=? AND audio=? UNION SELECT 1 FROM stories s LEFT JOIN renditions r ON r.story_id=s.id LEFT JOIN stories p ON p.id=s.parent_id
      WHERE (s.member_id=? OR p.member_id=?) AND (s.audio=? OR s.photo=? OR r.audio=?)`, m.id, n, m.id, m.id, n, n, n);
    need(mine, 404, "Not found.");
    sendMedia(res, n);
  });
  const consentHeard = config.consentHeard;

  api.use((req, res, next) => next(new Problem(404, "Not found.")));

  // ---------- web app ----------
  const dist = config.dist;
  if (dist && fs.existsSync(dist)) {
    app.use("/assets", express.static(path.join(dist, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
    app.use(express.static(dist, { index: false }));
    const page = fs.readFileSync(path.join(dist, "index.html"), "utf8").replaceAll("%PUBLIC_URL%", (config.publicUrl ?? "").replace(/\/$/, ""));
    app.get("/robots.txt", (req, res) => res.type("text/plain").send("User-agent: *\nDisallow: /e/\nDisallow: /f/\nDisallow: /join/\nDisallow: /listen/\nDisallow: /api/\n"));
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next(new Problem(404, "Not found."));
      if (/^\/(e|f|join|listen)\//.test(req.path)) res.set("X-Robots-Tag", "noindex, nofollow");
      res.set("Cache-Control", "no-cache").type("html").send(page);
    });
  }
  app.use((e, req, res, _next) => {
    const status = e.status ?? e.statusCode ?? 500;
    if (status >= 500 && !(e instanceof Problem)) console.error(e);
    const message = e instanceof Problem ? e.message : status === 413 ? "That file is too large." : status < 500 ? "That request didn't work." : "Something went wrong on our side. Try again.";
    if (!res.headersSent) res.status(status).json({ error: message });
  });

  // ---------- regular jobs ----------
  async function tidy() {
    const t = now();
    db.run("DELETE FROM sessions WHERE expires<?", t);
    db.run("DELETE FROM invites WHERE expires<?", t);
    db.run("DELETE FROM usage WHERE day<?", new Date(t - 40 * DAY).toISOString().slice(0, 10));
    for (const f of db.all("SELECT id FROM families WHERE demo=1 AND created<?", t - DAY)) {
      try {
        for (const m of db.all("SELECT * FROM members WHERE family_id=?", f.id)) await eraseVoice(m);
      } catch { continue; } // try again next hour
      const files = media.ofFamily(f.id);
      db.run("DELETE FROM families WHERE id=?", f.id);
      media.clean(files);
    }
    db.run("DELETE FROM users WHERE demo=1 AND created<?", t - DAY);
  }
  // A new question when an elder has had none for a week and none is waiting.
  async function weekly() {
    for (const e of db.all(`SELECT m.* FROM members m JOIN families f ON f.id=m.family_id WHERE m.role='elder' AND f.weekly=1 AND f.demo=0
        AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.elder_id=m.id AND (q.answered=0 AND q.source<>'follow-up' OR q.created>? AND q.source='weekly')) AND m.created<?`, now() - 7 * DAY, now() - 7 * DAY)) {
      const asked = new Set(db.all("SELECT original FROM questions WHERE elder_id=?", e.id).map((q) => q.original));
      const next = WEEKLY.find((w) => !asked.has(w));
      if (!next) continue;
      try {
        await pipeline.addQuestion({ elder: e, text: await ai.translateQuestion(next, e.lang, e.name), original: next, source: "weekly" });
        push.family(e.family_id, null, { title: `A new question for ${e.name}`, body: next, url: `/f/${e.family_id}` });
      } catch (err) { console.error("Weekly question failed:", err.statusCode ?? "", err.message?.slice(0, 200)); }
    }
  }
  return { app, tidy, weekly };
}
