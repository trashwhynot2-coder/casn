# `/quiz` is now the CPNS quiz — same shell, same timer, fixed options

## The idea

The vocabulary quiz **manufactures** its options: it shows one word and samples three
unrelated words as distractors, then calls a pick correct when `choice.id === word.id`.
A CPNS item can't work that way — its five options are printed in the PDF, and the answer
key (`D`), the TKP ranking (`EDACB`) and the weights (`A=2,B=1,…`) all reference those
fixed letters.

So the quiz was split in two:

```
  item provider  (NEW)          presenter  (REUSED)
  ─────────────────────         ──────────────────────────────────
  src/lib/quizItem.ts           QuizFrame     header, timer badge,
  "here are the options,                      progress bar, mute, exit, card
   in printed order"            ChoiceButtons numbered options, reveal, ✓/✗
                                useQuizTimer  per-question or whole-round
                                CpnsQuizPage  keyboard 1–5, Enter, 350 ms guard
```

Three swaps, not a rewrite:

| | vocabulary quiz | CPNS quiz |
|---|---|---|
| options | `[word, ...3 random words]` | `question.choices` — verbatim |
| correct | `choice.id === word.id` | `choice.label === question.answer` |
| shuffle | the **options** | the **questions** only |

**The rule: shuffle the questions, never the options.** Reordering A–E would silently
point every answer key, ranking and weight at the wrong text.

### Three kinds of item, three reveal behaviours

| scoring | when | behaviour |
|---|---|---|
| `binary` | TIU / TWK with a printed key | ✓ / ✗, combo sound, counts toward a score |
| `weighted` | TKP — weights or a ranking exist | no "wrong"; points per option, strongest marked, `#rank` shown |
| `none` | the PDF printed no key | pick recorded neutrally, **nothing marked right or wrong**, never scored |

For `none` and `weighted` the quiz plays the neutral `answer-confirm.wav` (the same one the
JLPT exam uses), not the "wrong" buzzer — a buzzer would assert something the source never said.

## Defaults, as requested

- **Practice — no score**, all **3,582** questions, all categories.
- Scored mode is opt-in and narrows the pool to the **661** keyed questions, so a percentage
  is never computed over items that cannot be judged.
- Timer: **per question, 60 s** (real CPNS pacing). Also Off, 30/90 s, or whole-round 5/10/20 min.
- Round size 10 / 20 / 50.

## Routes

| URL | what it is now |
|---|---|
| `/quiz` | **CPNS quiz** — `?setup=casual` and old params are accepted and ignored |
| `/cpns` | redirects to `/quiz` (old bookmarks keep working) |
| `/jlpt-quiz` | the original vocabulary quiz, **unchanged**, ready for when the vocab CSVs return |

The lobby **Casual** tile and the **CPNS** dock tile both open `/quiz`. **Ranked**, the daily
missions, the cabinet's "Practice a deck", and the JLPT results/progress screens now point at
`/jlpt-quiz`, because they are all vocabulary features.

## ADD these 7 files

| File | Purpose |
|---|---|
| `src/lib/quizItem.ts` | the adapter — fixed options, three scoring kinds |
| `src/components/quiz/useQuizTimer.ts` | the timer, lifted from the vocab quiz |
| `src/components/quiz/QuizFrame.tsx` | reusable shell (same classes + `quiz-timer` / `quiz-card` / `button-quit-quiz`) |
| `src/components/quiz/ChoiceButtons.tsx` | option list, N options, three reveal modes |
| `src/pages/CpnsQuizPage.tsx` | setup → run → results |
| `tests/cpnsQuizItem.test.ts` | 8 adapter tests over the whole 3,582-row bank |
| `tests/cpnsQuiz.test.tsx` | 8 page tests (fixed options, keyless never marked wrong, TKP points, timer, redirects) |

## REPLACE these 13 files

| File | What changed |
|---|---|
| `src/App.tsx` | routes + nav + links re-pointed as above |
| `index.html` | Cloudflare-injected scripts stripped (from the 404 round) |
| `tests/cpnsBank.test.ts` | git conflict markers resolved (from the 404 round) |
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

## DELETE these files

Superseded by `CpnsQuizPage`:

```
src/pages/CpnsPracticePage.tsx
```

Still-present Cloudflare-worker tests (they import `../worker/*`, which no longer exists,
and `miniflare` / `esbuild`, which are no longer dependencies):

```
tests/adminContent.integration.test.ts
tests/adminWords.test.ts
tests/adminWordsApi.integration.test.ts
tests/publishedDecks.integration.test.ts
tests/rankedApi.integration.test.ts
tests/rankedPolicy.test.ts
tests/rankedQuestions.test.ts
tests/rankedRoom.integration.test.ts
tests/roomStorage.test.ts
tests/helpers/rankedWorker.ts
```

Optional — instruction guides, not app code: `ADD-TWK.md`, `REPLACE-THESE-FILES.md`.

Windows, from the folder containing `package.json`:

```bat
del src\pages\CpnsPracticePage.tsx
del tests\adminContent.integration.test.ts tests\adminWords.test.ts tests\adminWordsApi.integration.test.ts
del tests\publishedDecks.integration.test.ts tests\rankedApi.integration.test.ts tests\rankedPolicy.test.ts
del tests\rankedQuestions.test.ts tests\rankedRoom.integration.test.ts tests\roomStorage.test.ts
del tests\helpers\rankedWorker.ts
```

## Verify

No `npm install` needed — nothing was added to `package.json`.

```bat
npm run typecheck
npm test
npm run dev
```

Then open **http://localhost:5173/quiz**.

Gates on my side, with these files in place:

- `npm run typecheck` — clean
- `npm test` — **20 files / 125 tests passed** (42 s)
- `npm run build` — ✓ 9.46 s
- dev server: `/`, `/quiz`, `/cpns`, `/jlpt-quiz`, `/exam` all HTTP 200

The 14 vocabulary-dependent test files are still skipped while `vocab-n1..n5.csv` are absent;
that is unchanged. Drop those CSVs in and they run against `/jlpt-quiz` automatically.

## Reusing the shell for another bank later

Anything that can produce a `QuizItem` can drive this UI:

```ts
const item: QuizItem = {
  id, badge, prompt,
  options: [{ key: 'A', text: '…', points: null }, …],  // fixed, printed order
  answerKey: 'C',        // '' when unknown
  answerRank: '',        // 'CEDAB' for weighted items
  scoring: 'binary',     // 'binary' | 'weighted' | 'none'
  explanation, source, note,
};
```

Hand that to `QuizFrame` + `ChoiceButtons` + `useQuizTimer` and you get the same look,
timer and keyboard behaviour without touching the option logic.
