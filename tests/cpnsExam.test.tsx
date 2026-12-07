import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

// A tiny, deterministic bank for the exam:
//   twk-00001 keyed (binary) · twk-00002 no key (must be excluded from the deck)
//   tiu-00001 keyed, four options (binary) · tkp-00001 weighted by TKP scores
//   tkp-00002 weighted by answer rank alone (points stay null)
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
      answer: 'B', answerText: '18 Agustus 1945', explanation: 'Teks proklamasi dibacakan pada 18 Agustus 1945.',
    },
    {
      ...base, id: 'twk-00002', category: 'TWK',
      question: 'Soal TWK tanpa kunci — tidak boleh masuk ujian.',
      choices: [
        { label: 'A', text: 'Satu' }, { label: 'B', text: 'Dua' },
        { label: 'C', text: 'Tiga' }, { label: 'D', text: 'Empat' },
        { label: 'E', text: 'Lima' },
      ],
      needsReview: true, reviewReason: 'no_answer_key',
    },
    {
      ...base, id: 'tiu-00001', category: 'TIU',
      question: '2, 4, 8, 16, …',
      choices: [
        { label: 'A', text: '18' }, { label: 'B', text: '24' },
        { label: 'C', text: '32' }, { label: 'D', text: '36' },
      ],
      answer: 'C', answerText: '32', explanation: 'Setiap suku dikali dua.',
    },
    {
      ...base, id: 'tkp-00001', category: 'TKP',
      question: 'Rekan kerja meminta bantuan saat tenggat Anda padat.',
      choices: [
        { label: 'A', text: 'Menolak' }, { label: 'B', text: 'Membantu' },
        { label: 'C', text: 'Menunda' }, { label: 'D', text: 'Melapor' },
        { label: 'E', text: 'Mengabaikan' },
      ],
      tkpScores: 'A=2,B=5,C=3,D=4,E=1', explanation: 'Membantu tanpa mengorbankan tenggat sendiri.',
    },
    {
      ...base, id: 'tkp-00002', category: 'TKP',
      question: 'Pimpinan memberi arahan yang berbeda dari keputusan rapat.',
      choices: [
        { label: 'A', text: 'Mengabaikan' }, { label: 'B', text: 'Langsung eksekusi' },
        { label: 'C', text: 'Menanyakan keputusan' }, { label: 'D', text: 'Menunda' },
        { label: 'E', text: 'Mengonfirmasi ke pimpinan' },
      ],
      answerRank: 'ECDBA',
    },
  ];
  return {
    cpnsQuestions: questions,
    hasCpnsBank: true,
    cpnsCategories: ['TIU', 'TKP', 'TWK'],
    cpnsScoreable: questions.filter((question) => question.answer !== ''),
    cpnsCountByCategory: () => ({
      TIU: { total: 1, scoreable: 1 }, TKP: { total: 2, scoreable: 0 }, TWK: { total: 2, scoreable: 1 },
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
const { EXAM_SESSION_KEY } = await import('@/lib/cpnsExamSession');

function navigate(path: string) {
  window.history.pushState({}, '', path);
}

async function startExam() {
  fireEvent.click(await screen.findByTestId('button-start-exam'));
  return screen.findByTestId('exam-counter');
}

beforeEach(() => {
  resetFake();
  fake.uid = 'learner';
  window.localStorage.clear();
  window.sessionStorage.clear();
  navigate('/quiz?setup=exam');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CPNS exam mode at /quiz?setup=exam', () => {
  it('shows the setup with keyed counts, paper size and its clock', async () => {
    render(<App />);
    expect(await screen.findByTestId('exam-setup')).toBeTruthy();

    // Four of the five fixture questions carry a key; the unkeyed TWK is out.
    expect(screen.getByTestId('exam-preview-count').textContent).toContain('4 questions');
    expect(screen.getByTestId('exam-preview-time').textContent).toContain('5 minutes');
    expect(screen.getByTestId('exam-cat-ALL').textContent).toContain('4');
    expect(screen.getByTestId('exam-cat-TWK').textContent).toContain('1');
    expect(screen.getByTestId('button-start-exam')).toBeTruthy();
  });

  it('is reachable from the practice quiz setup', async () => {
    navigate('/quiz');
    render(<App />);
    const link = await screen.findByTestId('link-exam-mode');
    expect(link.getAttribute('href')).toBe('/quiz?setup=exam');
  });

  it('runs the paper with the exam header, clock, options and grid', async () => {
    render(<App />);
    const counter = await startExam();

    expect(counter.textContent).toBe('Question 1 of 4');
    expect(screen.getByTestId('exam-badge').textContent).toBe('TWK');
    expect(screen.getByText('CPNS SKD Official Real Exam — TWK · TIU · TKP')).toBeTruthy();
    expect(screen.getByText('UUD 1945 disahkan pada tanggal …')).toBeTruthy();

    const clock = screen.getByTestId('exam-clock');
    expect(/^\d{2}:\d{2}$/.test(clock.textContent ?? '')).toBe(true);
    // 4 questions × 1.2 min → 5 minutes on the clock.
    expect(clock.textContent).toContain('05:00');

    // The unkeyed TWK question never reaches the paper.
    expect(screen.queryByText('Soal TWK tanpa kunci — tidak boleh masuk ujian.')).toBeNull();

    // Printed letters, one button per option, five on this question.
    expect(screen.getByTestId('exam-option-A')).toBeTruthy();
    expect(screen.getByTestId('exam-option-E')).toBeTruthy();
    expect(screen.queryByTestId('exam-option-F')).toBeNull(); // no sixth option

    // Shortcut bar advertises the deck's widest option set.
    const shortcuts = screen.getByTestId('exam-shortcuts').textContent ?? '';
    expect(shortcuts).toContain('Select Option');
    expect(shortcuts).toContain('M');
    expect(shortcuts).toContain('→');

    // Grid covers the whole deck; Next is disabled at the end only.
    expect(screen.getByTestId('exam-grid-4')).toBeTruthy();
    expect((screen.getByTestId('exam-prev') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('exam-next') as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByTestId('exam-answered').textContent).toBe('0 / 4 answered');
  });

  it('lets you pick, re-pick, mark and navigate by mouse and keyboard', async () => {
    render(<App />);
    await startExam();

    // Pick, then change the answer — an exam pick is not one-shot.
    fireEvent.click(screen.getByTestId('exam-option-A'));
    expect(screen.getByTestId('exam-answered').textContent).toBe('1 / 4 answered');
    fireEvent.click(screen.getByTestId('exam-option-C'));
    expect(screen.getByTestId('exam-answered').textContent).toBe('1 / 4 answered');
    expect(screen.getByTestId('exam-option-C').className).toContain('ring-2');
    expect(screen.getByTestId('exam-option-A').className).not.toContain('ring-2');

    // Keyboard: 1..n picks the printed option, M marks, arrows move.
    fireEvent.keyDown(window, { key: '2' });
    expect(screen.getByTestId('exam-option-B').className).toContain('ring-2');

    fireEvent.keyDown(window, { key: 'm' });
    expect(screen.getByTestId('exam-grid-1').className).toContain('amber-500/20');
    expect(screen.getByTestId('exam-mark').textContent).toContain('Review Marked');

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByTestId('exam-counter').textContent).toBe('Question 2 of 4');
    expect(screen.getByTestId('exam-badge').textContent).toBe('TIU');

    // The grid jumps straight to a question; Previous walks back.
    fireEvent.click(screen.getByTestId('exam-grid-4'));
    expect(screen.getByTestId('exam-counter').textContent).toBe('Question 4 of 4');
    fireEvent.click(screen.getByTestId('exam-prev'));
    expect(screen.getByTestId('exam-counter').textContent).toBe('Question 3 of 4');

    // A submit the user cancels keeps the paper running.
    window.confirm = (() => false) as unknown as typeof window.confirm;
    fireEvent.click(screen.getByTestId('exam-submit'));
    expect(screen.getByTestId('exam-counter')).toBeTruthy();
    expect(screen.queryByTestId('exam-result')).toBeNull();
  });

  it('submits on confirm and shows the verdict plus the full review', async () => {
    render(<App />);
    await startExam();

    // Answer question 1 correctly (key B) and leave the rest blank.
    fireEvent.click(screen.getByTestId('exam-option-B'));
    window.confirm = (() => true) as unknown as typeof window.confirm;
    fireEvent.click(screen.getByTestId('exam-submit'));

    expect(await screen.findByTestId('exam-result')).toBeTruthy();
    // Binary deck = TWK + TIU; one right of two, unanswered counts against you.
    expect(screen.getByText('50')).toBeTruthy();
    expect(screen.getByText('% · 1/2 correct')).toBeTruthy();
    expect(screen.getByText(/1 of 4 questions answered, 3 unanswered\./)).toBeTruthy();
    expect(screen.getByText(/TKP: 0\/5 points\./)).toBeTruthy();

    // Per-category breakdown (binary categories only).
    expect(screen.getByTestId('exam-breakdown-TWK').textContent).toBe('TWK 1/1');
    expect(screen.getByTestId('exam-breakdown-TIU').textContent).toBe('TIU 0/1');

    // All four questions are in the review, with your pick and the key.
    const first = screen.getByTestId('exam-review-1');
    expect(within(first).getByText('your pick')).toBeTruthy();
    expect(within(first).getByText('key B')).toBeTruthy();
    expect(within(first).getByText('Explanation')).toBeTruthy();
    expect(within(first).getByText('Teks proklamasi dibacakan pada 18 Agustus 1945.')).toBeTruthy();
    expect(screen.getByTestId('exam-review-4')).toBeTruthy();

    // The unkeyed question stayed out of the paper entirely.
    expect(screen.queryByText(/Soal TWK tanpa kunci/)).toBeNull();

    // The submitted run survives a reload on the result screen.
    const saved = JSON.parse(window.localStorage.getItem(EXAM_SESSION_KEY) ?? 'null');
    expect(saved?.phase).toBe('result');
    expect(saved?.deckIds).toEqual(['twk-00001', 'tiu-00001', 'tkp-00001', 'tkp-00002']);
  });

  it('filters the review by unanswered and by wrong answers', async () => {
    render(<App />);
    await startExam();

    // Q1 wrong (A ≠ B), Q2 right (C), Q3/Q4 unanswered.
    fireEvent.click(screen.getByTestId('exam-option-A'));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.click(screen.getByTestId('exam-option-C'));
    window.confirm = (() => true) as unknown as typeof window.confirm;
    fireEvent.click(screen.getByTestId('exam-submit'));
    await screen.findByTestId('exam-result');

    expect(screen.getByTestId('exam-filter-wrong').textContent).toBe('Wrong (1)');
    expect(screen.getByTestId('exam-filter-unanswered').textContent).toBe('Unanswered (2)');

    fireEvent.click(screen.getByTestId('exam-filter-unanswered'));
    expect(screen.queryByTestId('exam-review-1')).toBeNull();
    expect(screen.getByTestId('exam-review-3')).toBeTruthy();
    expect(screen.getByTestId('exam-review-4')).toBeTruthy();

    fireEvent.click(screen.getByTestId('exam-filter-wrong'));
    expect(screen.getByTestId('exam-review-1')).toBeTruthy();
    expect(screen.queryByTestId('exam-review-3')).toBeNull();

    fireEvent.click(screen.getByTestId('exam-filter-all'));
    expect(screen.getByTestId('exam-review-2')).toBeTruthy();
  });

  it('restores a run after reload with answers, clock and the restored note', async () => {
    const first = render(<App />);
    await startExam();
    fireEvent.click(screen.getByTestId('exam-option-B')); // Q1 pick: B
    fireEvent.keyDown(window, { key: 'm' }); // mark Q1 while it is current
    fireEvent.keyDown(window, { key: 'ArrowRight' }); // move on to Q2
    first.unmount();

    render(<App />);
    expect(await screen.findByTestId('exam-restored-note')).toBeTruthy();
    expect(screen.getByTestId('exam-counter').textContent).toBe('Question 2 of 4');
    expect(screen.getByTestId('exam-answered').textContent).toBe('1 / 4 answered');
    // The marked first question keeps its amber grid cell.
    expect(screen.getByTestId('exam-grid-1').className).toContain('amber-500/20');

    // Jump back to Q1: the restored pick is still on the button.
    fireEvent.click(screen.getByTestId('exam-grid-1'));
    expect(screen.getByTestId('exam-option-B').className).toContain('ring-2');

    // "Got it" dismisses the note without touching the run.
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByTestId('exam-restored-note')).toBeNull();
    expect(screen.getByTestId('exam-counter').textContent).toBe('Question 1 of 4');
  });

  it('drops an unresumable run instead of half-restoring it', async () => {
    window.localStorage.setItem(
      EXAM_SESSION_KEY,
      JSON.stringify({
        version: 1,
        setup: { category: 'ALL', size: 100 },
        phase: 'run',
        deckIds: ['twk-00001', 'missing-question'],
        index: 0,
        answers: { 'twk-00001': 'B' },
        marked: {},
        secondsLeft: 300,
        savedAt: new Date().toISOString(),
      }),
    );

    render(<App />);
    expect(await screen.findByTestId('exam-setup')).toBeTruthy();
    expect(screen.queryByTestId('exam-restored-note')).toBeNull();
    expect(window.localStorage.getItem(EXAM_SESSION_KEY)).toBeNull();
  });
});
