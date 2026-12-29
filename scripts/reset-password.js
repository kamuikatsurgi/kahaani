// Sets a new random password for someone who is locked out: node scripts/reset-password.js name@example.com
import path from "node:path";
import { randomBytes, scryptSync } from "node:crypto";
import { openDb } from "../server/db.js";
const db = openDb(path.join(process.env.DATA_DIR ?? path.join(import.meta.dirname, "../data"), "kahaani.db"));
const u = db.get("SELECT id FROM users WHERE email=?", String(process.argv[2] ?? "").toLowerCase());
if (!u) { console.error("No account uses that email."); process.exit(1); }
const pass = randomBytes(9).toString("base64url"), salt = randomBytes(16).toString("hex");
db.run("UPDATE users SET pass=? WHERE id=?", `${salt}:${scryptSync(pass, salt, 64).toString("hex")}`, u.id);
db.run("DELETE FROM sessions WHERE user_id=?", u.id);
console.log(`New password: ${pass}\nAsk them to change it in Settings.`);
