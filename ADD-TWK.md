# TWK added — files to replace

TWK (Tes Wawasan Kebangsaan) is now a third subtest alongside TIU and TKP.
**Bank grows from 2,347 → 3,582 questions.** All your existing question IDs are unchanged.

Verified before packaging: **109 tests pass · typecheck pass · build pass.**

---

## Copy these 7 files over your repo

Extract into your project root (the folder with `package.json`), allowing overwrites.
Paths already match your layout.

| File | Action | What changed |
|---|---|---|
| `attached_assets/data/questions.csv` | replace | 3,582 rows — 1,235 new TWK questions merged in |
| `attached_assets/data/questions.json` | replace | Same data in app-ready form |
| `attached_assets/data/per-file.csv` | replace | Merged: 73 old rows + 15 TWK rows = 88 |
| `attached_assets/data/skipped.csv` | replace | Merged: 33 old rows + 3 TWK duplicates = 36 |
| `attached_assets/data/README.md` | replace | Updated totals + TWK notes |
| `scripts/extract-cpns-pdf.py` | replace | TWK category, `--merge` mode, 3 new TWK formats, smarter dedupe |
| `tests/cpnsBank.test.ts` | replace | Accepts `twk-` IDs and asserts the TWK category exists |

**No other code changes needed.** The practice page builds its category buttons from
the data, so **TWK appears automatically** in `/cpns` next to TIU and TKP.

Then:

```bash
npm run dev        # → http://localhost:5173/cpns
npm test           # 18 files, 109 tests pass
```

No `npm install` needed — no dependencies changed.

---

## What you get

| Category | Questions | With answer key |
|---|---:|---:|
| TIU | 1,084 | 94 |
| TKP | 1,260 | 483 |
| **TWK** | **1,235** | **81** |
| Figural | 3 | 3 |
| **Total** | **3,582** | **661** |

All 18 TWK PDFs had a usable text layer (351 pages). 3 were byte-identical duplicates.

## Parser improvements that made TWK work

1. **`A  text` choices** — letter plus spaces, no dot. `100 Soal TWK.pdf` uses this;
   it previously yielded **0** questions and now yields 56 (42 with keys).
2. **`JAWAB: D`** — short form of `JAWABAN: D`.
3. **`Jawaban Yang Benar Adalah D`** — prose-style keys.
4. **Smarter dedupe** — when the same question appears in two PDFs and only one prints
   the key, the key is now copied across instead of thrown away.

## Two honest gaps

- **`TWK+PEMBAHASAN.pdf`** keeps its answers in a detached
  *"KUNCI JAWABAN DAN PEMBAHASAN BAHASA INDONESIA"* section with only **17 entries**
  for **167 questions** spanning several subjects. Matching by number would attach
  the **wrong** answers, so those are deliberately left unkeyed.
- **`SOAL TWK.pdf`** (156 pages, 724 questions) has **no answer-key section at all**.

That's why TWK has 1,235 questions but only 81 keys. Nothing was guessed — unkeyed
questions still work as read-only practice (untick *"Only questions with an answer key"*).

## Adding another subtest later

```bash
pip install pymupdf
python3 scripts/extract-cpns-pdf.py \
    --merge attached_assets/data/questions.csv \
    --out attached_assets/data
```

`--merge` keeps existing rows and IDs, skips questions already present, and fills in
missing keys/explanations from the new PDFs. Run it on a machine that has the PDF
folders you want to add.
