/**
 * Quiz shell — the presentational half of the vocabulary quiz, with the
 * vocabulary-specific bits removed so any question bank can drive it.
 *
 * Owns: round header, timer badge, mute button, exit link, progress bar and the
 * animated card container. Knows nothing about where options come from or what
 * "correct" means — that is the adapter's job (see src/lib/quizItem.ts).
 *
 * Class names and data-testids are kept identical to the original quiz so the
 * look, feel and existing selectors carry over unchanged.
 */

import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { Clock3, X } from 'lucide-react';
import { SoundMuteButton } from '@/components/SoundSettings';
import type { QuizTimerState } from '@/components/quiz/useQuizTimer';

type Props = {
  /** e.g. "TWK · practice" — shown after "Live round /". */
  roundLabel: string;
  index: number;
  total: number;
  /** 0–100. */
  progress: number;
  timer: QuizTimerState | null;
  /** True once answered — dims the per-question timer like the original does. */
  timerPaused?: boolean;
  exitHref: string;
  /**
   * Leave the round in-place. Needed when the quiz owns its phase as local state:
   * a <Link> to the current path is a no-op, so Exit would silently do nothing.
   */
  onExit?: () => void;
  /** Word shown in the counter: "Card" for vocab, "Question" for CPNS. */
  unit?: string;
  children: ReactNode;
  /** Optional question-navigation panel shown beside the card on wide screens. */
  sidebar?: ReactNode;
};

export function QuizFrame({
  roundLabel, index, total, progress, timer, timerPaused = false, exitHref, onExit, unit = 'Question', children, sidebar,
}: Props) {
  return (
    <div className={`mx-auto px-5 py-8 pb-28 md:px-10 md:py-14 md:pb-12 ${sidebar ? 'max-w-[1200px]' : 'max-w-[900px]'}`}>
      <div className="sticky top-3 z-30 mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card/95 p-4 shadow-md backdrop-blur">
        <div>
          <p className="mono-label text-muted-foreground">Live round / {roundLabel}</p>
          <p className="mt-2 text-sm font-bold">
            {unit} {String(index + 1).padStart(2, '0')} <span className="font-normal text-muted-foreground">of {total}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {timer && (
            <span
              className={`mono-label flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-bold ${
                timer.urgent && !timerPaused
                  ? 'border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.14)] text-[hsl(var(--accent))]'
                  : 'border-border text-muted-foreground'
              }`}
              data-testid="quiz-timer"
            >
              <Clock3 size={14} /> {timer.label}
            </span>
          )}
          <SoundMuteButton mode="quiz" />
          {onExit ? (
            <button
              type="button"
              onClick={onExit}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted"
              data-testid="button-quit-quiz"
            >
              <X size={15} /> Exit
            </button>
          ) : (
            <Link
              href={exitHref}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted"
              data-testid="button-quit-quiz"
            >
              <X size={15} /> Exit
            </Link>
          )}
        </div>
      </div>

      <div className="mb-10 h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-[hsl(var(--accent))] transition-[width] duration-500"
          style={{ width: `${Math.max(progress, 5)}%` }}
        />
      </div>

      {sidebar ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
          <section className="animate-pop rounded-[1.75rem] border border-border bg-card p-6 md:p-12" data-testid="quiz-card">
            {children}
          </section>
          <aside>{sidebar}</aside>
        </div>
      ) : (
        <section className="animate-pop rounded-[1.75rem] border border-border bg-card p-6 md:p-12" data-testid="quiz-card">
          {children}
        </section>
      )}
    </div>
  );
}
