/** Coordinate Element Plus's compositionend and final input events. */
export function createTranslationInput(
  translate: () => void,
  invalidate: () => void
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let composing = false;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
    invalidate();
  }

  function schedule(value: string) {
    if (composing) return;
    cancel();
    if (!value.trim()) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!composing) translate();
    }, 500);
  }

  return {
    schedule,
    get composing() {
      return composing;
    },
    start() {
      composing = true;
      cancel();
    },
    end(value: string) {
      if (!composing) return;
      composing = false;
      schedule(value);
    },
    reset() {
      composing = false;
      cancel();
    }
  };
}
