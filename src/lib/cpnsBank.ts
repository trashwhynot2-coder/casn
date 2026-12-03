/**
 * CPNS question bank — reads the CSV produced by scripts/extract-cpns-pdf.py.
 *
 * Source of truth: attached_assets/data/questions.csv
 * Regenerate with:  python3 scripts/extract-cpns-pdf.py --out attached_assets/data
 *
 * Loaded through a glob so a missing CSV degrades to an empty bank instead of
 * breaking the Vite build (same pattern as vocabulary.ts / jlptExam.ts).
 */

export type CpnsChoiceLabel = 'A' | 'B' | 'C' | 'D' | 'E';
export type CpnsChoice = { label: CpnsChoiceLabel; text: string };

export type CpnsQuestion = {
  id: string;
  category: string;
  sourceFile: string;
  page: string;
  number: string;
  question: string;
  choices: CpnsChoice[];
  /** Best-answer letter. Empty when the source PDF had no key — never guessed. */
  answer: string;
  answerText: string;
  /** TKP ranking key, e.g. "EDACB" (best → worst). */
  answerRank: string;
  /** TKP per-choice weighting, e.g. "A=2,B=1,C=3,D=5,E=4". */
  tkpScores: string;
  explanation: string;
  needsReview: boolean;
  reviewReason: string;
};

const bankModules = import.meta.glob('/attached_assets/data/questions.csv', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const rawCsv: string = Object.values(bankModules)[0] ?? '';

/** RFC4180-ish reader: handles quoted cells, embedded commas/newlines and "" escapes. */
function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const text = csv.replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i += 1; }
      else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      row.push(cell); cell = '';
    } else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = []; cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    if (row.some((v) => v.trim() !== '')) rows.push(row);
  }
  return rows;
}

function buildBank(csv: string): CpnsQuestion[] {
  if (!csv.trim()) return [];
  const rows = parseCsv(csv);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.trim().replace(/^\uFEFF/, ''));
  const at = (name: string) => header.indexOf(name);
  const idx = {
    id: at('id'), category: at('category'), sourceFile: at('source_file'),
    page: at('page'), number: at('number'), question: at('question'),
    a: at('option_a'), b: at('option_b'), c: at('option_c'), d: at('option_d'), e: at('option_e'),
    answer: at('answer'), answerText: at('answer_text'), answerRank: at('answer_rank'),
    tkpScores: at('tkp_scores'), explanation: at('explanation'),
    needsReview: at('needs_review'), reviewReason: at('review_reason'),
  };
  const get = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');

  const out: CpnsQuestion[] = [];
  for (const row of rows.slice(1)) {
    const question = get(row, idx.question);
    if (!question) continue;
    const choices: CpnsChoice[] = (
      [['A', idx.a], ['B', idx.b], ['C', idx.c], ['D', idx.d], ['E', idx.e]] as const
    )
      .map(([label, i]) => ({ label: label as CpnsChoiceLabel, text: get(row, i) }))
      .filter((choice) => choice.text !== '');
    if (choices.length < 2) continue;

    const labels = new Set(choices.map((c) => c.label as string));
    let answer = get(row, idx.answer).toUpperCase();
    let reviewReason = get(row, idx.reviewReason);
    let needsReview = get(row, idx.needsReview).toLowerCase() === 'yes';

    // A few source rows state a key for a choice that is not in the text layer
    // (usually an image-only option). Such a question cannot be scored, so drop
    // the key and flag it rather than marking every answer wrong.
    if (answer && !labels.has(answer)) {
      answer = '';
      needsReview = true;
      reviewReason = reviewReason ? `${reviewReason};answer_missing_option` : 'answer_missing_option';
    }

    out.push({
      id: get(row, idx.id),
      category: get(row, idx.category) || 'OTHER',
      sourceFile: get(row, idx.sourceFile),
      page: get(row, idx.page),
      number: get(row, idx.number),
      question,
      choices,
      answer,
      answerText: get(row, idx.answerText),
      answerRank: get(row, idx.answerRank).toUpperCase(),
      tkpScores: get(row, idx.tkpScores),
      explanation: get(row, idx.explanation),
      needsReview,
      reviewReason,
    });
  }
  return out;
}

export const cpnsQuestions: CpnsQuestion[] = buildBank(rawCsv);
export const hasCpnsBank = cpnsQuestions.length > 0;

export const cpnsCategories: string[] = Array.from(
  new Set(cpnsQuestions.map((q) => q.category)),
).sort();

/** Questions whose source supplied an answer key, so they can be scored. */
export const cpnsScoreable = cpnsQuestions.filter((q) => q.answer !== '');

export function cpnsCountByCategory(): Record<string, { total: number; scoreable: number }> {
  const acc: Record<string, { total: number; scoreable: number }> = {};
  for (const q of cpnsQuestions) {
    acc[q.category] ??= { total: 0, scoreable: 0 };
    acc[q.category].total += 1;
    if (q.answer) acc[q.category].scoreable += 1;
  }
  return acc;
}

/** TKP weights "A=2,B=1,..." -> { A: 2, B: 1, ... } */
export function tkpScoreMap(scores: string): Partial<Record<CpnsChoiceLabel, number>> {
  const map: Partial<Record<CpnsChoiceLabel, number>> = {};
  for (const part of scores.split(',')) {
    const m = /^\s*([A-E])\s*=\s*(\d+)\s*$/.exec(part);
    if (m) map[m[1] as CpnsChoiceLabel] = Number(m[2]);
  }
  return map;
}

export function shuffleCpns<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
