import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { openDb } from "../server/db.js"; import { createMedia } from "../server/media.js"; import { createPipeline } from "../server/pipeline.js"; import { createApp } from "../server/app.js"; import { createDemo } from "../server/demo.js"; import { makeWav } from "../server/audio.js"; import { consentHeard, strings } from "../server/consent.js";

export const wav = (s = 2) => makeWav(Buffer.alloc(Math.floor(s * 16000) * 2, 1), 16000);
export function fakeAi(over = {}) {
  const calls = []; const log = (n, f) => async (...a) => { calls.push(n); return f(...a); };
  return { calls,
    transcribe: log("transcribe", async (w, lang) => ({ text: "एक कहानी आम के पेड़ की", lang })), describe: log("describe", async () => ({ title: "आम", people: ["Ramesh"], places: ["Lucknow"], year: "1968", next_question: "फिर क्या हुआ?" })),
    translateStory: log("translateStory", async (t, f, to) => ({ title: `Mango ${to}`, text: "A story about the mango tree.", notes: [], parts: [{ original: t, draft: {} }] })), checkStory: log("checkStory", async () => ({ title: "Mango", text: "A story about the mango tree.", notes: [] })), translateQuestion: log("translateQuestion", async (q) => q),
    answer: log("answer", async (q, st) => ({ found: true, answer: "Yes.", story_ids: [st[0].id, "not-a-real-id"] })), speak: log("speak", async () => wav(1)), clonePieces: (t) => [t],
    speakAs: log("speakAs", async () => wav(1)), hearBack: log("hearBack", async () => "A story about the mango tree"), deleteVoice: log("deleteVoice", async () => {}), ...over };
}
export async function setup({ ai = fakeAi(), limits, dir = fs.mkdtempSync(path.join(os.tmpdir(), "kahaani-")) } = {}) {
  const db = openDb(path.join(dir, "t.db")), media = createMedia(path.join(dir, "media"), db), notified = [], quiet = { warn() {}, error() {} };
  const pipeline = createPipeline({ db, ai, media, notify: (id) => notified.push(id), log: quiet }), demo = createDemo({ db, media, seedDir: path.join(import.meta.dirname, "../seed") });
  const { app, tidy, weekly } = createApp({ db, ai, media, pipeline, demo, push: { publicKey: "k", family() {} }, config: { consentHeard, limits } });
  const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const client = () => { let cookie = ""; return async (method, p, body, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    const r = await fetch(`${url}/api${p}`, { method, headers: { cookie, ...(body && { "content-type": raw ? (body[0] === 0xff ? "image/jpeg" : "audio/wav") : "application/json" }), ...headers }, body: raw ? body : body && JSON.stringify(body) });
    const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0];
    const type = r.headers.get("content-type") ?? ""; return { status: r.status, body: type.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()) }; }; };
  let n = 0;
  const person = async (name = "Asha") => { const c = client(); await c("POST", "/signup", { name, email: `p${++n}@example.com`, password: "long enough" }); return c; };
  const family = async (c) => { const id = (await c("POST", "/families", { name: "Fam", lang: "en-IN" })).body.id, e = (await c("POST", `/families/${id}/elders`, { name: "Nani", lang: "hi-IN" })).body; return { id, elder: e.id, token: e.link.slice(3) }; };
  const files = () => fs.readdirSync(path.join(dir, "media")).filter((f) => !f.startsWith("seed-"));
  return { db, media, ai, pipeline, notified, client, person, family, files, tidy, weekly, dir, consent: strings["hi-IN"].consentSentence, close: () => { server.close(); server.closeAllConnections(); db.close(); } };
}
