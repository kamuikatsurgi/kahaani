// Fills in elder-mode text for languages that don't have it yet, using Sarvam 105B.
// Machine-made: have a speaker read each language before relying on it.
import fs from "node:fs";
import { SarvamAIClient } from "sarvamai";
import { inScript } from "../server/sarvam.js";
import { LANGUAGES } from "../server/languages.js";
const file = "web/src/elder-strings.json";
const all = JSON.parse(fs.readFileSync(file)), en = all["en-IN"], every = Object.keys(en);
const client = new SarvamAIClient({ apiSubscriptionKey: process.env.SARVAM_API_KEY });
await Promise.all(Object.keys(LANGUAGES).map(async (l) => {
  const keys = every.filter((k) => !all[l]?.[k]);
  if (!keys.length) return;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await client.chat.completions({
        model: "sarvam-105b", temperature: 0.2, max_tokens: 8000,
        messages: [
          { role: "system", content: `Translate the values of this JSON into ${LANGUAGES[l].name}, native script. It is the interface of an app where an elderly person records stories for their family. Use short, warm, everyday spoken words and the respectful form of address. "Press" means tapping a button on a phone. Keep {name} exactly as it is. consentSentence is read aloud in the first person; avoid words that depend on the speaker's gender. Reply with only the translated JSON object, with the same keys.` },
          { role: "user", content: JSON.stringify(Object.fromEntries(keys.map((k) => [k, en[k]]))) }],
      });
      const c = r.choices[0].message.content, t = JSON.parse(c.slice(c.indexOf("{"), c.lastIndexOf("}") + 1));
      const bad = keys.filter((k) => !t[k]?.trim() || !inScript(t[k].replace("{name}", ""), l) || en[k].includes("{name}") !== t[k].includes("{name}"));
      if (bad.length) throw new Error(`bad: ${bad}`);
      all[l] = Object.fromEntries(every.map((k) => [k, all[l]?.[k] ?? t[k]])); console.log("ok", l); return;
    } catch (e) { console.log("retry", l, e.statusCode ?? "", e.message.slice(0, 120)); }
  }
}));
fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.keys(LANGUAGES).filter((l) => all[l]).map((l) => [l, all[l]])), null, 2) + "\n");
