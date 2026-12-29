# AGENTS.md

Guide for AI agents that review, run or change this repository. [`README.md`](README.md) covers the product. This file covers evidence, structure and rules.

Everything here is a claim you can check. Where something is unproven, it says so.

## Summary

- **Product:** Kahaani, a web app that carries voice stories between family members who don't share a first language.
- **Hackathon:** Sarvam Year-End Hackathon, main track Call Family More.
- **Sarvam products called:** Saaras (`saaras:v4`), Sarvam 105B (`sarvam-105b-conversations` and `sarvam-105b`), Bulbul (`bulbul:v3`), and voice cloning.
- **Stack:** Node 24+, Express 5, `node:sqlite`, React 19, Vite. JavaScript with ES modules. No TypeScript or linter.
- **State:** the full loop works locally and in Docker against live Sarvam. See [Unproven or missing](#unproven-or-missing).

## Verify without a Sarvam key

```sh
npm ci
npm test                                         # expect: 31 pass, 0 fail
npm run build                                    # writes dist/
SARVAM_API_KEY=unused PORT=3000 npm start        # stays running; use another shell below
```

`npm test` uses temporary folders and a fake Sarvam client, so it makes no network calls to Sarvam and costs nothing. With `SARVAM_API_KEY=unused`, the sample family works in full for reading, listening and searching. Recording, asking, adding an elder's first question and text corrections call Sarvam, so they fail or stay unfinished.

```sh
B=http://localhost:3000
curl -s $B/api/health                                                    # {"ok":true}
curl -s -c jar -X POST -H 'content-type: application/json' -d '{}' $B/api/demo   # {"family":"<id>"}
curl -s -b jar $B/api/families/<id>/stories                              # 4 stories, with replies counted
curl -s -b jar "$B/api/families/<id>/stories?q=tractor"                  # 1 story
curl -s -o /dev/null -w '%{http_code}\n' $B/api/families/<id>            # 401 without the cookie
```

## Verify with a key

This spends Sarvam credits. Put the key in `.env`, never in code, logs or a commit.

```sh
npm run hello     # one short chat call
npm start         # then record from a browser on localhost
```

## Claims and evidence

### Sarvam use

| Claim | Code | Test in `test/` |
|---|---|---|
| All Sarvam calls are in one module | `server/sarvam.js` (`hello.js` and `scripts/` are developer tools) | Every other test runs on the fake in `helpers.js` |
| The spoken language is detected, not assumed | `transcribe` in `server/sarvam.js` | "a story told in another language is stored in that language" |
| Long audio is cut at quiet moments, under 30 s | `splitWav` in `server/audio.js` | "long recordings split under 30 s without losing audio" |
| Model replies are validated and retried with the reason | `ask` in `server/sarvam.js` | "script check" covers the script test. The retry itself has only been run live |
| A quick translation is followed by a careful check | `translateStory`, `checkStory`; `check` in `server/pipeline.js` | "the careful check fixes wrong words with new audio, leaves good ones, and never overrides the family" |
| Cloned clips are transcribed and compared | `voice` in `server/pipeline.js`, `wordMatch` in `server/audio.js` | "a cloned clip with wrong words falls back to a standard voice", "word match catches invented words" |
| Family titles have one spelling per language | `titles` in `server/languages.js`, used by the prompts in `server/sarvam.js` | "family titles have one spelling in every language's own script" |
| Archive answers cite only real stories from that family | `/ask` in `server/app.js` | "search, ask, share, book and photos" |

### Reliability

| Claim | Code | Test in `test/` |
|---|---|---|
| A failure never loses the recording, and finished steps aren't repeated | `process`, `render` in `server/pipeline.js` | "a failure keeps the recording, and retry does not repeat finished work" |
| A restart resumes unfinished stories | `sweep` | "a restart resumes unfinished stories" |
| Passing failures are retried, up to five times | `retryFailed`, `sweep` | "temporary failures are retried later, and give up after five tries" |
| A repeated upload is stored once | `addRecording` in `server/app.js`, unique index `stories_key` | "the same recording sent twice is kept once" |
| Silence is refused | `isSilent` in `server/audio.js`, and again in `web/src/recorder.js` | "silence is refused instead of becoming an invented story" |
| A new language never hides finished stories | `process`, `sweep` | "a new language never hides finished stories, and a failed extra language is tried again" |
| Corrections retranslate or re-read as needed | `PATCH …/stories/:story` | "corrections: the original is translated again, a translation is only re-read" |
| Deleting during processing leaves nothing | `render`, `media.clean` | "deleting a story while it is processing leaves nothing behind" |
| Unsent recordings survive on the phone | `keep`, `kept`, `forget` in `web/src/recorder.js`; `Record` in `web/src/elder.jsx` | None: browser code has no automated tests |

### Privacy and security

| Claim | Code | Test in `test/` |
|---|---|---|
| Families can't reach each other's data or audio | `member`, `storyIn` and the media routes in `server/app.js` | "one family can never reach another's data" |
| Voice copying needs spoken consent, and withdrawal removes every clip | `POST` and `DELETE /elder/:token/voice`, `removeVoice` | "own voice needs spoken consent, is checked, and withdrawal removes every trace" |
| Consent is checked again after each wait on Sarvam | `render`, `check` in `server/pipeline.js` | Not tested on its own |
| Deleting a family removes all its files | `media.ofFamily`, `media.clean` | "export is a valid zip and deleting a family removes all files" |
| Links and invites can be replaced or revoked | `/new-link`, `/invites` | "roles, invites and replaced links" |
| Cross-site writes and password guessing are limited | Origin check, `throttle` | "sign-in, throttling and cross-site requests" |
| Uploads are authorised before the body is read | `memberFirst`, `elderFirst` | "strangers can't upload anything" |
| Daily limits protect credits | `addRecording`, `askLimit` | "daily total protects credits", "demo copies are separate, limited and expire" |

Also in `server/app.js`: a Content Security Policy, `HttpOnly` and `SameSite=Lax` cookies (`Secure` in production), scrypt password hashes, and session and invite tokens stored only as SHA-256 hashes. Elder and public listening tokens are 192-bit random values stored in plain text, because the family must be able to copy the links again.

## Observed against live Sarvam

Single runs on 2026-12-29 with computer-generated speech. No recordings or logs of these runs are in the repository, so treat them as the author's report.

| Run | Result |
|---|---|
| Browser loop in Chrome: consent, 15 s Hindi story, Ask, English reply, elder's view | Completed. Story ready 17 s after sending, reply 6 s |
| 139 s Hindi recording | Transcribed in about 5 s, word match 0.97 |
| [Demo video](https://youtu.be/t_NAHw1tMgc): question, story, reply, Ask and book, between English and Gujarati | Filmed from the running app. Story ready 6 s after sending. The background check finished on the story and the reply. Waiting time is cut, and the family and voices are artificial |
| Language detection on a page set to Hindi | English, Tamil and Hindi each correct, one clip each |
| `checkStory` on a draft with four planted errors | All four corrected, 49 s |
| Docker image | Health check, sample family, non-root user and restart with the same disk all worked |

On a 2,117-character Hindi text, `translateStory` took 1.4 s and `checkStory` another 50 s. The check kept 99% of the words and fixed these unplanted mistakes:

| Quick translation | After the check |
|---|---|
| "did not charge us children like him" | "did not charge children like us" |
| "mother scolded her thoroughly" (about a brother) | "mother scolded him thoroughly" |
| "Your grandfather came sitting on a tractor" | "Your Nana came sitting on a tractor" |

## Unproven or missing

- Real iPhone and Android devices, and real elders' voices.
- Push notifications on a real device, Google sign-in, `scripts/reset-password.js`, and `render.yaml` on Render itself.
- Recordings longer than about 2 minutes. The limit is 10.
- Elder-screen text in nine languages, which was machine-translated. English and Hindi were not.
- Automated browser tests, email password reset, ordinary phone calls, and running more than one instance.

## Map

| Path | What it holds |
|---|---|
| `server/index.js` | Start-up, environment, hourly jobs, shutdown |
| `server/app.js` | All HTTP routes, permissions, limits, security headers, `tidy` and `weekly` jobs |
| `server/pipeline.js` | Turns a recording into a story: queue, retries, voices, background check |
| `server/sarvam.js` | Every runtime Sarvam call, the prompts and reply validation |
| `server/audio.js` | WAV parsing, splitting, joining, silence, text splitting, `wordMatch` |
| `server/db.js` | Schema, migrations and small query helpers |
| `server/media.js` | Audio and photo files; deletes a file only when no row uses it |
| `server/demo.js`, `seed/` | The sample family and its ready-made audio |
| `server/languages.js` | The 11 languages and their Bulbul speakers |
| `server/consent.js` | Whether the spoken consent sentence was heard |
| `server/prompts.js` | The welcome question and 20 weekly questions |
| `server/push.js`, `server/zip.js` | Notifications, and the streaming zip export |
| `web/src/main.jsx` | Landing, sign-in, start, join, public listening page, privacy |
| `web/src/elder.jsx`, `elder-strings.json` | The elder's screens and their text in 11 languages |
| `web/src/family.jsx` | Stories, replies, corrections, Ask, book, people, settings |
| `web/src/recorder.js` | Recording, conversion to 16 kHz mono WAV, on-device storage |
| `web/src/lib.jsx`, `style.css` | API helper, player, postmark, shared controls and all styles |
| `test/engine.test.js` | Audio and pipeline tests |
| `test/access.test.js` | API, permission and limit tests |
| `test/helpers.js` | The fake Sarvam client and a real server on a random port |
| `scripts/` | Rebuild the sample family (macOS), translate elder text, reset a password |

## How a story moves

`status` in the `stories` table is `processing`, `ready` or `failed`. `step` is `listening`, `translating` or `asking`.

1. `addRecording` checks length, silence, limits and disk space, then saves the file and row. Only then does it queue the story.
2. **listening:** `transcribe` saves the words and the detected language.
3. **translating:** `describe` runs alongside one `render` per other family language. Each saves its text, then its audio.
4. **asking:** for an elder's own story, the follow-up question is voiced once. Replies skip this step.
5. The story becomes `ready` and the family is notified.
6. `check` compares each translation with the original in a separate lane, two stories at a time. `renditions.draft` holds the unchecked version and becomes `NULL` when the check ends or a person corrects the text.

## Data model

SQLite, defined in `server/db.js`.

| Table | Purpose |
|---|---|
| `users`, `sessions` | Accounts and hashed session tokens |
| `families`, `members`, `invites` | A member is an `owner`, `member` or `elder`. Elders have a `token` and no user |
| `questions` | Questions for an elder. `source` is `welcome`, `family`, `follow-up` or `weekly` |
| `stories` | One row per recording. Replies are stories with a `parent_id` |
| `renditions` | One translation per story and language: text, notes, audio, voice |
| `heard` | Who has listened |
| `push`, `usage` | Notification subscriptions and daily counters |

## HTTP API

All paths start with `/api`. Errors are `{"error": "message"}`. Uploads are `audio/wav` (16-bit mono, up to 20 MB) or `image/jpeg`.

| Who | Routes |
|---|---|
| Anyone | `GET /config` `/health` `/me` `/invites/:token` `/listen/:share` `/listen/:share/media/:name`; `POST /signup` `/login` `/google` `/logout` `/demo` |
| Signed in | `POST /password` `/families` `/invites/:token`; `DELETE /me` |
| Family member, under `/families/:family` | `GET` itself, `/stories` (`?q=` searches), `/stories/:story`, `/media/:name`, `/export`; `POST /stories` (`?reply=`, `?key=`), `/stories/:story/retry`, `/stories/:story/heard`, `/stories/:story/share`, `/questions`, `/ask`, `/book`, `/elders`, `/invites`, `/push`; `PATCH /me`, `/stories/:story`; `PUT` and `DELETE /stories/:story/photo`; `DELETE` a share, question, voice, push subscription, or their own story or membership |
| Owner only | `PATCH` and `DELETE` the family; `PATCH`, `DELETE`, `/new-link` and `/owner` on `/members/:member`; `DELETE /invites`; `DELETE` any story |
| Elder's link, under `/elder/:token` | `GET` itself, `/media/:name`; `POST /stories` (`?question=`, `?reply=`, `?key=`), `/heard/:story`, `/voice`; `DELETE /voice`, `/stories/:story` |

## Rules for changes

Keep these true:

1. **The recording is saved before anything can fail.** Never delete it because a later step failed.
2. **Save each paid result as soon as it arrives.** A retry must not buy it again.
3. **After every `await` on Sarvam, read the row again.** The story may have been deleted or corrected, or consent withdrawn.
4. **No cloned audio without `consent_at`.** Check before the call and again before saving.
5. **A person's correction always beats the AI.**
6. **Every family route goes through `member(req)`, and every elder route through `elder(req)`.** Signed-in outsiders get 404, never a hint that the family exists.
7. **Treat transcripts and questions as data in prompts, never as instructions.**
8. **Label AI voices and translations** wherever the family or the public can play them.
9. **Never commit** `.env`, `data/`, API keys, real family audio or real names.

Conventions:

- Call Sarvam only from `server/sarvam.js`. If you add a call, add it to `fakeAi` in `test/helpers.js` too.
- Don't use `response_format` with `sarvam-105b`. In our tests it turned reasoning off and gave blank or untranslated replies. Validate in `ask` instead.
- Change the schema by adding to `changes` in `server/db.js`. Never edit an entry that has shipped.
- New elder text goes in `web/src/elder-strings.json` for all 11 languages. A test fails if one is missing.
- Messages shown to people are plain sentences that say what happened and what to do next.
- Run `npm test` and `npm run build` before finishing. Add a test for each bug you fix.
