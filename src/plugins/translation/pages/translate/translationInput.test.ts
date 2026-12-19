import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslationInput } from './translationInput';

afterEach(() => vi.useRealTimers());

describe('translation input', () => {
  it('cancels a pending request on the next pinyin composition and translates once after commit', () => {
    vi.useFakeTimers();
    const translate = vi.fn();
    const invalidate = vi.fn();
    const input = createTranslationInput(translate, invalidate);
    input.schedule('你');
    vi.advanceTimersByTime(450);
    input.start();
    input.schedule('你hao');
    vi.advanceTimersByTime(1000);
    expect(translate).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledTimes(2);
    input.end('你好');
    input.schedule('你好');
    vi.advanceTimersByTime(499);
    expect(translate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it('handles a missing final input event and cancels on clear or hide', () => {
    vi.useFakeTimers();
    const translate = vi.fn();
    const input = createTranslationInput(translate, vi.fn());
    input.start();
    input.end('中文');
    vi.runAllTimers();
    input.schedule('pending');
    input.schedule('');
    vi.runAllTimers();
    input.start();
    input.reset();
    input.end('stale');
    vi.runAllTimers();
    expect(translate).toHaveBeenCalledTimes(1);
  });
});
