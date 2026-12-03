import { describe, expect, it } from 'vitest';
import { parseJSONLoose } from './client';

describe('parseJSONLoose', () => {
  it('parses a fenced JSON object', () => {
    const raw = '```json\n{"translation":"你好","tags":["a","b"]}\n```';
    expect(parseJSONLoose<{ translation: string; tags: string[] }>(raw)).toEqual({
      translation: '你好',
      tags: ['a', 'b'],
    });
  });

  it('extracts an object surrounded by prose', () => {
    const raw = '下面是结果：\n{"ok":true,"n":1}\n希望有帮助。';
    expect(parseJSONLoose<{ ok: boolean; n: number }>(raw)).toEqual({ ok: true, n: 1 });
  });

  it('extracts an array surrounded by prose', () => {
    const raw = 'Result:\n[{"id":"a"},{"id":"b"}]\nDone.';
    expect(parseJSONLoose<Array<{ id: string }>>(raw)).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  it('tolerates trailing commas', () => {
    expect(parseJSONLoose<{ a: number }>('{"a":1,}')).toEqual({ a: 1 });
  });

  it('throws on non-JSON output', () => {
    expect(() => parseJSONLoose('not json at all')).toThrow('无法解析');
  });
});
