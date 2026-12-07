import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clampInt } from '@/components/quiz/NumberField';
import { DEFAULT_QUIZ_SETUP, QUIZ_SESSION_KEY, QUIZ_SESSION_VERSION, saveSession } from '@/lib/quizSession';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';

vi.mock('@/lib/api', () => import('./helpers/fakeApi'));
vi.mock('@/auth/useAuth', async () => {
  const { fake } = await import('./helpers/fakeApi');
  return {
    useAuth: () => ({ user: fake.uid ? { uid: fake.uid, email: 'learner@example.com' } : null, loading: false, logout: vi.fn() }),
    AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  };
});
vi.mock('@/utils/firebase/client', () => ({ auth: {}, db: {} }));

// A tiny, deterministic bank: shuffle is identity so question order is known.
// Row 1 has no key, row 2 has a key, row 3 is TKP-weighted.
vi.mock('@/lib/cpnsBank', () => {
  const base = {
    sourceFile: 'SOAL TWK.pdf', page: '12', number: '1',
    answer: '', answerText: '', answerRank: '', tkpScores: '',
    explanation: '', needsReview: false, reviewReason: '',
  };
  const questions = [
    {
      ...base, id: 'twk-00001', category: 'TWK',
      question: 'UUD 1945 disahkan pada tanggal …',
      choices: [
        { label: 'A', text: '17 Agustus 1945' }, { label: 'B', text: '18 Agustus 1945' },
        { label: 'C', text: '19 Agustus 1945' }, { label: 'D', text: '20 Agustus 1945' },
        { label: 'E', text: '21 Agustus 1945' },
      ],
      needsReview: true, reviewReason: 'no_answer_key',
    },
    {
      ...base, id: 'tiu-00001', category: 'TIU',
      question: '2, 4, 8, 16, …',
      choices: [
        { label: 'A', text: '18' }, { label: 'B', text: '24' },
        { label: 'C', text: '32' }, { label: 'D', text: '36' }, { label: 'E', text: '64' },
      ],
      answer: 'C', answerText: '32', explanation: 'Setiap suku dikali dua.',
    },
    {
      ...base, id: 'tkp-00001', category: 'TKP',
      question: 'Rekan kerja meminta bantuan saat tenggat Anda padat.',
      choices: [
        { label: 'A', text: 'Menolak' }, { label: 'B', text: 'Membantu' },
        { label: 'C', text: 'Menunda' }, { label: 'D', text: 'Melapor' }, { label: 'E', text: 'Mengabaikan' },
      ],
      answerRank: 'BDACE', tkpScores: 'A=2,B=5,C=3,D=4,E=1',
    },
  ];
  return {
    cpnsQuestions: questions,
    hasCpnsBank: true,
    cpnsCategories: ['TIU', 'TKP', 'TWK'],
    cpnsScoreable: questions.filter((question) => question.answer !== ''),
    cpnsCountByCategory: () => ({
      TIU: { total: 1, scoreable: 1 }, TKP: { total: 1, scoreable: 0 }, TWK: { total: 1, scoreable: 0 },
    }),
    shuffleCpns: <T,>(items: T[]) => items,
    tkpScoreMap: (scores: string) => {
      const map: Record<string, number> = {};
      for (const part of String(scores).split(',')) {
        const [label, value] = part.split('=');
        if (label && value !== undefined) map[label.trim()] = Number(value);
      }
      return map;
    },
  };
});

const { fake, resetFake } = await import('./helpers/fakeApi');

function navigate(path: string) { window.history.pushState({}, '', path); }

async function startRound() {
  fireEvent.click(await screen.findByTestId('button-start-quiz'));
  return screen.findByTestId('quiz-card');
}

// The shell keeps the vocab quiz's 350 ms anti-double-tap guard, so the Next
// button is disabled for a moment after each pick. Wait it out like a user would.
async function advance() {
  const button = await screen.findByTestId('button-next-card');
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button);
}

