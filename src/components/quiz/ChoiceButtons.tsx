/**
 * Option list — same buttons as the vocabulary quiz (numbered badge, hover lift,
 * coloured reveal, ✓/✗), but driven by the item's own fixed options.
 *
 * Three reveal behaviours, because CPNS has three kinds of item:
 *   binary   green on the key, red on a wrong pick, ✓ / ✗
 *   weighted no "wrong" — green on the strongest option, points on every option
 *   none     no key exists, so the pick is highlighted neutrally and nothing is
 *            marked right or wrong
 *
 * The badge shows the printed letter (A–E), not the position, because the answer
 * key and the TKP ranking both speak in letters. Options render in source order.
 */

import { Check, X } from 'lucide-react';
import { bestWeightedKey, rankOf, type QuizItem } from '@/lib/quizItem';

type Props = {
  item: QuizItem;
  /** The picked letter, 'TIMEOUT', or null while unanswered. */
  selected: string | null;
  onPick: (key: string) => void;
  /** Let users revise an answer after navigating back to the question. */
  allowChange?: boolean;
};

export function ChoiceButtons({ item, selected, onPick, allowChange = false }: Props) {
  const revealed = selected !== null;
  const best = item.scoring === 'weighted' ? bestWeightedKey(item) : '';

  return (
    <div className="grid gap-3">
      {item.options.map((option, at) => {
        const picked = selected === option.key;
        const isKey = item.scoring === 'binary' && option.key === item.answerKey;
        const isBest = item.scoring === 'weighted' && option.key === best;
        const showRight = revealed && (isKey || isBest);
        const showWrong = revealed && picked && item.scoring === 'binary' && !isKey;

        let tone = 'border-border';
        if (showRight) tone = 'border-[hsl(var(--secondary))] bg-[hsl(var(--secondary)/.13)]';
        else if (showWrong) tone = 'border-[hsl(var(--accent))] bg-[hsl(var(--accent)/.14)]';
        else if (revealed && picked) tone = 'border-[hsl(var(--secondary))] bg-[hsl(var(--secondary)/.10)]';

        const position = rankOf(item, option.key);

        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onPick(option.key)}
            disabled={revealed && !allowChange}
            aria-pressed={picked}
            data-testid={`quiz-answer-${at + 1}`}
            data-letter={option.key}
            className={`group flex min-h-14 items-start gap-4 rounded-xl border p-4 text-left text-sm font-medium transition-all ${tone} ${
              revealed && !allowChange ? 'cursor-default' : 'hover:-translate-y-0.5 hover:border-[hsl(var(--secondary))]'
            }`}
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted font-mono text-xs font-bold text-muted-foreground group-hover:bg-[hsl(var(--secondary)/.15)]">
              {option.key}
            </span>
            <span className="flex-1 whitespace-pre-line leading-6">{option.text}</span>
            {revealed && option.points !== null && (
              <span className="mono-label shrink-0 rounded-full bg-muted px-2 py-1 text-[10px] font-bold text-muted-foreground">
                {option.points} pts{position ? ` · #${position}` : ''}
              </span>
            )}
            {showRight && <Check size={17} className="mt-0.5 shrink-0 text-[hsl(var(--secondary))]" />}
            {showWrong && <X size={17} className="mt-0.5 shrink-0 text-[hsl(var(--accent))]" />}
          </button>
        );
      })}
    </div>
  );
}
