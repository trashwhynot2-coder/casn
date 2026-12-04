/**
 * A "type your own number" field, following the same pattern as the vocabulary
 * quiz's custom-card-count box.
 *
 * The important idea: keep TWO pieces of state.
 *   draft  — the raw string in the box, so the user can clear it, paste, or type
 *            a leading zero without the input fighting them
 *   value  — the clamped integer the app actually uses
 *
 * `min` / `max` on an <input type="number"> are only hints: they produce a
 * validation tooltip on submit, but onChange still fires with out-of-range text
 * and pasting bypasses them. So the clamp here is what really enforces the range.
 *
 * onBlur snaps the visible text back to the committed value, so the box never
 * claims a number the app is not going to use.
 */

export function clampInt(raw: number, min: number, max: number): number {
  if (!Number.isFinite(raw)) return min;
  return Math.min(Math.max(Math.round(raw), min), max);
}

type Props = {
  /** Links the <label> to the input for click-to-focus and screen readers. */
  id: string;
  min: number;
  max: number;
  /** Raw string currently in the box (owned by the parent). */
  draft: string;
  /** Clamped integer the app uses (owned by the parent). */
  value: number;
  onDraft: (raw: string) => void;
  onValue: (next: number) => void;
  /** Trailing explanation, e.g. "seconds per question, 5–600". */
  hint: string;
  label?: string;
  testId?: string;
};

export function NumberField({
  id, min, max, draft, value, onDraft, onValue, hint, label = 'Custom', testId,
}: Props) {
  return (
    <div className="mt-3 flex items-center gap-3">
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">{label}</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={draft}
        onChange={(event) => {
          const raw = event.target.value;
          onDraft(raw);
          const next = Number(raw);
          // Number('') is 0, not NaN — the `raw &&` guard stops an empty box from
          // committing the minimum while the user is mid-edit.
          if (raw && Number.isFinite(next)) onValue(clampInt(next, min, max));
        }}
        onBlur={() => { if (draft) onDraft(String(value)); }}
        placeholder={`${min}–${max}`}
        className="h-10 w-28 rounded-xl border border-border bg-background px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-[hsl(var(--secondary)/.35)]"
        data-testid={testId}
      />
      <span className="text-xs text-muted-foreground">{hint}</span>
    </div>
  );
}
