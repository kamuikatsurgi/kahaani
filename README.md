# Kahaani

**Your grandmother tells a story in her language. You hear it in yours, and your reply reaches her in hers.**

Built for the Sarvam Year-End Hackathon, in the Call Family More track.

Many families no longer share a first language. Kahaani gives an elder a private link that opens to one large button and a question read aloud. They talk. Everyone in the family hears the story in their own language, replies by voice, and the elder hears that reply in theirs. The stories become an archive you can search, question and print.

## Try it

Choose **Try a sample family** on the home page. You get your own copy for a day, with no sign-up. The people are invented and their voices are computer-generated.

## What it does

- **Elder mode:** no app, account or password. Interface text in 11 languages. A recording that fails to send is kept on the phone and offered again.
- **Every family language:** each story is transcribed, translated and voiced for each language in the family. The spoken language is detected, so an elder can switch. The original is always one tap away.
- **Fast, then careful:** a first translation is ready in seconds. A reasoning model then compares it with the original and fixes mistakes, and anyone in the family can correct a misheard word.
- **Their own voice, with consent:** an elder can read a consent sentence aloud to have translations spoken in a copy of their voice. Every cloned clip is transcribed again and compared with its script. If it doesn't match, a standard voice is used.
- **A two-way conversation:** voice replies, questions from the family, and follow-up questions based on the last story.
- **Archive:** search in any family language, photos, people and places, and answers that link to the recordings they came from.
- **Family book:** print or save as PDF, with optional codes that play the original voice.
- **Control:** delete a story, a voice, a person or a family. Download everything as a zip.

## How it uses Sarvam

| Product | Where in `server/sarvam.js` | Used for |
|---|---|---|
| Saaras v4 | `transcribe`, `hearBack` | Transcribing stories, checking spoken consent, checking cloned clips |
| Sarvam 105B Conversations | `describe`, `translateStory`, `translateQuestion`, `answer` | Titles, people and places, first translations, follow-up questions, archive answers |
| Sarvam 105B | `checkStory`, and any reply that fails validation | Checking each translation against the original |
| Bulbul v3 | `speak` | Questions, replies and translations read aloud |
| Voice cloning | `speakAs` | Translations in the elder's own voice, using the consent recording as the sample. No voice copy is saved at Sarvam |

Recordings are split at quiet moments into pieces under 30 seconds and transcribed side by side. Every step saves its result, so a retry or restart doesn't pay for finished work twice.

## Run it

You need Node 24 or later and a Sarvam API key.

```sh
npm install
cp .env.example .env    # add your key
npm run build
npm start               # http://localhost:3000
npm test
```

Browsers allow the microphone only on `localhost` or over `https`, so testing on a phone needs an https address.

## Deploy

The app is one container plus a disk. Everything it stores is under `/data`.

**Render:** New > Blueprint, pick this repo (`render.yaml` sets up the disk), and paste your Sarvam key. **Railway:** deploy the repo, add a volume at `/data`, and set `SARVAM_API_KEY` and `TRUST_PROXY=1`.

Anywhere else:

```sh
docker build -t kahaani .
docker run -p 3000:3000 -v kahaani:/data -e SARVAM_API_KEY=... -e TRUST_PROXY=1 -e PUBLIC_URL=https://your-domain kahaani
```

Run a single instance behind https, and back up `/data`. `DAILY_MINUTES` (180) and `DEMO_MINUTES` (20) cap how much audio is processed each day, to protect your credits.

## Good to know

- Transcripts, translations and answers are made by AI and can be wrong. That is why the original recording is always kept beside them.
- Elder-mode text in languages other than English and Hindi was translated by Sarvam 105B and still needs checking by speakers.
- Whoever holds an elder's private link can record as them. The person who started the family can replace the link.
- There is no password reset by email. Whoever runs the server can set a new password with `node scripts/reset-password.js name@example.com`.
- `scripts/make-seed.js` rebuilds the sample family (macOS only).
