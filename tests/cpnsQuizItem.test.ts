import { describe, expect, it } from 'vitest';
import { cpnsQuestions } from '@/lib/cpnsBank';
import { bestWeightedKey, cpnsQuizItem, isJudgeable, rankOf } from '@/lib/quizItem';

/**
 * The contract that makes the CPNS bank safe to run through the quiz shell:
 * options are the question's own printed A–E, in source order, and a question
 * with no key is never judgeable.
 */
describe('CPNS quiz item adapter', () => {
  it('has a bank to work with', () => {
    expect(cpnsQuestions.length).toBeGreaterThan(1000);
  });

  it('copies every option verbatim, in printed order, and invents none', () => {
    for (const question of cpnsQuestions) {
      const item = cpnsQuizItem(question);
      expect(item.options.length).toBe(question.choices.length);
      expect(item.options.map((option) => option.key)).toEqual(question.choices.map((choice) => choice.label));
      expect(item.options.map((option) => option.text)).toEqual(question.choices.map((choice) => choice.text));
    }
  });

  it('never marks a keyless question as judgeable', () => {
    for (const question of cpnsQuestions) {
      const item = cpnsQuizItem(question);
      if (item.scoring === 'none') {
        expect(item.answerKey).toBe('');
        expect(isJudgeable(item)).toBe(false);
      }
      if (isJudgeable(item)) expect(item.answerKey).not.toBe('');
    }
  });

  it('classifies scoring from what the source actually printed', () => {
    for (const question of cpnsQuestions) {
      const item = cpnsQuizItem(question);
      const weighted = item.options.some((option) => option.points !== null) || question.answerRank !== '';
      if (weighted) expect(item.scoring).toBe('weighted');
      else if (question.answer !== '') expect(item.scoring).toBe('binary');
      else expect(item.scoring).toBe('none');
    }
  });

  it('only calls an item binary when its key is one of its own options', () => {
    for (const question of cpnsQuestions) {
      const item = cpnsQuizItem(question);
      if (item.scoring !== 'binary') continue;
      expect(item.options.map((option) => option.key)).toContain(item.answerKey);
    }
  });

  it('reads the TKP ranking head as the strongest option', () => {
    const item = cpnsQuizItem({
      id: 'tkp-00001', category: 'TKP', sourceFile: 'x.pdf', page: '1', number: '1',
      question: 'Anda diminta memimpin tim yang sedang berkonflik.',
      choices: [
        { label: 'A', text: 'Menunda' }, { label: 'B', text: 'Melapor' },
        { label: 'C', text: 'Mediasi' }, { label: 'D', text: 'Membiarkan' },
        { label: 'E', text: 'Mengambil alih' },
      ],
      answer: '', answerText: '', answerRank: 'CEDAB',
      tkpScores: 'A=2,B=3,C=5,D=1,E=4', explanation: '', needsReview: false, reviewReason: '',
    });
    expect(item.scoring).toBe('weighted');
    expect(bestWeightedKey(item)).toBe('C');
    expect(rankOf(item, 'C')).toBe(1);
    expect(rankOf(item, 'B')).toBe(5);
    expect(rankOf(item, 'A')).toBe(4);
    expect(item.options.map((option) => option.points)).toEqual([2, 3, 5, 1, 4]);
    // Weighted items are not right/wrong, so they stay out of a percentage.
    expect(isJudgeable(item)).toBe(false);
  });

  it('falls back to the highest weight when no ranking was printed', () => {
    const item = cpnsQuizItem({
      id: 'tkp-00002', category: 'TKP', sourceFile: 'x.pdf', page: '2', number: '2',
      question: 'Rekan kerja meminta bantuan.',
      choices: [{ label: 'A', text: 'Menolak' }, { label: 'B', text: 'Membantu' }],
      answer: '', answerText: '', answerRank: '',
      tkpScores: 'A=1,B=5', explanation: '', needsReview: false, reviewReason: '',
    });
    expect(bestWeightedKey(item)).toBe('B');
    expect(rankOf(item, 'A')).toBeNull();
  });

  it('treats a keyless, unweighted question as practice only', () => {
    const item = cpnsQuizItem({
      id: 'twk-00001', category: 'TWK', sourceFile: 'SOAL TWK.pdf', page: '12', number: '3',
      question: 'UUD 1945 disahkan pada tanggal …',
      choices: [
        { label: 'A', text: '17 Agustus 1945' }, { label: 'B', text: '18 Agustus 1945' },
        { label: 'C', text: '19 Agustus 1945' }, { label: 'D', text: '20 Agustus 1945' },
        { label: 'E', text: '21 Agustus 1945' },
      ],
      answer: '', answerText: '', answerRank: '', tkpScores: '',
      explanation: '', needsReview: true, reviewReason: 'no_answer_key',
    });
    expect(item.scoring).toBe('none');
    expect(item.source).toBe('SOAL TWK.pdf · p.12');
    expect(item.note).toBe('no_answer_key');
    expect(bestWeightedKey(item)).toBe('');
  });
});
