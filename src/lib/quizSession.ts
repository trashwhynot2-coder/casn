/**
 * Round persistence for the CPNS quiz.
 *
 * A reload used to wipe the round: every piece of state was plain useState. This
 * module saves the round to localStorage and rehydrates it on mount.
 *
 * Design notes:
 *
 *  - Store question IDs, never question text. A 50-question round is then a few
 *    hundred bytes instead of ~150 KB, and the payload cannot go stale against an
 *    edited bank: on restore, every ID is looked up again, and a round that
 *    references a question which no longer exists is discarded rather than
 *    silently showing the wrong item.
 *  - Answers store only { id, picked }. Correctness and TKP points are recomputed
 *    from the item, so a fixed answer key in a regenerated bank takes effect
 *    immediately instead of being frozen in old saved results.
 *  - Every read is defensive. Corrupt JSON, a foreign shape, a future version or a
 *    full/blocked storage (Safari private mode) must never break the page.
 *  - The clock is saved as *seconds remaining*, not a deadline timestamp. Closing
 *    the tab overnight should not instantly fail the round — this is practice, not
 *    a proctored exam.
 */

import type { CpnsQuestion } from '@/lib/cpnsBank';
import { cpnsQuizItem, isJudgeable, type QuizItem } from '@/lib/quizItem';
import type { QuizTimerMode } from '@/components/quiz/useQuizTimer';

export const QUIZ_SESSION_KEY = 'kotoba-cpns-quiz-v1';
export const QUIZ_SESSION_VERSION = 1;

export type QuizPhase = 'setup' | 'run' | 'done';
export type QuizPlayMode = 'practice' | 'scored';

export type QuizSetup = {
  category: string;
  size: number;
  sizeDraft: string;
  mode: QuizPlayMode;
  timerMode: QuizTimerMode;
  cardSeconds: number;
  cardSecondsDraft: string;
  sessionMinutes: number;
  sessionMinutesDraft: string;
};

export const DEFAULT_QUIZ_SETUP: QuizSetup = {
  category: 'ALL',
  size: 10,
  sizeDraft: '',
  mode: 'practice',
  timerMode: 'question',
  cardSeconds: 60,
  cardSecondsDraft: '',
  sessionMinutes: 10,
  sessionMinutesDraft: '',
};

export type QuizAnswer = {
  item: QuizItem;
  picked: string;
  /** null when the item cannot be judged (no key, or TKP weighting). */
  correct: boolean | null;
  points: number | null;
};

/** What actually goes into storage. */
export type SavedQuizSession = {
  version: number;
  setup: QuizSetup;
  phase: QuizPhase;
  deckIds: string[];
  index: number;
  selected: string | null;
  answers: Array<{ id: string; picked: string }>;
  markedIds?: string[];
  combo: number;
  timerLeft: number | null;
};

/** What the page gets back: real items, recomputed verdicts. */
export type RestoredQuizSession = {
  setup: QuizSetup;
  phase: QuizPhase;
  deck: QuizItem[];
  index: number;
  selected: string | null;
  answers: QuizAnswer[];
  markedIds: string[];
  combo: number;
  timerLeft: number | null;
};

