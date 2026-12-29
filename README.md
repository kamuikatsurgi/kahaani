# Kahaani

**Your grandmother tells a story in her language. You hear it in yours, and your reply reaches her in hers.**

![Kahaani: your grandmother's stories, in a language you understand](docs/cover.png)

Built for the Sarvam Year-End Hackathon. Main track: **Call Family More**.

## Watch the demo

[![Demo video: Nani hears Asha's reply in Gujarati. Click to watch on YouTube](docs/demo-poster.png)](https://youtu.be/t_NAHw1tMgc)

**[Watch the two-minute demo on YouTube](https://youtu.be/t_NAHw1tMgc).** It shows the real app making live Sarvam calls, between English and Gujarati. The family is made up, all voices are computer-generated, and waiting time is cut.

| | |
|---|---|
| **What it is** | A complete web app: accounts, families, elder links, voice stories, translated replies, a searchable archive and a printable book |
| **Sarvam products** | Saaras, Sarvam 105B, Bulbul and voice cloning, all called from [`server/sarvam.js`](server/sarvam.js) |
| **Languages** | 11: Hindi, English, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu |
| **Check it without a key** | `npm ci && npm test && npm run build && SARVAM_API_KEY=unused npm start`, then choose **Try a sample family** |
| **For AI agents** | [`AGENTS.md`](AGENTS.md) maps each claim to its code and test, and lists what is unproven |

**Contents:** [The problem](#the-problem) · [How it works](#how-it-works) · [Review it in five minutes](#review-it-in-five-minutes) · [Features](#features) · [How it uses Sarvam](#how-it-uses-sarvam) · [Architecture](#architecture) · [When things go wrong](#when-things-go-wrong) · [Privacy and consent](#privacy-and-consent) · [What we measured](#what-we-measured) · [Limits](#limits) · [Run it](#run-it) · [Deploy](#deploy)

## The problem

In many Indian families, grandparents are most at home in Hindi, Tamil or Gujarati, while their grandchildren think in English. Calls shrink to "How are you? Have you eaten?", and the real stories never get told.

Kahaani doesn't have an AI call your family for you. It carries real voices between real people, and it keeps the original recordings.

## How it works

1. **You add an elder** and send them a private link, for example on WhatsApp.
2. **They open it.** There is no app, account or password: one question, read aloud in their language, and one large button. They press it and talk.
3. **You hear the story in your language**, in a copy of their voice if they have agreed to that. The original recording is always one tap away.
4. **You reply by voice.** They hear your reply in their language, and can answer it.
5. **The next question** picks up something from the story they just told.

| The elder's screen | A reply arrives in Hindi | The family's view |
|---|---|---|
| <img src="docs/elder-question.png" width="220" alt="Elder screen with a Hindi question, a play button and a large red record button"> | <img src="docs/elder-reply.png" width="220" alt="Elder screen showing Asha's reply in Hindi, with a play button and a record button"> | <img src="docs/family-story.png" width="420" alt="Story page with the English translation, the Hindi original, a word note and a voice reply"> |

The screenshots show test data with computer-generated voices.

## Review it in five minutes

You need Node 24 or later. These steps make **no Sarvam calls and need no key**.

```sh
git clone https://github.com/kamuikatsurgi/kahaani && cd kahaani
npm ci
npm test                              # 31 tests, with Sarvam replaced by a fake
npm run build
SARVAM_API_KEY=unused npm start       # http://localhost:3000
```

1. Choose **Try a sample family**. You get a private copy for a day, with no sign-up.
2. Open **The Soaked Sehra**. Play the translation, then the Hindi original.
3. Search the stories for `tractor`.
4. Under **People**, open Nani's private link to see what an elder sees.
5. Open **Family book** for the print view.

The sample stories were made with Sarvam in advance. The people are invented and their voices are computer-generated. Recording, replying and **Ask the archive** need a real key.

## Features

**For the elder**
- One thing on screen at a time, in their own language, with large text and buttons.
- Questions and replies are read aloud, so reading is optional.
- They can listen back, record again, or delete their own stories.
- An existing recording, such as a saved voice message, can be uploaded instead. Voice consent can only be recorded live in the app.
- A recording is saved on the phone when it stops. If sending fails, it is offered again and is sent automatically when the connection returns.

**For the family**
- Every story in each member's language, as text and audio, with notes on words that don't translate.
- Voice replies in both directions, and "heard" markers.
- Ask an elder a question in your language. They hear it in theirs.
- Correct a misheard name. Correcting the original translates it again; correcting a translation reads it aloud again.
- Photos, invites, and optional browser notifications.

**For keeping**
- Search in any of the family's languages, by words, people or places.
- **Ask the archive:** answers come only from the family's stories and link to the recordings behind them.
- **Family book:** print or save as PDF, with optional QR codes that play the original voice.
- Download everything as a zip.

<img src="docs/ask-archive.png" width="410" alt="Ask the archive, answering a question and linking to the recording"> <img src="docs/family-book.png" width="410" alt="Family book print view with the English translation and Hindi original">

## How it uses Sarvam

Without Sarvam there is no product: every step between one person's voice and the other's is a Sarvam call.

| Product | Function in [`server/sarvam.js`](server/sarvam.js) | Used for |
|---|---|---|
| **Saaras** `saaras:v4` | `transcribe`, `hearBack` | Writing down stories and detecting the language; hearing the consent sentence; checking cloned clips |
| **Sarvam 105B** `sarvam-105b-conversations` | `describe`, `translateStory`, `translateQuestion`, `answer` | Titles, people, places, first translations, follow-up questions, archive answers |
| **Sarvam 105B** `sarvam-105b` | `checkStory`, and the fallback in `ask` | Comparing each translation with the original; replies that fail validation twice; very long input |
| **Bulbul** `bulbul:v3` | `speak` | Reading questions, replies and translations aloud |
| **Voice cloning** | `speakAs` | Speaking a translation in the elder's own voice |

Some choices that shaped the result:

- **Fast first, careful second.** The conversations model translated our samples in about a second. The reasoning model took 17 to 21 seconds. So the family gets a quick version, then the reasoning model compares it with the original in the background. If the words change, the text and audio are replaced together.
- **Cloned speech is checked by listening to it.** Each clip is transcribed by Saaras and compared with its script. Below an 85% word match it is tried once more, then replaced with a standard Bulbul voice.
- **Replies are validated in code.** Wrong script, empty fields, missing text and malformed JSON are rejected, and the retry tells the model what was wrong.
- **JSON is requested in the prompt, not with `response_format`.** In our tests, a strict JSON schema made `sarvam-105b` skip reasoning and return blank or untranslated text.
- **Prompts carry family knowledge.** Respectful plurals for one person become "he" or "she" in English. The prompts give the exact spelling of titles such as Nana and Dada in each language, because the model sometimes swapped or misspelt them. A teller's "your Nana" is the teller's husband.

## Architecture

```mermaid
flowchart LR
  E["Elder's phone<br/>private link"] -- "WAV upload" --> A["Express API<br/>server/app.js"]
  F["Family browser<br/>account"] -- "WAV upload" --> A
  A --> D[("SQLite and<br/>media files")]
  A -- "story id" --> P["Pipeline<br/>server/pipeline.js"]
  P <--> D
  P --> S["server/sarvam.js"]
  S --> S1["Saaras"]
  S --> S2["Sarvam 105B"]
  S --> S3["Bulbul"]
  S --> S4["Voice cloning"]
  P -- "ready" --> N["Browser notification"]
```

What happens to one recording:

```mermaid
sequenceDiagram
  participant E as Elder
  participant K as Kahaani
  participant S as Sarvam
  participant F as Family
  E->>K: Recording, saved before anything else
  K->>S: Saaras: words and spoken language
  par Side by side
    K->>S: 105B: title, people, places, next question
  and For each family language
    K->>S: 105B Conversations: first translation
    K->>S: Voice cloning or Bulbul: audio
    K->>S: Saaras: check the cloned audio
  end
  K->>S: Bulbul: read the next question aloud
  K-->>F: Story is ready
  K->>S: 105B with reasoning: compare with the original
  K-->>F: Corrected words and audio, if anything was wrong
```

- **One process and one disk.** Express 5, Node's built-in SQLite, React 19 and Vite. There is no separate queue, cache or database server to run.
- **Every step saves its result.** A retry or restart carries on from there instead of paying Sarvam twice.
- **Long recordings** are cut at the quietest moment between 18 and 28 seconds, because one Saaras request takes up to 30 seconds. Up to four pieces are transcribed at a time.
- **All Sarvam calls live in one file**, so the rest of the app is tested without a network.

## When things go wrong

| Situation | What Kahaani does |
|---|---|
| The phone loses its connection, or the page closes before sending | Keeps the recording on the phone and offers it again |
| The same recording arrives twice | Keeps one copy, using a key made on the phone |
| A phone call interrupts the recording | Keeps what was said so far |
| The recording is silent | Refuses it. In testing, speech-to-text turned silence into words, which became an invented story |
| Someone speaks a different language from the one chosen | Detects it and stores the story in the language spoken |
| Sarvam is down, rate limited or out of credits | Keeps the recording, says why, and retries. Hourly retries stop after five failures |
| The server restarts in the middle of a story | Continues from the last saved step |
| A cloned voice adds or drops words | Falls back to a standard voice |
| Someone corrects a story while it is being checked | The person's words win |
| A story is deleted while it is being processed | Leaves no files behind |
| Someone joins with a new language | Finished stories stay readable while the new translations are made |
| Many people record at once | Daily limits per family, per demo and overall protect the credits |
| The disk is nearly full | Refuses new recordings before space runs out |

## Privacy and consent

- **Voice copying is opt-in.** The elder reads a consent sentence aloud, and the app checks that it heard it. That recording is the proof and the voice sample.
- **No reusable voice is created at Sarvam.** The sample is sent with each request instead.
- **Withdrawing consent** deletes the consent recording and every cloned clip. Those stories are read again in a standard voice.
- **AI audio is labelled** on the story page, for example "In Nani's own voice, copied by AI and translated from Hindi".
- **Families are separate.** Every request checks membership, including audio files. An outsider gets the same "not found" whether or not a family exists.
- **Public links are deliberate**, cover one story and can be turned off.
- **Deleting is real.** Deleting a story, person or family removes its files too.

Recordings are sent to Sarvam for processing, and the app's privacy page says so.

## What we measured

These are single runs on 29 December 2026 against live Sarvam, using computer-generated speech on a laptop. Treat them as indications, not benchmarks.

| Check | Result |
|---|---|
| 15-second Hindi story, from sending to playable in English in a cloned voice | 17 seconds |
| English voice reply, from sending to ready in Hindi | 6 seconds |
| Transcribing a 139-second Hindi recording | About 5 seconds, 97% word match |
| Spoken-language detection with the page set to Hindi | Correct for English, Tamil and Hindi, one clip each |
| Translation check, given a draft with a wrong year, wrong relative, wrong pronoun and missing sentence | All four fixed, in 49 seconds |
| Automated tests | 31 of 31 pass |

The background check also earns its place on ordinary drafts. On a 2,117-character Hindi text, the quick translation took 1.4 seconds and the check another 50. It kept 99% of the words and fixed real mistakes:

| Quick translation | After the check |
|---|---|
| "did not charge us children like him" | "did not charge children like us" |
| "mother scolded her thoroughly" (about a brother) | "mother scolded him thoroughly" |
| "Your grandfather came sitting on a tractor" | "Your Nana came sitting on a tractor" |

## Limits

- **Not yet tested:** real iPhones and Android phones, browser notifications on a real device, Google sign-in, and recordings longer than about 2 minutes. The app accepts up to 10 minutes.
- **Real voices will be harder** than the clean, computer-generated speech used in our tests.
- **Elder-screen text** in the nine languages other than English and Hindi was translated by Sarvam 105B and needs checking by speakers.
- **AI output can be wrong.** That is why the original recording stays beside every translation, and why the family can correct it.
- **An elder's link works like a key.** Anyone holding it can record as them. The person who started the family can replace it.
- **No password reset by email.** Whoever runs the server can set a new password with `node scripts/reset-password.js name@example.com`.
- **One instance only.** The queue lives inside the process, so the app doesn't scale across several servers.
- **An elder needs a phone with a browser.** Ordinary phone calls aren't supported.

## Run it

You need Node 24 or later and a Sarvam API key.

```sh
npm install
cp .env.example .env    # add your key
npm run hello           # optional: one small Sarvam call to test the key
npm run build
npm start               # http://localhost:3000
```

Browsers allow the microphone only on `localhost` or over `https`, so testing on a phone needs an https address.

| Variable | Needed | Purpose |
|---|---|---|
| `SARVAM_API_KEY` | Yes | Your Sarvam key. Used only by the server |
| `PUBLIC_URL` | In production | The https address. Filled in automatically on Render and Railway |
| `TRUST_PROXY` | Behind a proxy | How many proxies sit in front, usually `1` |
| `GOOGLE_CLIENT_ID` | No | Turns on Google sign-in |
| `DAILY_MINUTES` | No | Minutes of audio accepted per day in total. Default 180 |
| `DEMO_MINUTES` | No | Minutes per day for all sample families together. Default 20 |
| `DATA_DIR`, `PORT` | No | Where data is stored, and the port. Defaults `./data` and `3000` |

## Deploy

The app is one container plus a disk. Everything it stores is under `/data`.

- **Render:** New > Blueprint, pick this repo and paste your Sarvam key. [`render.yaml`](render.yaml) sets up the disk.
- **Railway:** deploy the repo, add a volume at `/data`, and set `SARVAM_API_KEY` and `TRUST_PROXY=1`.
- **Anywhere else:**

```sh
docker build -t kahaani .
docker run -p 3000:3000 -v kahaani:/data -e SARVAM_API_KEY=... -e TRUST_PROXY=1 -e PUBLIC_URL=https://your-domain kahaani
```

Run a single instance behind https, and back up `/data`. The container has a health check at `/api/health` and doesn't run the app as root.
