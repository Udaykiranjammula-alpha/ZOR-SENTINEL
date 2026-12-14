// The API client and socket use `window.setTimeout`/`clearTimeout`. Node has
// the same timer functions, so expose the global object as `window` for tests.
if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
  Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });
}
