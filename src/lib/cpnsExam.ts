/**
 * CPNS exam mode — deck composition and pacing for the timed paper
 * (`CpnsExamPage`).
 *
 * The exam draws only questions the source PDFs could actually judge (an answer
 * key, a TKP ranking or TKP weights), so the result screen's percentage is never
 * computed over items that cannot be marked. A full ("ALL") run is laid out in
 * the SKD order and proportions — TWK → TIU → TKP at 30 / 35 / 35 of a
 * 100-question paper — clamped to whatever keyed stock each category has.
 *
 * Pacing follows the public SKD shape of 100 questions in 120 minutes
 * (≈ 1.2 minutes per question). There is no official per-section clock to
 * imitate: the paper gets one countdown, like the practice apps do.
 */

import { cpnsQuizItem, type QuizItem } from '@/lib/quizItem';
import type { CpnsQuestion } from '@/lib/cpnsBank';

/** Official SKD category order and its share of a 100-question paper. */
export const SKD_ORDER: ReadonlyArray<readonly [string, number]> = [
  ['TWK', 0.3],
  ['TIU', 0.35],
  ['TKP', 0.35],
];

/** The order chips render in on the setup screen. */
export const EXAM_CATEGORIES = ['ALL', 'TWK', 'TIU', 'TKP'] as const;

/** A question the exam can draw: anything the bank can judge or weight. */
export function isExamEligible(question: CpnsQuestion): boolean {
  const item = cpnsQuizItem(question);
  return item.scoring !== 'none';
}

/**
 * Build the paper: bank order inside each category, categories in SKD order.
 * `size` is a request — each category's slice is clamped to its keyed stock, so
 * a small pool simply yields a shorter paper (never invented questions).
 */
export function buildExamDeck(questions: CpnsQuestion[], category: string, size: number): QuizItem[] {
  const eligible = questions.filter(isExamEligible).map(cpnsQuizItem);
  const wanted = Math.max(1, Math.floor(size));

  if (category !== 'ALL') {
    return eligible.filter((item) => item.badge === category).slice(0, wanted);
  }

  const deck: QuizItem[] = [];
  for (const [name, share] of SKD_ORDER) {
    const take = Math.round(wanted * share);
    deck.push(...eligible.filter((item) => item.badge === name).slice(0, take));
  }
  return deck;
}

/** How many keyed questions a category can supply (shown on the setup chips). */
export function examPoolSize(questions: CpnsQuestion[], category: string): number {
  const eligible = questions.filter(isExamEligible);
  if (category === 'ALL') return eligible.length;
  return eligible.filter((question) => question.category === category).length;
}

/** Per-category counts of the deck the setup screen is about to start. */
export function deckComposition(deck: QuizItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of deck) counts[item.badge] = (counts[item.badge] ?? 0) + 1;
  return counts;
}

/** Minutes on the clock: SKD pace (1.2 min/question), floored at 5. */
export function examMinutesFor(questionCount: number): number {
  return Math.max(5, Math.ceil(questionCount * 1.2));
}

/** Header subtitle scope: `CPNS SKD Official Real Exam — TWK · TIU · TKP`. */
export function examScopeLabel(category: string): string {
  if (category !== 'ALL') return category;
  return SKD_ORDER.map(([name]) => name).join(' · ');
}
