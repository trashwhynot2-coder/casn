Cabinet PDF Example Sync — local overlay

Apply
1. Back up your local project.
2. Extract this ZIP into the project root (the folder containing package.json), allowing the listed files to overwrite existing copies.
3. Run the checks below.

What this update changes
- Builds examples from PDF prose and question stems, plus all text-quality-approved answer choices across the supplied PDFs.
- Labels unreviewed answer choices as possibly distractors and language context only; previously reviewed correct choices retain verified status.
- Adds exact/lemma matching and source/page metadata to the generated v3 data.
- Includes the already-implemented collapsed Cabinet example UI; cards without matches still show no example control.
- Regenerates manufacture.json and agriculture.json.

Validation commands
  npm test -- tests/exampleSentences.test.ts tests/cabinetExampleSentences.test.tsx tests/exampleSentenceQuiz.test.tsx
  npm run typecheck
  npm run build

To regenerate the JSON after changing PDFs, install the Python dependencies noted at the top of scripts/build-example-sentences.py and run:
  python3 scripts/build-example-sentences.py
