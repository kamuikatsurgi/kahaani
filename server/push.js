import fs from "node:fs";
import * as webpush from "web-push";
import { now } from "./db.js";

export function createPush({ db, keyFile, contact }) {
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, JSON.stringify(webpush.generateVAPIDKeys()), { mode: 0o600 });
  const keys = JSON.parse(fs.readFileSync(keyFile));
  const vapidDetails = { subject: contact, ...keys };
  async function family(familyId, exceptMember, payload) {
    for (const p of db.all("SELECT p.* FROM push p JOIN members m ON m.id=p.member_id WHERE m.family_id=? AND m.id<>?", familyId, exceptMember ?? "")) {
      try { await webpush.sendNotification(JSON.parse(p.sub), JSON.stringify(payload), { vapidDetails, timeout: 10000 }); } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) db.run("DELETE FROM push WHERE endpoint=?", p.endpoint);
        else console.error("Notification failed:", e.statusCode ?? e.message);
      }
    }
  }
  return {
    publicKey: keys.publicKey, family,
    story(id) {
      const s = db.get("SELECT s.*, m.name teller FROM stories s JOIN members m ON m.id=s.member_id WHERE s.id=?", id);
      if (!s || now() - s.created > 36e5) return; // old stories being re-translated stay quiet
      family(s.family_id, s.member_id, { title: s.parent_id ? `${s.teller} replied` : `${s.teller} told a new story`, body: s.title, url: `/f/${s.family_id}/s/${s.parent_id ?? s.id}` });
    },
  };
}
