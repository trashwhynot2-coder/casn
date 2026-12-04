# CPNS quiz at `/quiz` — typeable time & round size, clickable source PDFs

**Complete package. Supersedes every earlier quiz zip.** Apply this one only.
**24 files: 11 new, 13 replaced. No `npm install`.**

👉 **`CUSTOM-TIME.md` is the lesson you asked for** — how the typeable number field works,
why each line is there, and how to reuse it for any other setting.

---

## New in this version: type your own time **and round size**

Three **Custom** boxes, all built on the same pattern as your existing
"Custom … cards, up to 7,972" input.

| mode | presets | typed range |
|---|---|---|
| Per question | 30s · 60s · 90s | **5–600** seconds |
| Whole round | 5 · 10 · 20 min | **1–180** minutes |
| **Questions per round** | 10 · 20 · 50 | **1 – pool size** (3,582 for All, 1,235 TWK, 3 Figural) |

Type `45` → the badge counts down from `45s`. Type `9999` → clamped to `600`, and the box
corrects itself to `600` when you leave it. Clear the box → your previous value survives.

Round size has one extra wrinkle: its maximum is the **pool size**, which changes with the
category and scoring mode. So the stored number is treated as a *request* and the effective
size is derived — `roundSize = Math.min(Math.max(1, size), Math.max(pool.length, 1))`. Ask for
50 then switch to Figural (3 questions) and the UI says "round will be 3" instead of lying.
See `CUSTOM-TIME.md` §9b.

The short version of the pattern:

```tsx
const [value, setValue] = useState(60);   // NUMBER the app uses
const [draft, setDraft] = useState('');   // STRING in the box

onChange: setDraft(raw);
          if (raw && Number.isFinite(Number(raw))) setValue(clampInt(Number(raw), min, max));
onBlur:   if (draft) setDraft(String(value));
presets:  setValue(n); setDraft('');
```

`min`/`max` on the input are hints only — the clamp is what enforces the range.
`Number('')` is `0`, not `NaN`, which is why the `raw &&` guard exists. Full explanation in
`CUSTOM-TIME.md`.

---

## Also included: clickable source PDFs

The provenance line under each question opens the PDF **at that page** in a new tab:

```
TWK {Tes Wawasan Kebangsaan}/TWK+PEMBAHASAN.pdf · p.19  ↗
  → /attached_assets/data/TWK%20%7BTes%20Wawasan%20Kebangsaan%7D/TWK+PEMBAHASAN.pdf#page=19
```

Verified: `page` is 1-based (no offset needed), all **3,582 / 3,582** rows resolve to a real
PDF, and the URL returns `200 application/pdf`.

Two encoding traps handled: spaces/braces must be escaped, but a literal `+` must **stay
literal** — `%2B` makes Vite's static middleware miss the file and return the SPA fallback.

Limits: `#page=N` works in Chrome/Edge/Firefox built-in viewers; Safari and download-instead-of-preview
settings ignore the fragment. **Dev only** — a production build copies just `public/`, so there
the line stays plain text rather than becoming a broken link.

---

## The quiz design

The vocabulary quiz manufactures options (one word + three random distractors, "correct" means
`choice.id === word.id`). CPNS options are printed data whose letters carry the key, the TKP
ranking and the weights. So:

```
options:   sample 3 distractors   →   question.choices, verbatim
correct:   choice.id === word.id  →   choice.label === question.answer
shuffle:   the OPTIONS            →   the QUESTIONS only
```

Reused unchanged: card frame, timer badge, progress bar, mute, exit, keys 1–5, Enter,
350 ms anti-double-tap guard, results scorecard.

| scoring | when | behaviour |
|---|---|---|
| `binary` | TIU/TWK with a key | ✓/✗, combo sound, counts to a score |
| `weighted` | TKP | no "wrong"; points per option, strongest marked, `#rank` |
| `none` | no key printed | pick recorded neutrally, nothing marked wrong, never scored |

**Defaults:** practice / no score, all 3,582 questions, all categories, 60 s per question.

| URL | what it is |
|---|---|
| `/quiz` | CPNS quiz (old `?setup=casual` params accepted and ignored) |
| `/cpns` | redirects to `/quiz` |
| `/jlpt-quiz` | the original vocabulary quiz, unchanged |

---

## ADD these 11 files

```
src/lib/quizItem.ts                     adapter: fixed options, three scoring kinds
src/lib/cpnsSource.ts                   PDF deep-link builder
src/components/quiz/useQuizTimer.ts     the timer, lifted from the vocab quiz
src/components/quiz/QuizFrame.tsx       reusable shell
src/components/quiz/ChoiceButtons.tsx   option list, three reveal modes
src/components/quiz/SourceLink.tsx      clickable provenance line
src/components/quiz/NumberField.tsx     typeable number field  ← NEW
src/pages/CpnsQuizPage.tsx              setup → run → results
tests/cpnsQuizItem.test.ts              8 adapter tests over the whole bank
tests/cpnsQuiz.test.tsx                 23 page tests (14 for the custom fields)
tests/cpnsSource.test.ts                9 deep-link tests
```

## REPLACE these 13 files

| File | What changed |
|---|---|
| `src/App.tsx` | routes, nav and links re-pointed |
| `index.html` | Cloudflare-injected scripts stripped |
| `tests/cpnsBank.test.ts` | git conflict markers resolved |
| `tests/RankedSetupCount.test.tsx` | `/quiz` → `/jlpt-quiz` |
| `tests/bulkImportFlow.test.tsx` | `/quiz` → `/jlpt-quiz` |
| `tests/customWordLevelsFlow.test.tsx` | `/quiz` → `/jlpt-quiz` |
| `tests/exampleSentenceQuiz.test.tsx` | `/quiz` → `/jlpt-quiz` |
| `tests/partOfSpeechDeck.test.tsx` | `/quiz` → `/jlpt-quiz` |
| `tests/practiceDiscovery.test.tsx` | `/quiz` → `/jlpt-quiz` |
| `tests/sharedCabinetFlow.test.tsx` | `/quiz` → `/jlpt-quiz` |
| `tests/quizRetryFlow.test.tsx` | retry assertion → `/jlpt-quiz?setup=casual` |
| `tests/mobaLobby.test.tsx` | ranked assertion → `/jlpt-quiz?setup=ranked` |
| `tests/archiveLobby.test.tsx` | warm-up mission href → `/jlpt-quiz` |

## DELETE

Superseded: `src/pages/CpnsPracticePage.tsx`

Orphaned Cloudflare-worker tests (import `../worker/*`, which no longer exists, and
`miniflare` / `esbuild`, which are no longer dependencies):

```bat
del src\pages\CpnsPracticePage.tsx
del tests\adminContent.integration.test.ts tests\adminWords.test.ts tests\adminWordsApi.integration.test.ts
del tests\publishedDecks.integration.test.ts tests\rankedApi.integration.test.ts tests\rankedPolicy.test.ts
del tests\rankedQuestions.test.ts tests\rankedRoom.integration.test.ts tests\roomStorage.test.ts
del tests\helpers\rankedWorker.ts
```

Optional, my guides not app code: `ADD-TWK.md`, `REPLACE-THESE-FILES.md`.

## Verify

```bat
npm run typecheck
npm test
npm run dev
```

Open **http://localhost:5173/quiz**, type a round size and a time, press Start.

Gates with these files in place:

- `npm run typecheck` — clean
- `npm test` — **21 files / 149 tests passed** (43 s)
- `npm run build` — ✓ 8.98 s

The 14 vocabulary-dependent test files remain skipped while `vocab-n1..n5.csv` are absent.
