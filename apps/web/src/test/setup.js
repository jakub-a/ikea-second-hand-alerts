import '@testing-library/jest-dom/vitest';

if (typeof CSS === 'undefined') {
  globalThis.CSS = { supports: () => false };
} else if (typeof CSS.supports !== 'function') {
  CSS.supports = () => false;
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
