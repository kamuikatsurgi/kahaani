import fs from "node:fs";
import path from "node:path";
import { openDb } from "./db.js";
import { createSarvam } from "./sarvam.js";
import { createMedia } from "./media.js";
import { createPipeline } from "./pipeline.js";
import { createPush } from "./push.js";
import { createDemo } from "./demo.js";
import { createApp } from "./app.js";
import { consentHeard } from "./consent.js";

const env = process.env;
if (!env.SARVAM_API_KEY) { console.error("Set SARVAM_API_KEY in .env"); process.exit(1); }
if (env.RENDER_EXTERNAL_URL || env.RAILWAY_PUBLIC_DOMAIN) env.PUBLIC_URL ??= env.RENDER_EXTERNAL_URL ?? `https://${env.RAILWAY_PUBLIC_DOMAIN}`;
const root = path.resolve(import.meta.dirname, "..");
const data = path.resolve(env.DATA_DIR ?? path.join(root, "data"));
fs.mkdirSync(data, { recursive: true, mode: 0o700 });

const db = openDb(path.join(data, "kahaani.db"));
const media = createMedia(path.join(data, "media"), db);
const ai = createSarvam(env.SARVAM_API_KEY);
const push = createPush({ db, keyFile: path.join(data, "push-keys.json"), contact: env.PUBLIC_URL?.startsWith("https://") ? env.PUBLIC_URL : "https://example.com" });
const pipeline = createPipeline({ db, ai, media, notify: push.story });
const demo = createDemo({ db, media, seedDir: path.join(root, "seed") });
const { app, tidy, weekly } = createApp({
  db, ai, media, pipeline, demo, push,
  config: {
    publicUrl: env.PUBLIC_URL, limits: Object.fromEntries(Object.entries({ totalMinutes: env.DAILY_MINUTES, demoMinutesTotal: env.DEMO_MINUTES }).filter(([, v]) => v).map(([k, v]) => [k, Number(v)])),
    googleClientId: env.GOOGLE_CLIENT_ID, secure: env.NODE_ENV === "production", trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) : 0, dist: path.join(root, "dist"), consentHeard },
});

const port = Number(env.PORT ?? 3000);
const server = app.listen(port, () => console.log(`Kahaani is running at http://localhost:${port}`));
pipeline.sweep();
const jobs = async () => { try { await tidy(); await weekly(); pipeline.retryFailed(); pipeline.sweep(); } catch (e) { console.error("Regular jobs failed:", e); } };
jobs();
const timer = setInterval(jobs, 36e5);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { clearInterval(timer); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
