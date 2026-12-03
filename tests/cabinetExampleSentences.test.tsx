import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { resetExampleCache } from '@/lib/exampleSentences';
import { vocabulary } from '@/lib/vocabulary';

vi.mock('@/lib/api', () => import('./helpers/fakeApi'));
vi.mock('@/auth/useAuth', async () => {
  const { fake } = await import('./helpers/fakeApi');
  return {
    useAuth: () => ({ user: fake.uid ? { uid: fake.uid, email: 'learner@example.com' } : null, loading: false, logout: vi.fn() }),
    AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  };
});
vi.mock('@/utils/firebase/client', () => ({ auth: {}, db: {} }));
const { fake, resetFake } = await import('./helpers/fakeApi');

const exampleFiles: Record<string, string> = {
  '/examples/manufacture.json': readFileSync('public/examples/manufacture.json', 'utf8'),
  '/examples/agriculture.json': readFileSync('public/examples/agriculture.json', 'utf8'),
};
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (exampleFiles[url]) return new Response(exampleFiles[url], { status: 200, headers: { 'content-type': 'application/json' } });
  throw new Error(`unexpected network call: ${url}`);
});

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  sessionStorage.clear();
  resetFake({ lists: [{ id: 'slot-1', name: 'My slot', wordIds: [], createdAt: '2026-01-01' }], activeId: 'slot-1' });
  fake.uid = 'learner';
  fake.sharedDecks = [];
  resetExampleCache();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetExampleCache(); });

function navigateToCabinet() {
  window.history.pushState({}, '', '/cabinet');
  render(<App />);
}

describe('example sentences on Cabinet cards', () => {
  it('keeps the Cabinet example collapsed until opened, then shows the uploaded-PDF excerpt', async () => {
    const word = vocabulary.find(item => item.expression === '用いる');
    if (!word) throw new Error('Expected built-in 用いる card in the vocabulary');
    navigateToCabinet();
    fireEvent.change(await screen.findByTestId('input-search'), { target: { value: '用いる' } });

    const card = await screen.findByTestId(`word-card-${word.id}`);
    const prefix = `cabinet-example-${word.id}`;
    const toggle = await screen.findByTestId(`${prefix}-toggle`);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(card).queryByTestId(`${prefix}-text`)).toBeNull();
    fireEvent.click(toggle);
    const source = await within(card).findByTestId(`${prefix}-source`);
    const next = within(card).queryByTestId(`${prefix}-next`);
    for (let i = 0; i < 5 && source.textContent !== 'Assembly inspection and maintenance · p.2'; i++) {
      if (!next) break;
      fireEvent.click(next);
    }
    expect(source.textContent).toBe('Assembly inspection and maintenance · p.2');
    expect(within(card).getByTestId(`${prefix}-text`).querySelector('mark.example-hit')?.textContent).toBe('用い');

    const requests = fetchMock.mock.calls.map(call => String(call[0]));
    expect(requests).toContain('/examples/manufacture.json');
    expect(requests).toContain('/examples/agriculture.json');
    expect(new Set(requests).size).toBe(2); // each sector is fetched only once
  });

  it('shows the reviewed 手続き example on its original Cabinet card', async () => {
    const word = vocabulary.find(item => item.expression === '手続き');
    if (!word) throw new Error('Expected built-in 手続き card in the vocabulary');
    navigateToCabinet();
    fireEvent.change(await screen.findByTestId('input-search'), { target: { value: '手続き' } });

    const card = await screen.findByTestId(`word-card-${word.id}`);
    const prefix = `cabinet-example-${word.id}`;
    const toggle = await screen.findByTestId(`${prefix}-toggle`);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    const source = await within(card).findByTestId(`${prefix}-source`);
    const next = within(card).queryByTestId(`${prefix}-next`);
    for (let i = 0; i < 3 && source.textContent !== '5S and work environment · p.3'; i++) {
      if (!next) break;
      fireEvent.click(next);
    }
    expect(source.textContent).toBe('5S and work environment · p.3');
    expect(within(card).getByTestId(`${prefix}-text`).querySelector('mark.example-hit')?.textContent).toBe('手続き');
    expect(within(card).queryByTestId(`${prefix}-caution`)).toBeNull();
  });

  it('finds an unverified PDF choice on a personal Cabinet word card and keeps it collapsed', async () => {
    fake.me.customWords = [{ id: 'oil-leak', expression: '油漏れ', reading: 'あぶらもれ', meaning: 'oil leak', level: 'Custom', createdAt: '2026-01-01' }];
    navigateToCabinet();
    fireEvent.change(await screen.findByTestId('input-search'), { target: { value: '油漏れ' } });
    const card = await screen.findByTestId('word-card-oil-leak');
    const prefix = 'cabinet-example-oil-leak';
    const toggle = await within(card).findByTestId(`${prefix}-toggle`);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(card).queryByTestId(`${prefix}-text`)).toBeNull();
    fireEvent.click(toggle);
    expect(await within(card).findByTestId(`${prefix}-caution`)).toBeTruthy();
    expect(within(card).getByTestId(`${prefix}-text`).querySelector('mark.example-hit')?.textContent).toContain('油漏れ');
    expect(within(card).getByTestId(`${prefix}-source`).textContent).toBe('5S and work environment · p.1');
  });

  it('leaves cards with no safe example sentence empty', async () => {
    const word = vocabulary.find(item => item.expression === '猫');
    if (!word) throw new Error('Expected built-in 猫 card in the vocabulary');
    navigateToCabinet();
    fireEvent.change(await screen.findByTestId('input-search'), { target: { value: '猫' } });
    const card = await screen.findByTestId(`word-card-${word.id}`);
    expect(within(card).queryByTestId(`${`cabinet-example-${word.id}`}-toggle`)).toBeNull();
  });
});
