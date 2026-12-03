import { describe, expect, it } from 'vitest';
import { assertSafeRelative } from './webdav';

describe('assertSafeRelative', () => {
  it('keeps normal nested paths', () => {
    expect(assertSafeRelative('books/abc.epub')).toBe('books/abc.epub');
    expect(assertSafeRelative('./books//abc.epub')).toBe('books/abc.epub');
  });

  it('rejects parent segments', () => {
    expect(() => assertSafeRelative('../evil')).toThrow('..');
    expect(() => assertSafeRelative('books/../../evil')).toThrow('..');
  });

  it('rejects encoded separators and traversal', () => {
    expect(() => assertSafeRelative('%2e%2e/evil')).toThrow('..');
    expect(() => assertSafeRelative('books%2f..%2fevil')).toThrow('..');
    expect(() => assertSafeRelative('books%5c..%5cevil')).toThrow('..');
  });

  it('rejects double-encoded traversal', () => {
    expect(() => assertSafeRelative('%252e%252e/evil')).toThrow('..');
    expect(() => assertSafeRelative('books%252f..%252fevil')).toThrow('..');
  });

  it('rejects backslashes, NUL and malformed encoding', () => {
    expect(() => assertSafeRelative('books\\evil')).toThrow('非法字符');
    expect(() => assertSafeRelative('books/\0evil')).toThrow('非法字符');
    expect(() => assertSafeRelative('books/%zz')).toThrow('编码');
  });
});