describe('CPNS quiz at /quiz', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetFake();
    fake.uid = 'learner';
    navigate('/quiz');
  });

  afterEach(() => cleanup());

  it('defaults to practice mode with no scoring', async () => {
    render(<App />);
    expect(await screen.findByTestId('quiz-setup')).toBeTruthy();
    expect(screen.getByTestId('quiz-mode-practice').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('quiz-mode-scored').getAttribute('aria-pressed')).toBe('false');
  });

  it('uses the single casual quiz setup URL and no separate exam-mode link', async () => {
    navigate('/quiz?setup=casual');
    render(<App />);
    expect(await screen.findByTestId('quiz-setup')).toBeTruthy();
    expect(screen.queryByTestId('link-exam-mode')).toBeNull();
  });

  it('adds a question grid, mark-for-review, and jump navigation to the casual round', async () => {
    render(<App />);
    await startRound();

    expect(screen.getByTestId('quiz-question-grid')).toBeTruthy();
    expect(screen.getByTestId('quiz-grid-3')).toBeTruthy();
    expect(screen.getByTestId('quiz-question-counter').textContent).toContain('Question 1 of 3');

    fireEvent.click(screen.getByTestId('quiz-mark-question'));
    expect(screen.getByTestId('quiz-mark-question').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('quiz-grid-1').getAttribute('aria-label')).toContain('marked for review');

    fireEvent.click(screen.getByTestId('quiz-grid-2'));
    expect(screen.getByTestId('quiz-question-counter').textContent).toContain('Question 2 of 3');
    expect(screen.getByText('2, 4, 8, 16, …')).toBeTruthy();
  });

  it('renders the question\'s own five options, in printed order', async () => {
    render(<App />);
    await startRound();

    const expected = ['17 Agustus 1945', '18 Agustus 1945', '19 Agustus 1945', '20 Agustus 1945', '21 Agustus 1945'];
    for (let at = 1; at <= 5; at += 1) {
      const button = screen.getByTestId(`quiz-answer-${at}`);
      expect(button.getAttribute('data-letter')).toBe(String.fromCharCode(64 + at));
      expect(button.textContent).toContain(expected[at - 1]);
    }
    expect(screen.queryByTestId('quiz-answer-6')).toBeNull();
  });

  it('never marks a keyless question right or wrong', async () => {
    render(<App />);
    await startRound();

    fireEvent.click(screen.getByTestId('quiz-answer-2'));
    expect(await screen.findByText(/source PDF printed no answer key/i)).toBeTruthy();
    expect(screen.queryByText('Correct.')).toBeNull();
    expect(screen.queryByText(/^Answer:/)).toBeNull();
    expect(screen.getByTestId('quiz-answer-2').getAttribute('aria-pressed')).toBe('true');
  });

  it('reveals the key on a question that has one', async () => {
    render(<App />);
    await startRound();

    // Advance past the keyless TWK item to the keyed TIU item.
    fireEvent.click(screen.getByTestId('quiz-answer-1'));
    await advance();

    await waitFor(() => expect(screen.getByTestId('quiz-card').textContent).toContain('2, 4, 8, 16'));
    fireEvent.click(screen.getByTestId('quiz-answer-1'));
    expect(await screen.findByText('Answer: C')).toBeTruthy();
    expect(screen.getByText('Setiap suku dikali dua.')).toBeTruthy();
  });

  it('shows TKP points instead of a right/wrong verdict', async () => {
    render(<App />);
    await startRound();

    fireEvent.click(screen.getByTestId('quiz-answer-1'));
    await advance();
    await waitFor(() => expect(screen.getByTestId('quiz-card').textContent).toContain('2, 4, 8, 16'));
    fireEvent.click(screen.getByTestId('quiz-answer-3'));
    await advance();

    await waitFor(() => expect(screen.getByTestId('quiz-card').textContent).toContain('Rekan kerja'));
    fireEvent.click(screen.getByTestId('quiz-answer-2'));
    expect(await screen.findByText('Strongest option: B')).toBeTruthy();
    expect(screen.getByTestId('quiz-answer-2').textContent).toContain('5 pts');
    expect(screen.getByTestId('quiz-answer-2').textContent).toContain('#1');
  });

  it('links the provenance line to the source PDF at its page', async () => {
    render(<App />);
    await startRound();

    const link = screen.getAllByTestId('quiz-source-link')[0] as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/attached_assets/data/SOAL%20TWK.pdf#page=12');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
    expect(link.textContent).toContain('SOAL TWK.pdf · p.12');
  });

  it('renders the shared timer badge', async () => {
    render(<App />);
    await startRound();
    expect(screen.getByTestId('quiz-timer').textContent).toContain('60s');
  });

  it('uses a typed-in round size', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    fireEvent.change(screen.getByTestId('input-quiz-custom-round-size'), { target: { value: '2' } });
    await startRound();
    expect(await screen.findByText('of 2')).toBeTruthy();
  });

  it('clamps a round size larger than the pool', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    const box = screen.getByTestId('input-quiz-custom-round-size') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '9999' } });
    expect(box.value).toBe('9999');    // untouched while typing
    fireEvent.blur(box);
    expect(box.value).toBe('3');       // the mock bank holds 3 questions

    await startRound();
    expect(await screen.findByText('of 3')).toBeTruthy();
  });

  it('clamps a round size below one', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    const box = screen.getByTestId('input-quiz-custom-round-size') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '0' } });
    fireEvent.blur(box);
    expect(box.value).toBe('1');
  });

  it('clears the round-size box when a preset is clicked', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    const box = screen.getByTestId('input-quiz-custom-round-size') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '20' }));
    expect(box.value).toBe('');
  });

  it('re-clamps the round when a smaller category is chosen', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    // Default request is 10; the TWK slice of the mock bank has a single question.
    fireEvent.click(screen.getByRole('button', { name: /^TWK \(/ }));
    expect(await screen.findByText(/round will be 1/)).toBeTruthy();

    await startRound();
    expect(await screen.findByText('of 1')).toBeTruthy();
  });

  it('uses a typed-in per-question time', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    fireEvent.change(screen.getByTestId('input-quiz-custom-card-seconds'), { target: { value: '45' } });
    await startRound();
    expect(screen.getByTestId('quiz-timer').textContent).toContain('45s');
  });

  it('clamps a typed time that is too big, and says so in the box on blur', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    const box = screen.getByTestId('input-quiz-custom-card-seconds') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '9999' } });
    expect(box.value).toBe('9999');       // the draft is left alone while typing
    fireEvent.blur(box);
    expect(box.value).toBe('600');        // then reconciled to what the app will use

    await startRound();
    expect(screen.getByTestId('quiz-timer').textContent).toContain('600s');
  });

  it('clamps a typed time that is too small', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    const box = screen.getByTestId('input-quiz-custom-card-seconds') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '1' } });
    fireEvent.blur(box);
    expect(box.value).toBe('5');
  });

  it('does not commit a value when the box is cleared', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    const box = screen.getByTestId('input-quiz-custom-card-seconds') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '45' } });
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.blur(box);
    expect(box.value).toBe('');

    await startRound();
    // Still the committed 45, not the minimum — Number('') is 0, and the guard caught it.
    expect(screen.getByTestId('quiz-timer').textContent).toContain('45s');
  });

  it('clears the custom box when a preset is clicked', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    const box = screen.getByTestId('input-quiz-custom-card-seconds') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: '30s' }));
    expect(box.value).toBe('');
    expect(screen.getByRole('button', { name: '30s' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('uses a typed-in whole-round time', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');

    fireEvent.click(screen.getByRole('button', { name: 'Whole round' }));
    const box = screen.getByTestId('input-quiz-custom-session-minutes') as HTMLInputElement;
    fireEvent.change(box, { target: { value: '25' } });
    fireEvent.blur(box);
    expect(box.value).toBe('25');

    await startRound();
    expect(screen.getByTestId('quiz-timer').textContent).toContain('25:00');
  });

  // A remount with localStorage intact is exactly what a browser reload does.
  async function reload() {
    cleanup();
    render(<App />);
  }

  it('restores the round position after a reload', async () => {
    render(<App />);
    await startRound();
    fireEvent.click(screen.getByTestId('quiz-answer-1'));
    await advance();
    await screen.findByText('of 3');
    expect(screen.getByTestId('quiz-card').textContent).toContain('2, 4, 8, 16');

    await reload();

    expect(await screen.findByText('of 3')).toBeTruthy();
    expect(screen.getByTestId('quiz-card').textContent).toContain('2, 4, 8, 16');
    expect(screen.getByTestId('quiz-restored-note')).toBeTruthy();
  });

  it('restores the answer already picked on the current question', async () => {
    render(<App />);
    await startRound();
    fireEvent.click(screen.getByTestId('quiz-answer-2'));
    await screen.findByText(/source PDF printed no answer key/i);

    await reload();

    expect(await screen.findByTestId('quiz-answer-2')).toBeTruthy();
    expect(screen.getByTestId('quiz-answer-2').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/source PDF printed no answer key/i)).toBeTruthy();
  });

  it('restores the results screen after a reload', async () => {
    render(<App />);
    await startRound();
    for (let at = 0; at < 3; at += 1) {
      fireEvent.click(screen.getByTestId('quiz-answer-1'));
      await advance();
    }
    await screen.findByText('No score — by design.');

    await reload();
    expect(await screen.findByText('No score — by design.')).toBeTruthy();
    expect(screen.getByText('Your answers')).toBeTruthy();
  });

  it('resumes the saved clock instead of handing out a fresh one', async () => {
    saveSession({
      version: QUIZ_SESSION_VERSION,
      setup: { ...DEFAULT_QUIZ_SETUP, timerMode: 'question', cardSeconds: 60 },
      phase: 'run',
      deckIds: ['twk-00001', 'tiu-00001', 'tkp-00001'],
      index: 0, selected: null, answers: [], combo: 0,
      timerLeft: 42,
    });
    render(<App />);
    expect(await screen.findByTestId('quiz-timer')).toBeTruthy();
    expect(screen.getByTestId('quiz-timer').textContent).toContain('42s');
  });

  it('gives a NEW round a full clock, not the saved one', async () => {
    saveSession({
      version: QUIZ_SESSION_VERSION,
      setup: { ...DEFAULT_QUIZ_SETUP, timerMode: 'question', cardSeconds: 60 },
      phase: 'run',
      deckIds: ['twk-00001', 'tiu-00001', 'tkp-00001'],
      index: 0, selected: null, answers: [], combo: 0,
      timerLeft: 42,
    });
    render(<App />);
    await screen.findByTestId('quiz-timer');
    fireEvent.click(screen.getByTestId('button-quit-quiz'));
    await screen.findByTestId('quiz-setup');
    await startRound();
    expect(screen.getByTestId('quiz-timer').textContent).toContain('60s');
  });

  it('Exit leaves the round and does not resume it on the next load', async () => {
    render(<App />);
    await startRound();
    fireEvent.click(screen.getByTestId('button-quit-quiz'));
    expect(await screen.findByTestId('quiz-setup')).toBeTruthy();

    await reload();
    expect(await screen.findByTestId('quiz-setup')).toBeTruthy();
    expect(screen.queryByTestId('quiz-card')).toBeNull();
  });

  it('restores the setup choices too', async () => {
    render(<App />);
    await screen.findByTestId('quiz-setup');
    fireEvent.click(screen.getByRole('button', { name: /^TWK \(/ }));
    fireEvent.click(screen.getByTestId('quiz-mode-scored'));

    await reload();

    expect(await screen.findByTestId('quiz-mode-scored')).toBeTruthy();
    expect(screen.getByTestId('quiz-mode-scored').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^TWK \(/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('falls back to setup when the saved questions are gone from the bank', async () => {
    saveSession({
      version: QUIZ_SESSION_VERSION,
      setup: DEFAULT_QUIZ_SETUP,
      phase: 'run',
      deckIds: ['twk-99999'],
      index: 0, selected: null, answers: [], combo: 0, timerLeft: 30,
    });
    render(<App />);
    expect(await screen.findByTestId('quiz-setup')).toBeTruthy();
    expect(screen.queryByTestId('quiz-card')).toBeNull();
  });

  it('shrugs off corrupt storage instead of crashing', async () => {
    localStorage.setItem(QUIZ_SESSION_KEY, '{not json at all');
    render(<App />);
    expect(await screen.findByTestId('quiz-setup')).toBeTruthy();
  });

  it('sends the old /cpns bookmark to /quiz', async () => {
    navigate('/cpns');
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe('/quiz'));
    expect(await screen.findByTestId('quiz-setup')).toBeTruthy();
  });

  it('keeps the vocabulary quiz reachable at /jlpt-quiz', async () => {
    navigate('/jlpt-quiz?setup=casual');
    render(<App />);
    expect(await screen.findByTestId('quiz-setup')).toBeTruthy();
    expect(window.location.pathname).toBe('/jlpt-quiz');
  });
});

describe('clampInt', () => {
  it('sandwiches a value between min and max', () => {
    expect(clampInt(45, 5, 600)).toBe(45);
    expect(clampInt(9999, 5, 600)).toBe(600);
    expect(clampInt(1, 5, 600)).toBe(5);
    expect(clampInt(5, 5, 600)).toBe(5);
    expect(clampInt(600, 5, 600)).toBe(600);
  });

  it('rounds decimals rather than rejecting them', () => {
    expect(clampInt(45.6, 5, 600)).toBe(46);
    expect(clampInt(45.4, 5, 600)).toBe(45);
  });

  it('falls back to the minimum for non-finite input', () => {
    expect(clampInt(Number.NaN, 5, 600)).toBe(5);
    expect(clampInt(Number.POSITIVE_INFINITY, 5, 600)).toBe(5);
  });
});
