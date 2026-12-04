# Fix: a reload wiped the round

## What was wrong

Every piece of round state in `CpnsQuizPage.tsx` was plain `useState`:

```tsx
const [phase, setPhase]       = useState<Phase>('setup');
const [deck, setDeck]         = useState<QuizItem[]>([]);
const [index, setIndex]       = useState(0);
const [selected, setSelected] = useState<string | null>(null);
const [answers, setAnswers]   = useState<Answer[]>([]);
```

React state lives in memory. Press F5 and the module is re-evaluated, so every one of those
reset to its initial value — back to the setup screen, answers gone, clock reset.

**A second bug was hiding next to it:** the Exit button was `<Link href="/quiz">` while you
were already on `/quiz`. Navigating to the current path does not change anything, and the
phase is local state, so **Exit did nothing at all**. You could not leave a round.

## What it does now

A reload lands you back on the same question, with the same answers, the same score and the
same remaining time. A small dismissible note says so:

> Round restored after reload — your answers and remaining time were kept.

Saved: setup choices (category, round size, scoring mode, timer mode and both custom values),
phase, the deck, current index, the pick on the current question, all answers, combo, and the
clock. Exit now works and clears the saved round.

## How it works

New file **`src/lib/quizSession.ts`** — no React, so it is testable on its own.

```
saveSession()     → localStorage['kotoba-cpns-quiz-v1']
loadSavedSession()→ parse + validate, or null
restoreSession()  → look IDs up in the bank, rebuild items, recompute verdicts
clearSession()    → on Exit
```

The page reads it **once**, before any state is created:

```tsx
const [restored] = useState(() => (hasCpnsBank ? restoreSession(cpnsQuestions) : null));
const initial = restored?.setup ?? DEFAULT_QUIZ_SETUP;
const [index, setIndex] = useState(restored?.index ?? 0);
// …and so on
```

and writes on every meaningful change, including each tick of the clock:

```tsx
useEffect(() => { saveSession({ …, timerLeft: timer?.secondsLeft ?? null }); },
  [category, size, …, phase, deck, index, selected, answers, combo, timer?.secondsLeft]);
```

No `beforeunload` handler is needed — nothing is ever more than one tick out of date.

## Four design decisions worth understanding

### 1. Store IDs, not question text

```json
{ "deckIds": ["twk-00042", "tiu-00107", …],
  "answers": [{ "id": "twk-00042", "picked": "C" }, …] }
```

A 50-question round with 24 answers is **1,647 bytes** — 0.033 % of the ~5 MB localStorage
budget. Storing the full stems, options and explanations would be ~4× larger, and worse, it
would freeze a *copy* of the bank inside storage.

Because only IDs are stored, a question that disappears from a regenerated CSV is detected:
`restoreSession` looks every ID up again and **abandons the round** (keeping your settings)
rather than half-restoring it or showing the wrong item.

### 2. Recompute verdicts, never store them

Storage holds `{ id, picked }` — not `correct: true`. On restore, `toAnswer()` recomputes
correctness and TKP points from the item. So if you fix an answer key in the bank and
regenerate, an old saved round reflects the corrected key instead of a stale verdict.

### 3. The clock resumes; it does not restart

`useQuizTimer` gained an `initialLeft` option, consumed on the **first** countdown only:

```tsx
const startingSeconds = () => {
  const resume = firstRunRef.current && initialRef.current !== null ? initialRef.current : seconds;
  firstRunRef.current = false;
  return Math.max(0, Math.floor(resume));
};
```

Without it, a reload would hand you a fresh 60 s on the question you were 50 s into.

The page keeps `resumeSeconds` in state and **clears it in `start()` and `exitRound()`**, so a
brand-new round always gets a full clock rather than inheriting the previous one's leftovers.
There is a test for exactly that.

Saved as *seconds remaining*, not a deadline timestamp — closing the tab overnight should not
instantly fail the round. This is practice, not a proctored exam.

### 4. Every read is defensive

Corrupt JSON, a foreign shape, a future `version`, a negative index, a selection that is not
one of the current options, `NaN` timer values — all handled. Storage that throws (Safari
private mode, quota exceeded, cookies disabled) is caught: the quiz still works, just without
persistence. A saved round is never allowed to crash the page.

## Exit, fixed

`QuizFrame` now takes an optional `onExit`. When present it renders a `<button>` instead of a
`<Link>`, so leaving a round is a state change rather than a navigation to the same URL:

```tsx
const exitRound = useCallback(() => {
  clearSession();
  finishedRef.current = false;
  advancingRef.current = false;
  setDeck([]); setAnswers([]); setIndex(0);
  setSelected(null); setCombo(0); setResumeSeconds(null);
  setPhase('setup');
}, []);
```

The vocabulary quiz still uses the `href` form, which is correct there because its setup and
run phases are different URLs.

## Tests

**`tests/quizSession.test.ts` — 19 tests** against the real 3,582-row bank:
parse rejects garbage / wrong version / malformed deck / bad answers / bad selection · fills
setup defaults · normalises negative index and fractional combo · drops non-finite timers ·
save/load/clear round trip · storage that throws · rebuilds items from IDs · abandons a round
with vanished questions but keeps settings · recomputes verdicts both ways · keyless stays
unjudged · clamps an out-of-range index · discards an impossible selection · keeps `TIMEOUT` ·
setup and done phases · payload contains only IDs and picks, under 2 KB.

**`tests/cpnsQuiz.test.tsx` — 9 new tests** (32 in the file). A remount with localStorage
intact is exactly what a reload does:

| test | proves |
|---|---|
| restores the round position | still on question 2 of 3, same stem |
| restores the answer already picked | option B still pressed, reveal still shown |
| restores the results screen | report and "Your answers" survive |
| resumes the saved clock | seeded `timerLeft: 42` → badge reads `42s` |
| gives a NEW round a full clock | after Exit + Start → `60s`, not `42s` |
| Exit leaves and does not resume | next load shows setup, no card |
| restores the setup choices | TWK + Scored still selected |
| falls back when questions are gone | unknown ID → setup, no crash |
| shrugs off corrupt storage | `'{not json at all'` → setup, no crash |

## Known limits

- **One tab at a time.** Two tabs on `/quiz` share the key and will overwrite each other.
  Say the word if you want per-tab sessions (`sessionStorage`) or a tab id in the key.
- **Per browser, per origin.** Clearing site data clears the round. Nothing is synced to a
  server — there is no backend in this local-only build.
- **The clock does not run while the page is closed**, by design (see decision 3).
