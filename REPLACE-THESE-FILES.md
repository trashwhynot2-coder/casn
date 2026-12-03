# Local-only fix — which files to replace

Makes `npm run dev` work with **no Cloudflare, no wrangler, no Firebase, no login**.
Verified: `npm test` 18 files / 109 tests pass · `npm run typecheck` pass · `npm run build` pass.

---

## 1. Copy these 17 files over your repo

Extract this folder into your project root (the folder with `package.json`), **allowing
overwrites**. Paths already match your repo layout.

### Replace (14 existing files)

| File | What changed |
|---|---|
| `package.json` | Removed 9 Cloudflare scripts (`dev:api`, `deploy`, `db:migrate:*`, `cf-types`, `typecheck:worker`, `typecheck:functions`, `ranked:bank`, `test:ranked`) and 4 deps (`wrangler`, `@cloudflare/workers-types`, `miniflare`, `esbuild`) |
| `package-lock.json` | Regenerated to match — **copy this too**, or `npm ci` will fail |
| `vite.config.ts` | Removed the dead `/api` → `127.0.0.1:8787` proxy |
| `vitest.config.ts` | Auto-skips the 14 JLPT-vocabulary test files while `vocab-n*.csv` are absent |
| `shared/ranked.ts` | `reviewMs` 1000 → **3000** (the documented default; this was the failing test) |
| `src/lib/vocabulary.ts` | Missing `vocab-n*.csv` no longer breaks the build (glob instead of static `?raw`) |
| `src/lib/jlptExam.ts` | Same treatment for `jlpt-quiz-bank.csv` |
| `src/utils/firebase/client.ts` | Won't crash with no Firebase env vars; exports `isFirebaseConfigured` |
| `src/auth/ProtectedRoute.tsx` | Opens the app in dev when Firebase isn't configured; preserves `?next=` through login |
| `src/auth/Login.tsx` | Returns you to `?next=` after sign-in |
| `src/App.tsx` | Adds the `/cpns` route, a **CPNS** dock link, and the `ClipboardList` icon import |
| `scripts/extract-cpns-pdf.py` | Adds an `answer_missing_option` quality flag |
| `tests/archiveLobby.test.tsx` | Dock assertion now expects the CPNS link |
| `tests/jlptDesk.test.tsx` | Stale `/jlpt?review=1` → `/exam?review=1` (the real route) |

### Add (3 new files)

| File | Purpose |
|---|---|
| `src/lib/cpnsBank.ts` | Loads `attached_assets/data/questions.csv` — 2,347 questions, quoted-comma safe |
| `src/pages/CpnsPracticePage.tsx` | The CPNS quiz UI at **`/cpns`** |
| `tests/cpnsBank.test.ts` | 7 tests covering parsing, keys, categories, TKP weights |

---

## 2. Delete these 10 files

They import the `worker/` backend you already removed, so they can only crash.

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

One-liner from your project root:

```bash
rm -f tests/adminContent.integration.test.ts tests/adminWords.test.ts \
      tests/adminWordsApi.integration.test.ts tests/publishedDecks.integration.test.ts \
      tests/rankedApi.integration.test.ts tests/rankedPolicy.test.ts \
      tests/rankedQuestions.test.ts tests/rankedRoom.integration.test.ts \
      tests/roomStorage.test.ts tests/helpers/rankedWorker.ts
```

**Optional tidy-up:** `pdf_audit.json` and the `samples/` folder are my old debug
scratch files that got committed. Safe to delete.

---

## 3. Run it

```bash
npm install        # picks up the removed deps
npm run dev        # → http://localhost:5173
```

Open **http://localhost:5173/cpns** (or click **CPNS** in the home dock).

No `.env` needed. No login. No backend.

```bash
npm test           # 18 files, 109 tests pass
npm run typecheck  # pass
npm run build      # pass
```

---

## What you get in `/cpns`

- 2,347 questions from your PDFs, filterable by **TIU / TKP / Figural**
- Round length 10 / 20 / 50, shuffled
- **"Only questions with an answer key"** on by default (580 questions) so scoring is honest
- Instant right/wrong reveal, `Pembahasan` explanation, TKP per-choice points and ranking keys
- Source file + page shown on every question, plus review flags

## Two things to know

1. **The JLPT side is empty, not broken.** `vocab-n1…n5.csv` and `jlpt-quiz-bank.csv` were
   never committed to your repo. The app now builds and runs without them; the JLPT decks
   just have no cards. Drop those CSVs into `attached_assets/data/` and both the decks and
   the 14 skipped test files come back automatically.
2. **Cloud sync is gone.** With no Worker, `src/lib/api.ts` falls back to `localStorage`,
   so progress is per-browser. That's expected for local-only use.

## Regenerating the question bank

```bash
pip install pymupdf
python3 scripts/extract-cpns-pdf.py --out attached_assets/data
```

Run this on a machine that has **all 106 PDFs** (both the TIU and TKP folders).
