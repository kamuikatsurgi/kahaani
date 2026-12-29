import fs from "node:fs";
import path from "node:path";
import { wordMatch } from "./audio.js";

export const strings = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../web/src/elder-strings.json")));
// The spoken sentence must largely match the one shown on screen.
export const consentHeard = (said, lang) => wordMatch((strings[lang] ?? strings["en-IN"]).consentSentence, said) >= 0.6;
