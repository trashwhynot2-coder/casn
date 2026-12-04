import { describe, expect, it, vi } from 'vitest';
import { cpnsQuestions } from '@/lib/cpnsBank';
import {
  DEFAULT_QUIZ_SETUP, QUIZ_SESSION_KEY, QUIZ_SESSION_VERSION,
  clearSession, loadSavedSession, parseSavedSession, restoreSession, saveSession,
  toAnswer, type SavedQuizSession,
} from '@/lib/quizSession';
import { cpnsQuizItem } from '@/lib/quizItem';

const keyed = cpnsQuestions.find((q) => q.answer !== '' && q.answerRank === '' && q.tkpScores === '');
const keyless = cpnsQuestions.find((q) => q.answer === '' && q.answerRank === '' && q.tkpScores === '');

function session(over: Partial<SavedQuizSession> = {}): SavedQuizSession {
  return {
    version: QUIZ_SESSION_VERSION,
    setup: { ...DEFAULT_QUIZ_SETUP },
    phase: 'run',
    deckIds: [keyed!.id, keyless!.id],
    index: 0,
    selected: null,
    answers: [],
    combo: 0,
    timerLeft: null,
    ...over,
  };
}

describe('parseSavedSession', () => {
  it('rejects anything that is not a session we understand', () => {
    expect(parseSavedSession(null)).toBeNull();
    expect(parseSavedSession('')).toBeNull();
    expect(parseSavedSession('{oops')).toBeNull();
    expect(parseSavedSession('null')).toBeNull();
    expect(parseSavedSession('[]')).toBeNull();
    expect(parseSavedSession('"a string"')).toBeNull();
  });

  it('rejects a different version rather than guessing at its shape', () => {
    expect(parseSavedSession(JSON.stringify({ ...session(), version: 99 }))).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session(), version: undefined }))).toBeNull();
  });

  it('rejects a malformed deck, answers list or selection', () => {
    expect(parseSavedSession(JSON.stringify({ ...session(), phase: 'nonsense' }))).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session(), deckIds: [1, 2] }))).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session(), deckIds: 'twk-00001' }))).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session(), answers: [{ id: 1 }] }))).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session(), answers: [{ id: 'x' }] }))).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session(), selected: 7 }))).toBeNull();
  });

  it('fills defaults for missing or wrong-typed setup fields', () => {
    const parsed = parseSavedSession(JSON.stringify({
      ...session(),
      setup: { category: 'TWK', size: 'huge', mode: 'chaos', timerMode: 'sideways', cardSeconds: null },
    }));
    expect(parsed).not.toBeNull();
    expect(parsed!.setup.category).toBe('TWK');
    expect(parsed!.setup.size).toBe(DEFAULT_QUIZ_SETUP.size);
    expect(parsed!.setup.mode).toBe('practice');
    expect(parsed!.setup.timerMode).toBe('question');
    expect(parsed!.setup.cardSeconds).toBe(DEFAULT_QUIZ_SETUP.cardSeconds);
  });

  it('normalises a negative or fractional index and combo', () => {
    const parsed = parseSavedSession(JSON.stringify({ ...session(), index: -4, combo: 2.9 }));
    expect(parsed!.index).toBe(0);
    expect(parsed!.combo).toBe(2);
  });

  it('drops a non-finite timer value', () => {
    expect(parseSavedSession(JSON.stringify({ ...session(), timerLeft: 'soon' }))!.timerLeft).toBeNull();
    expect(parseSavedSession(JSON.stringify({ ...session(), timerLeft: 42 }))!.timerLeft).toBe(42);
  });
});

describe('storage round trip', () => {
  it('saves, loads and clears', () => {
    clearSession();
    expect(loadSavedSession()).toBeNull();
    saveSession(session({ index: 1, combo: 3 }));
    const loaded = loadSavedSession();
    expect(loaded!.index).toBe(1);
    expect(loaded!.combo).toBe(3);
    clearSession();
    expect(loadSavedSession()).toBeNull();
  });

  it('survives storage that throws (private mode / quota)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(loadSavedSession()).toBeNull();
    expect(restoreSession(cpnsQuestions)).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => saveSession(session())).not.toThrow();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => clearSession()).not.toThrow();
  });
});

