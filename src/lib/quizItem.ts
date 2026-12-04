/**
 * Quiz item adapter — the seam between a question bank and the quiz UI.
 *
 * The vocabulary quiz *manufactures* its options: it shows one word and samples
 * three unrelated words as distractors, then calls a pick "correct" when
 * `choice.id === word.id`. A CPNS item cannot work that way. Its five options are
 * printed in the source PDF, and the answer key ("D"), the TKP ranking ("EDACB")
 * and the per-option weighting ("A=2,B=1,…") all reference those fixed letters.
 *
 * So this adapter hands the UI a ready-made item and the UI never invents,
 * reorders or relabels an option. The rule throughout:
 *
 *     Shuffle the QUESTIONS. Never shuffle the OPTIONS.
 *
 * Everything else the quiz shell does — timer, progress bar, keyboard shortcuts,
 * reveal animation, sounds, results screen — is data-agnostic and reused as-is.
 */

import { tkpScoreMap, type CpnsQuestion } from '@/lib/cpnsBank';
import { cpnsPageNumber } from '@/lib/cpnsSource';

/**
 * How a pick is judged:
 *  - `binary`   one right letter (TIU / TWK with a key) → right/wrong, counts to a score
 *  - `weighted` every option earns points (TKP) → no "wrong", just better/worse
 *  - `none`     the source PDF printed no key → nothing to judge, never scored
 */
export type QuizScoring = 'binary' | 'weighted' | 'none';

export type QuizOption = {
  /** The printed label from the source PDF. Stable identity — never reassigned. */
  key: string;
  text: string;
  /** TKP weight for this option, or null when the source gave no weighting. */
  points: number | null;
};

export type QuizItem = {
  id: string;
  /** Category chip, e.g. "TWK". */
  badge: string;
  prompt: string;
  /** Fixed, in printed order. Do not sort or shuffle this array. */
  options: QuizOption[];
  /** Best-answer letter, or '' when the source had no key. */
  answerKey: string;
  /** TKP best → worst, e.g. "EDACB", or ''. */
  answerRank: string;
  scoring: QuizScoring;
  explanation: string;
  /** Provenance line: "SOAL TWK.pdf · p.12". */
  source: string;
  /** Raw provenance, kept so the UI can deep-link into the PDF at `page`. */
  sourceFile: string;
  /** 1-based page in the source PDF, or 0 when unknown. */
  page: number;
  /** Parser review flags, humanised. */
  note: string;
};

/** Convert one bank row into a UI-ready item. Options are copied, never reordered. */
export function cpnsQuizItem(question: CpnsQuestion): QuizItem {
  const weights = tkpScoreMap(question.tkpScores);
  const options: QuizOption[] = question.choices.map((choice) => ({
    key: choice.label,
    text: choice.text,
    points: weights[choice.label] ?? null,
  }));

  const hasWeights = options.some((option) => option.points !== null);
  const scoring: QuizScoring =
    hasWeights || question.answerRank !== ''
      ? 'weighted'
      : question.answer !== ''
        ? 'binary'
        : 'none';

  return {
    id: question.id,
    badge: question.category,
    prompt: question.question,
    options,
    answerKey: question.answer,
    answerRank: question.answerRank,
    scoring,
    explanation: question.explanation,
    source: [question.sourceFile, question.page && `p.${question.page}`].filter(Boolean).join(' · '),
    sourceFile: question.sourceFile,
    page: cpnsPageNumber(question.page),
    note: question.reviewReason.replace(/;/g, ', '),
  };
}

/**
 * The strongest option for a weighted (TKP) item: the head of the source ranking
 * when present, otherwise the highest-weighted option. '' when neither is known.
 */
export function bestWeightedKey(item: QuizItem): string {
  const ranked = item.answerRank.replace(/[^A-E]/g, '')[0];
  if (ranked) return ranked;
  let best = '';
  let top = -Infinity;
  for (const option of item.options) {
    if (option.points !== null && option.points > top) {
      top = option.points;
      best = option.key;
    }
  }
  return best;
}

/** Position of a letter in the source ranking (1 = best), or null. */
export function rankOf(item: QuizItem, key: string): number | null {
  const order = item.answerRank.replace(/[^A-E]/g, '');
  const at = order.indexOf(key);
  return at === -1 ? null : at + 1;
}

/**
 * Whether a pick can be judged at all. Keyless items are practice-only, so the
 * shell must not play a right/wrong sound or add them to a score.
 */
export function isJudgeable(item: QuizItem): boolean {
  return item.scoring === 'binary' && item.answerKey !== '';
}