const PHASES: QuizPhase[] = ['setup', 'run', 'done'];
const MODES: QuizPlayMode[] = ['practice', 'scored'];
const TIMER_MODES: QuizTimerMode[] = ['off', 'question', 'session'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Accept only a shape we understand; anything else is treated as "no session". */
export function parseSavedSession(raw: string | null): SavedQuizSession | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.version !== QUIZ_SESSION_VERSION) return null;
  if (!PHASES.includes(data.phase as QuizPhase)) return null;
  if (!Array.isArray(data.deckIds) || !data.deckIds.every((id) => typeof id === 'string')) return null;
  if (!Array.isArray(data.answers)) return null;
  for (const answer of data.answers) {
    if (!isRecord(answer) || typeof answer.id !== 'string' || typeof answer.picked !== 'string') return null;
  }
  if (data.selected !== null && typeof data.selected !== 'string') return null;

  const setupRaw = isRecord(data.setup) ? data.setup : {};
  const setup: QuizSetup = {
    category: str(setupRaw.category, DEFAULT_QUIZ_SETUP.category),
    size: num(setupRaw.size, DEFAULT_QUIZ_SETUP.size),
    sizeDraft: str(setupRaw.sizeDraft),
    mode: MODES.includes(setupRaw.mode as QuizPlayMode) ? (setupRaw.mode as QuizPlayMode) : DEFAULT_QUIZ_SETUP.mode,
    timerMode: TIMER_MODES.includes(setupRaw.timerMode as QuizTimerMode)
      ? (setupRaw.timerMode as QuizTimerMode)
      : DEFAULT_QUIZ_SETUP.timerMode,
    cardSeconds: num(setupRaw.cardSeconds, DEFAULT_QUIZ_SETUP.cardSeconds),
    cardSecondsDraft: str(setupRaw.cardSecondsDraft),
    sessionMinutes: num(setupRaw.sessionMinutes, DEFAULT_QUIZ_SETUP.sessionMinutes),
    sessionMinutesDraft: str(setupRaw.sessionMinutesDraft),
  };

  return {
    version: QUIZ_SESSION_VERSION,
    setup,
    phase: data.phase as QuizPhase,
    deckIds: data.deckIds as string[],
    index: Math.max(0, Math.floor(num(data.index, 0))),
    selected: data.selected as string | null,
    answers: (data.answers as Array<Record<string, unknown>>).map((answer) => ({
      id: answer.id as string,
      picked: answer.picked as string,
    })),
    markedIds: Array.isArray(data.markedIds)
      ? data.markedIds.filter((id): id is string => typeof id === 'string')
      : [],
    combo: Math.max(0, Math.floor(num(data.combo, 0))),
    timerLeft: typeof data.timerLeft === 'number' && Number.isFinite(data.timerLeft) ? data.timerLeft : null,
  };
}

export function loadSavedSession(): SavedQuizSession | null {
  try {
    return parseSavedSession(localStorage.getItem(QUIZ_SESSION_KEY));
  } catch {
    // Storage can be unavailable (private mode, disabled cookies).
    return null;
  }
}

export function saveSession(session: SavedQuizSession): void {
  try {
    localStorage.setItem(QUIZ_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Quota exceeded or storage blocked — the quiz still works, just without persistence.
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(QUIZ_SESSION_KEY);
  } catch {
    /* nothing to do */
  }
}

/** Rebuild a verdict from the item, so a corrected answer key is never frozen in storage. */
export function toAnswer(item: QuizItem, picked: string): QuizAnswer {
  return {
    item,
    picked,
    correct: isJudgeable(item) ? picked === item.answerKey : null,
    points: item.options.find((option) => option.key === picked)?.points ?? null,
  };
}

/**
 * Read storage and turn it back into live items.
 *
 * A saved round whose questions have vanished from the bank (regenerated CSV,
 * different `--merge` base) is dropped back to setup rather than half-restored.
 * Settings are always kept, even when the round is not.
 */
export function restoreSession(questions: CpnsQuestion[]): RestoredQuizSession | null {
  const saved = loadSavedSession();
  if (!saved) return null;

  const fallback: RestoredQuizSession = {
    setup: saved.setup, phase: 'setup', deck: [], index: 0,
    selected: null, answers: [], markedIds: [], combo: 0, timerLeft: null,
  };

  if (saved.phase === 'setup') return fallback;

  const byId = new Map(questions.map((question) => [question.id, question]));
  const deck: QuizItem[] = [];
  for (const id of saved.deckIds) {
    const question = byId.get(id);
    if (!question) return fallback; // bank changed under us — do not guess
    deck.push(cpnsQuizItem(question));
  }
  if (deck.length === 0) return fallback;

  const index = Math.min(saved.index, deck.length - 1);
  const answers: QuizAnswer[] = [];
  for (const answer of saved.answers) {
    const question = byId.get(answer.id);
    if (!question) continue;
    answers.push(toAnswer(cpnsQuizItem(question), answer.picked));
  }

  // A saved pick must belong to the question it was made on.
  const currentItem = deck[index];
  const selected = saved.selected !== null && (
    saved.selected === 'TIMEOUT' || currentItem.options.some((option) => option.key === saved.selected)
  ) ? saved.selected : null;

  return {
    setup: saved.setup,
    phase: saved.phase,
    deck,
    index,
    selected,
    answers,
    markedIds: (saved.markedIds ?? []).filter((id) => deck.some((item) => item.id === id)),
    combo: saved.combo,
    timerLeft: saved.timerLeft,
  };
}