describe('restoreSession', () => {
  it('rebuilds real items from the stored IDs', () => {
    clearSession();
    saveSession(session());
    const restored = restoreSession(cpnsQuestions)!;
    expect(restored.phase).toBe('run');
    expect(restored.deck.map((item) => item.id)).toEqual([keyed!.id, keyless!.id]);
    expect(restored.deck[0].options.length).toBe(keyed!.choices.length);
  });

  it('keeps settings but abandons a round whose questions no longer exist', () => {
    clearSession();
    saveSession(session({ deckIds: ['twk-00001', 'does-not-exist'], setup: { ...DEFAULT_QUIZ_SETUP, category: 'TWK' } }));
    const restored = restoreSession(cpnsQuestions)!;
    expect(restored.phase).toBe('setup');
    expect(restored.deck).toEqual([]);
    expect(restored.answers).toEqual([]);
    expect(restored.setup.category).toBe('TWK');
  });

  it('recomputes verdicts from the item instead of trusting stored ones', () => {
    clearSession();
    const wrong = keyed!.choices.find((choice) => choice.label !== keyed!.answer)!.label;
    saveSession(session({ answers: [{ id: keyed!.id, picked: wrong }] }));
    expect(restoreSession(cpnsQuestions)!.answers[0].correct).toBe(false);

    saveSession(session({ answers: [{ id: keyed!.id, picked: keyed!.answer }] }));
    expect(restoreSession(cpnsQuestions)!.answers[0].correct).toBe(true);
  });

  it('never marks a keyless question right or wrong after a restore', () => {
    clearSession();
    saveSession(session({ answers: [{ id: keyless!.id, picked: keyless!.choices[0].label }] }));
    expect(restoreSession(cpnsQuestions)!.answers[0].correct).toBeNull();
  });

  it('clamps an index past the end of the deck', () => {
    clearSession();
    saveSession(session({ index: 99 }));
    const restored = restoreSession(cpnsQuestions)!;
    expect(restored.index).toBe(restored.deck.length - 1);
  });

  it('discards a selection that is not one of the current options', () => {
    clearSession();
    saveSession(session({ index: 0, selected: 'Z' }));
    expect(restoreSession(cpnsQuestions)!.selected).toBeNull();
  });

  it('keeps a valid selection, and TIMEOUT', () => {
    clearSession();
    const letter = keyed!.choices[0].label;
    saveSession(session({ index: 0, selected: letter }));
    expect(restoreSession(cpnsQuestions)!.selected).toBe(letter);

    saveSession(session({ index: 0, selected: 'TIMEOUT' }));
    expect(restoreSession(cpnsQuestions)!.selected).toBe('TIMEOUT');
  });

  it('returns an empty round for a saved setup phase', () => {
    clearSession();
    saveSession(session({ phase: 'setup' }));
    const restored = restoreSession(cpnsQuestions)!;
    expect(restored.phase).toBe('setup');
    expect(restored.deck).toEqual([]);
  });

  it('restores a finished round as finished', () => {
    clearSession();
    saveSession(session({ phase: 'done', answers: [{ id: keyed!.id, picked: keyed!.answer }] }));
    const restored = restoreSession(cpnsQuestions)!;
    expect(restored.phase).toBe('done');
    expect(restored.answers).toHaveLength(1);
  });

  it('writes nothing that could go stale: only IDs and picks', () => {
    clearSession();
    saveSession(session({ answers: [{ id: keyed!.id, picked: keyed!.answer }] }));
    const raw = JSON.parse(localStorage.getItem(QUIZ_SESSION_KEY)!);
    expect(Object.keys(raw).sort()).toEqual(
      ['answers', 'combo', 'deckIds', 'index', 'phase', 'selected', 'setup', 'timerLeft', 'version'],
    );
    expect(raw.answers[0]).toEqual({ id: keyed!.id, picked: keyed!.answer });
    // No question text, options or explanations are duplicated into storage.
    expect(localStorage.getItem(QUIZ_SESSION_KEY)!.length).toBeLessThan(2000);
    clearSession();
  });
});

describe('toAnswer', () => {
  it('leaves weighted items unjudged but keeps their points', () => {
    const weighted = cpnsQuestions.find((q) => q.tkpScores !== '');
    if (!weighted) return;
    const item = cpnsQuizItem(weighted);
    const pick = item.options.find((option) => option.points !== null)!;
    const answer = toAnswer(item, pick.key);
    expect(answer.correct).toBeNull();
    expect(answer.points).toBe(pick.points);
  });
});
