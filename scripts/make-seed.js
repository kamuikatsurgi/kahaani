// Builds the sample family used by the demo. The people are invented and every
// voice is computer-generated. Needs macOS (afconvert) to compress the audio.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createSarvam } from "../server/sarvam.js";
import { parseWav } from "../server/audio.js";
const ai = createSarvam(process.env.SARVAM_API_KEY);
const langs = ["en-IN", "hi-IN", "ta-IN"];
const members = [
  { key: "nani", name: "Nani", lang: "hi-IN", role: "elder", gender: "female" },
  { key: "thatha", name: "Thatha", lang: "ta-IN", role: "elder", gender: "male" },
  { key: "you", name: "You", lang: "en-IN", role: "owner", gender: "female", you: true },
];
const src = [
  { key: "s1", member: "nani", daysAgo: 24, q: "What was summer like when you were small?", text: "जब मैं छोटी थी, हमारे आँगन में एक बड़ा आम का पेड़ था। गर्मियों में हम सब भाई-बहन उसके नीचे चारपाई डालकर सोते थे। एक रात मेरे भाई रमेश ने चुपके से सारे आम तोड़ लिए। सुबह माँ ने उसे खूब डाँटा, और फिर उन्हीं कच्चे आमों का अचार बना दिया। वैसा अचार मैंने फिर कभी नहीं खाया।" },
  { key: "s2", member: "thatha", daysAgo: 17, q: "How did you get to school?", text: "கும்பகோணத்தில் எங்கள் பள்ளி ஆற்றுக்கு அக்கரையில் இருந்தது. மழைக்காலத்தில் படகோட்டி முருகன் எங்களைப் போன்ற குழந்தைகளிடம் காசு வாங்க மாட்டார். அதற்குப் பதிலாக, ஒவ்வொருவரும் அவருக்கு ஒரு எழுத்தைச் சொல்லிக் கொடுக்க வேண்டும் என்பார். நான் ஐந்தாம் வகுப்பை முடிப்பதற்குள், முருகன் படகில் இருந்த எல்லோருக்கும் செய்தித்தாளைச் சத்தமாக வாசித்துக் காட்டினார்." },
  { key: "s3", member: "nani", daysAgo: 10, q: "What do you remember about your wedding day?", text: "मेरी शादी 1968 में लखनऊ में हुई थी। उस दिन इतनी तेज़ बारिश हुई कि बारात तीन घंटे देर से पहुँची। तुम्हारे नाना ट्रैक्टर पर बैठकर आए, सेहरा पूरा भीगा हुआ था। सब घबरा रहे थे, पर मैं उन्हें देखकर हँसती ही रह गई। बस, उसी पल मेरा सारा डर निकल गया।" },
  { key: "s4", member: "thatha", daysAgo: 4, q: "What was your first salary spent on?", text: "என் முதல் சம்பளம் தொண்ணூறு ரூபாய், திருச்சி ரயில்வே அலுவலகத்தில். என் அம்மாவுக்கு ஒரு பட்டுப் புடவை வாங்கி, இரவு ரயிலில் வழி முழுக்க மடியில் வைத்துக்கொண்டு வீட்டுக்கு எடுத்து வந்தேன். பணத்தை வீணாக்கியதற்கு அவர் என்னைத் திட்டினார். ஆனால் வாழ்நாள் முடியும் வரை ஒவ்வொரு பொங்கலுக்கும் அந்தப் புடவையைத்தான் கட்டினார்." },
];
fs.mkdirSync("seed", { recursive: true });
async function sound(name, text, lang, gender) {
  const wav = await ai.speak(text, lang, gender);
  fs.writeFileSync(`seed/${name}.wav`, wav);
  execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "48000", `seed/${name}.wav`, `seed/${name}.m4a`]);
  fs.rmSync(`seed/${name}.wav`);
  return { audio: `${name}.m4a`, seconds: parseWav(wav).seconds };
}
async function build({ key, member, daysAgo, text, parent, question }) {
  const m = members.find((x) => x.key === member);
  const [d, own, ...renditions] = await Promise.all([
    ai.describe(text, m.lang, m.name), sound(`${key}-${m.lang}`, text, m.lang, m.gender),
    ...langs.filter((l) => l !== m.lang).map(async (l) => {
      const t = await ai.translateStory(text, m.lang, l, m.name, m.gender);
      return { lang: l, ...t, audio: (await sound(`${key}-${l}`, t.text, l, m.gender)).audio, voice: "standard" };
    })]);
  console.log("ok", key, d.title);
  return { next: d.next_question, nextEn: d.next_question_en, story: { key, member, daysAgo, parent, question, lang: m.lang, ...own, transcript: text, title: d.title, people: d.people, places: d.places, year: d.year, renditions } };
}
const questions = [], built = await Promise.all(src.map(async (s) => {
  const lang = members.find((m) => m.key === s.member).lang;
  questions.push({ key: `q-${s.key}`, elder: s.member, source: "family", original: s.q, text: await ai.translateQuestion(s.q, lang), answered: true, daysAgo: s.daysAgo });
  return build({ ...s, question: `q-${s.key}` });
}));
const reply = await build({ key: "r1", member: "you", daysAgo: 9, parent: "s3", text: "Nani, I laughed so much at Nana arriving on a tractor! Did anyone take a photo of him in that wet sehra? I want to see it when I come home." });
for (const [i, elder] of [[2, "nani"], [3, "thatha"]]) {
  const e = members.find((m) => m.key === elder);
  if (!built[i].next) continue;
  questions.push({ key: `next-${elder}`, elder, source: "follow-up", text: built[i].next, original: built[i].nextEn, audio: (await sound(`next-${elder}`, built[i].next, e.lang, "female")).audio, daysAgo: 1 });
}
fs.writeFileSync("seed/seed.json", JSON.stringify({ family: "Sample family", members, questions, stories: [...built.map((b) => b.story), reply.story] }, null, 1));
