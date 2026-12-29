import { DatabaseSync } from "node:sqlite";
import { randomBytes, createHash } from "node:crypto";

export const newId = () => randomBytes(9).toString("base64url");
export const newToken = () => randomBytes(24).toString("base64url");
export const hash = (t) => createHash("sha256").update(t).digest("hex");
export const now = () => Date.now();

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT NOT NULL, pass TEXT, google_sub TEXT UNIQUE, demo INTEGER DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS families (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, demo INTEGER DEFAULT 0, weekly INTEGER DEFAULT 1, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families ON DELETE CASCADE,
      user_id TEXT REFERENCES users ON DELETE SET NULL, name TEXT NOT NULL, lang TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner','member','elder')), gender TEXT NOT NULL DEFAULT 'female',
      token TEXT UNIQUE, consent_audio TEXT, consent_at INTEGER, voice_id TEXT, created INTEGER NOT NULL,
      UNIQUE (family_id, user_id));
    CREATE TABLE IF NOT EXISTS invites (
      token TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families ON DELETE CASCADE,
      elder_id TEXT NOT NULL REFERENCES members ON DELETE CASCADE, asked_by TEXT REFERENCES members ON DELETE SET NULL,
      source TEXT NOT NULL, original TEXT, text TEXT NOT NULL, audio TEXT, answered INTEGER DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS stories (
      id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families ON DELETE CASCADE,
      member_id TEXT NOT NULL REFERENCES members ON DELETE CASCADE, parent_id TEXT REFERENCES stories ON DELETE CASCADE,
      question_id TEXT REFERENCES questions ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'processing', step TEXT, error TEXT,
      lang TEXT NOT NULL, audio TEXT NOT NULL, seconds REAL NOT NULL, transcript TEXT, title TEXT,
      people TEXT DEFAULT '[]', places TEXT DEFAULT '[]', year TEXT DEFAULT '', next_question TEXT, next_question_en TEXT,
      photo TEXT, share TEXT UNIQUE, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS stories_family ON stories (family_id, created);
    CREATE TABLE IF NOT EXISTS renditions (
      story_id TEXT NOT NULL REFERENCES stories ON DELETE CASCADE, lang TEXT NOT NULL,
      title TEXT NOT NULL, text TEXT NOT NULL, notes TEXT DEFAULT '[]', audio TEXT, voice TEXT, PRIMARY KEY (story_id, lang));
    CREATE TABLE IF NOT EXISTS heard (
      story_id TEXT NOT NULL REFERENCES stories ON DELETE CASCADE, member_id TEXT NOT NULL REFERENCES members ON DELETE CASCADE,
      at INTEGER NOT NULL, PRIMARY KEY (story_id, member_id));
    CREATE TABLE IF NOT EXISTS push (
      endpoint TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members ON DELETE CASCADE, sub TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS usage (
      scope TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, n REAL NOT NULL DEFAULT 0, PRIMARY KEY (scope, day, kind));
  `);
  // Later changes to the schema. user_version records how many have run.
  const changes = [
    "ALTER TABLE stories ADD COLUMN client_key TEXT; CREATE UNIQUE INDEX stories_key ON stories (member_id, client_key); ALTER TABLE stories ADD COLUMN asked INTEGER DEFAULT 0; ALTER TABLE stories ADD COLUMN tries INTEGER DEFAULT 0;",
    // The unchecked first translation, kept until the careful check is done.
    "ALTER TABLE renditions ADD COLUMN draft TEXT;",
  ];
  const { user_version: done } = db.prepare("PRAGMA user_version").get();
  for (let i = done; i < changes.length; i++) db.exec(`BEGIN; ${changes[i]} PRAGMA user_version = ${i + 1}; COMMIT;`);
  const cache = new Map();
  const st = (sql) => cache.get(sql) ?? (cache.set(sql, db.prepare(sql)), cache.get(sql));
  return {
    raw: db,
    get: (sql, ...a) => st(sql).get(...a),
    all: (sql, ...a) => st(sql).all(...a),
    run: (sql, ...a) => st(sql).run(...a),
    insert(table, row) {
      const k = Object.keys(row);
      return st(`INSERT INTO ${table} (${k.join(",")}) VALUES (${k.map(() => "?").join(",")})`).run(...Object.values(row));
    },
    tx(fn) {
      db.exec("BEGIN");
      try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    close: () => db.close(),
  };
}
