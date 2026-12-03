import { afterEach, describe, expect, it, vi } from 'vitest';
import { quickToolsSearchProvider } from './searchProvider';

const search = async (query: string) =>
  (await quickToolsSearchProvider.search(query))[0].items;

afterEach(() => vi.unstubAllGlobals());

describe('quick tools search', () => {
  it('evaluates arithmetic when dynamic JavaScript evaluation is blocked', async () => {
    vi.stubGlobal('Function', () => {
      throw new EvalError('Blocked by Content Security Policy');
    });

    expect((await search('计算 12 × (3 + 4)'))[0]?.content).toBe('84');
    expect((await search('2 ** 3 ** 2 % 10 + 4 / -2'))[0]?.content).toBe('0');
    expect(await search('2 + (3')).toEqual([]);
    expect(await search(') ** 0')).toEqual([]);
    expect(await search('1 / 0')).toEqual([]);
  });

  it('matches Chinese currency aliases around a connector without spaces', async () => {
    const fetchRate = vi.fn(async () =>
      Response.json({ rate: 7, date: '2026-12-01' })
    );
    vi.stubGlobal('fetch', fetchRate);

    const [result] = await search('100美元转人民币');
    expect(result?.title).toBe('100 USD = 700 CNY');
    expect(fetchRate).toHaveBeenCalledWith(
      'https://api.frankfurter.dev/v2/rate/USD/CNY',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('returns a status result if the exchange-rate request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')));

    expect((await search('100 USD CNY'))[0]?.metadata?.action).toBe('status');
    expect((await search('2 kg g'))[0]?.content).toBe('2000 g');
  });
});
