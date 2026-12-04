import { describe, expect, it } from 'vitest';
import { cpnsQuestions } from '@/lib/cpnsBank';
import { CPNS_DATA_BASE, cpnsPageNumber, cpnsPdfPath, cpnsPdfUrl } from '@/lib/cpnsSource';

describe('source PDF deep links', () => {
  it('encodes spaces and braces but keeps a literal + (Vite misses %2B)', () => {
    expect(cpnsPdfPath('TWK {Tes Wawasan Kebangsaan}/TWK+PEMBAHASAN.pdf'))
      .toBe('TWK%20%7BTes%20Wawasan%20Kebangsaan%7D/TWK+PEMBAHASAN.pdf');
  });

  it('builds the URL with a 1-based #page fragment', () => {
    expect(cpnsPdfUrl('TWK {Tes Wawasan Kebangsaan}/TWK+PEMBAHASAN.pdf', '19'))
      .toBe(`${CPNS_DATA_BASE}TWK%20%7BTes%20Wawasan%20Kebangsaan%7D/TWK+PEMBAHASAN.pdf#page=19`);
  });

  it('round-trips every encoded path back to the original', () => {
    for (const question of cpnsQuestions) {
      const path = cpnsPdfPath(question.sourceFile);
      expect(path).not.toBeNull();
      expect(decodeURIComponent(path as string)).toBe(question.sourceFile);
    }
  });

  it('produces a link for every row in the bank', () => {
    for (const question of cpnsQuestions) {
      const url = cpnsPdfUrl(question.sourceFile, question.page);
      expect(url).not.toBeNull();
      expect(url as string).toMatch(/^\/attached_assets\/data\/.+\.pdf(#page=\d+)?$/);
    }
  });

  it('omits the fragment when the page is unknown rather than guessing page 1', () => {
    expect(cpnsPdfUrl('a.pdf', '')).toBe(`${CPNS_DATA_BASE}a.pdf`);
    expect(cpnsPdfUrl('a.pdf', '0')).toBe(`${CPNS_DATA_BASE}a.pdf`);
    expect(cpnsPdfUrl('a.pdf', 'n/a')).toBe(`${CPNS_DATA_BASE}a.pdf`);
    expect(cpnsPdfUrl('a.pdf', -3)).toBe(`${CPNS_DATA_BASE}a.pdf`);
  });

  it('accepts numeric pages and Windows backslashes', () => {
    expect(cpnsPdfUrl('TWK {X}\\SOAL TWK.pdf', 7)).toBe(`${CPNS_DATA_BASE}TWK%20%7BX%7D/SOAL%20TWK.pdf#page=7`);
  });

  it('refuses anything that is not a safe PDF reference', () => {
    expect(cpnsPdfPath('')).toBeNull();
    expect(cpnsPdfPath('   ')).toBeNull();
    expect(cpnsPdfPath('notes.txt')).toBeNull();
    expect(cpnsPdfPath('../secrets.pdf')).toBeNull();
    expect(cpnsPdfPath('a/../../b.pdf')).toBeNull();
    expect(cpnsPdfPath('a//b.pdf')).toBeNull();
    expect(cpnsPdfPath('/a/b.pdf')).toBe('a/b.pdf');
  });

  it('reads the first page number only', () => {
    expect(cpnsPageNumber('19')).toBe(19);
    expect(cpnsPageNumber(19)).toBe(19);
    expect(cpnsPageNumber('19-21')).toBe(19);
    expect(cpnsPageNumber('')).toBe(0);
    expect(cpnsPageNumber('abc')).toBe(0);
  });

  it('leaves other path-legal punctuation alone', () => {
    expect(cpnsPdfPath("LATIHAN TKP [DAY 7] (revisi).pdf"))
      .toBe("LATIHAN%20TKP%20%5BDAY%207%5D%20(revisi).pdf");
  });
});
