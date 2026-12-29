import fs from "node:fs";
import path from "node:path";
import { newToken } from "./db.js";

// Recordings and photos on disk. Demo families share the sample files, so a
// file is only removed once no row points to it.
export function createMedia(dir, db) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const full = (name) => {
    if (!/^[\w-]+\.(wav|m4a|jpg)$/.test(name)) throw new Error("Bad media name");
    return path.join(dir, name);
  };
  const inUse = (n) => db.get(`SELECT 1 x FROM stories WHERE audio=? OR photo=? UNION SELECT 1 FROM renditions WHERE audio=?
    UNION SELECT 1 FROM questions WHERE audio=? UNION SELECT 1 FROM members WHERE consent_audio=? LIMIT 1`, n, n, n, n, n);
  return {
    full,
    save(buf, ext) {
      const name = `${newToken()}.${ext}`;
      fs.writeFileSync(full(name) + ".tmp", buf, { mode: 0o600 });
      fs.renameSync(full(name) + ".tmp", full(name));
      return name;
    },
    // Leave room for the database and for stories already being processed.
    full_disk: () => { const s = fs.statfsSync(dir); return s.bavail * s.bsize < 300e6; },
    size: (name) => fs.statSync(full(name)).size,
    read: (name) => fs.readFileSync(full(name)),
    clean(names) { for (const n of new Set(names)) if (n && !inUse(n)) fs.rmSync(full(n), { force: true }); },
    ofStory: (id) => db.all(`WITH RECURSIVE t(id) AS (SELECT ? UNION SELECT s.id FROM stories s JOIN t ON s.parent_id=t.id)
      SELECT audio n FROM stories WHERE id IN t UNION SELECT photo FROM stories WHERE id IN t UNION SELECT audio FROM renditions WHERE story_id IN t`, id).map((r) => r.n).filter(Boolean),
    ofFamily: (id) => db.all(`SELECT audio n FROM stories WHERE family_id=? UNION SELECT photo FROM stories WHERE family_id=?
      UNION SELECT r.audio FROM renditions r JOIN stories s ON s.id=r.story_id WHERE s.family_id=?
      UNION SELECT audio FROM questions WHERE family_id=? UNION SELECT consent_audio FROM members WHERE family_id=?`, id, id, id, id, id).map((r) => r.n).filter(Boolean),
  };
}
