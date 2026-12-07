/**
 * Reload survival for CPNS exam mode — same contract as `quizSession.ts`:
 * no React in here, so it is testable on its own, and only question IDs are
 * written to storage (the bank stays the single source of truth for content).
 *
 * A reload mid-paper lands the user back on the same question with the same
 * answers, the same marks and the same clock; a reload after Submit lands on
 * the result screen with the review intact. A saved run whose questions have
 * vanished from the bank (regenerated CSV) is dropped back to setup rather
 * than half-restored.
 */

import type { CpnsQuestion } from '@/lib/cpnsBank';
import { cpnsQuizItem, type QuizItem } from '@/lib/quizItem';

export const EXAM_SESSION_KEY = 'kotoba-cpns-exam-v1';

export type ExamSetup = {
  category: string;
  size: number;
};

export type SavedExamSession = {
  version: 1;
  setup: ExamSetup;
  phase: 'run' | 'result';
  deckIds: string[];
  index: number;
  answers: Record<string, string>;
  marked: Record<string, boolean>;
  /** Seconds left on the paper clock; null only once the paper is submitted. */
  secondsLeft: number | null;
  savedAt: string;
};

export type RestoredExamSession = {
  setup: ExamSetup;
  phase: 'run' | 'result';
  deck: QuizItem[];
  index: number;
  answers: Record<string, string>;
  marked: Record<string, boolean>;
  secondsLeft: number | null;
};

export function saveExamSession(session: SavedExamSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXAM_SESSION_KEY, JSON.stringify(session));
  } catch {
    /* quota — the run keeps going, it just won't survive a reload. */
  }
}

export function loadSavedExamSession(): SavedExamSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(EXAM_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedExamSession;
    if (
      !parsed ||
      parsed.version !== 1 ||
      !parsed.setup ||
      typeof parsed.setup.category !== 'string' ||
      typeof parsed.setup.size !== 'number' ||
      (parsed.phase !== 'run' && parsed.phase !== 'result') ||
      !Array.isArray(parsed.deckIds) ||
      parsed.deckIds.length === 0 ||
      !Number.isInteger(parsed.index) ||
      parsed.index < 0 ||
      !parsed.answers ||
      typeof parsed.answers !== 'object' ||
      !parsed.marked ||
      typeof parsed.marked !== 'object'
    ) {
      return null;
    }
    // A run without a clock cannot resume — the paper would restart with time.
    if (parsed.phase === 'run' && !(typeof parsed.secondsLeft === 'number' && parsed.secondsLeft > 0)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearExamSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(EXAM_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

/** Turn a saved run back into live items, or null when it is not resumable. */
export function restoreExamSession(questions: CpnsQuestion[]): RestoredExamSession | null {
  const saved = loadSavedExamSession();
  if (!saved) return null;

  const byId = new Map(questions.map((question) => [question.id, question]));
  const deck: QuizItem[] = [];
  for (const id of saved.deckIds) {
    const question = byId.get(id);
    if (!question) {
      clearExamSession();
      return null;
    }
    deck.push(cpnsQuizItem(question));
  }
  if (deck.length === 0) {
    clearExamSession();
    return null;
  }

  // A saved pick/mark must belong to the deck it was made on.
  const deckIds = new Set(saved.deckIds);
  const answers: Record<string, string> = {};
  for (const [id, picked] of Object.entries(saved.answers)) {
    if (deckIds.has(id) && typeof picked === 'string') answers[id] = picked;
  }
  const marked: Record<string, boolean> = {};
  for (const [id, flag] of Object.entries(saved.marked)) {
    if (deckIds.has(id) && flag) marked[id] = true;
  }

  const index = Math.min(Math.max(0, saved.index), deck.length - 1);
  const secondsLeft =
    typeof saved.secondsLeft === 'number' && saved.secondsLeft > 0 ? saved.secondsLeft : null;

  return {
    setup: saved.setup,
    phase: saved.phase,
    deck,
    index,
    answers,
    marked,
    secondsLeft,
  };
}
