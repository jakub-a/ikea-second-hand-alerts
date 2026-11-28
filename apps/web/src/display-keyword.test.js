import { describe, expect, it } from 'vitest';
import { displayKeyword } from './display-keyword.js';

describe('displayKeyword', () => {
  it('capitalises the first letter only', () => {
    expect(displayKeyword('kallax')).toBe('Kallax');
    expect(displayKeyword('billy shelf')).toBe('Billy shelf');
    expect(displayKeyword('łóżko')).toBe('Łóżko');
  });

  it('leaves an already capitalised word unchanged', () => {
    expect(displayKeyword('Kallax')).toBe('Kallax');
    expect(displayKeyword('TRÅDFRI')).toBe('TRÅDFRI');
  });

  it('keeps an empty value empty', () => {
    expect(displayKeyword('')).toBe('');
    expect(displayKeyword(null)).toBe('');
  });
});
