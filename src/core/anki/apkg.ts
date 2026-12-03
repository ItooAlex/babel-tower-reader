import JSZip from 'jszip';
import type { AnkiConfig, VocabEntry } from '@/core/types';
import { escapeHtml, sha1 } from '@/core/util';
import { NOTE_FIELDS, presetById } from './templates';

const SEP = '\x1f';

function esc(s?: string | null): string {
  return escapeHtml(String(s ?? ''));
}

function htmlText(value: string): string {
  return new DOMParser().parseFromString(String(value ?? ''), 'text/html').body.textContent ?? '';
}

function highlightWord(sentence: string, word: string): string {
  if (!sentence) return '';
  const safe = esc(sentence);
  if (!word) return safe;
  const re = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]{0,3})\\b`, 'gi');
  return safe.replace(re, '<b class="hl">$1</b>');
}

function blankWord(sentence: string, word: string): string {
  if (!sentence) return '';
  const safe = esc(sentence);
  if (!word) return safe;
  const re = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]{0,3})\\b`, 'gi');
  return safe.replace(re, '<b class="hl">____</b>');
}

function fieldValues(v: VocabEntry): string[] {
  const map: Record<string, string> = {
    Word: esc(v.lemma),
    IPA: esc(v.ipa),
    POS: esc(v.pos),
    Definition: esc(v.zh),
    EnDefinition: esc(v.en),
    Sentence: highlightWord(v.sentence ?? '', v.lemma),
    SentenceBlank: blankWord(v.sentence ?? '', v.lemma),
    SentenceZh: esc(v.sentenceZh),
    Book: esc(v.bookTitle),
    Chapter: esc(v.chapterTitle),
    Example: esc(v.example),
    ExampleZh: esc(v.exampleZh),
    Collocations: esc((v.collocations ?? []).join(' · ')),
    Level: esc(v.level),
  };
  return NOTE_FIELDS.map((f) => map[f] ?? '');
}

/** Anki 的字段校验和：取 sha1 前 8 位十六进制转整数 */
async function fieldChecksum(value: string): Promise<number> {
  const plain = htmlText(value).trim();
  const hex = (await sha1(plain)).slice(0, 8);
  return parseInt(hex, 16) || 0;
}

/** 生成 Anki 2.1 可直接导入的 .apkg（schema 11） */
export async function buildApkg(entries: VocabEntry[], cfg: AnkiConfig): Promise<Blob> {
  if (!entries.length) throw new Error('生词本为空');
  const preset = presetById(cfg.templateId);
  const front = cfg.templateId === 'custom' && cfg.customFront ? cfg.customFront : preset.front;
  const back = cfg.templateId === 'custom' && cfg.customBack ? cfg.customBack : preset.back;
  const css = cfg.templateId === 'custom' && cfg.customCss ? cfg.customCss : preset.css;

  const initSqlJs = (await import('sql.js')).default;
  const wasmUrl = (await import('sql.js/dist/sql-wasm.wasm?url')).default;
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const db = new SQL.Database();

  const now = Math.floor(Date.now() / 1000);
  const mid = Date.now();
  const did = mid + 1;

  db.run(`
    CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null,
      ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null,
      models text not null, decks text not null, dconf text not null, tags text not null);
    CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null,
      usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null,
      flags integer not null, data text not null);
    CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null,
      mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null,
      ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null,
      odue integer not null, odid integer not null, flags integer not null, data text not null);
    CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null,
      ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
    CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
  `);

  const model = {
    id: mid,
    name: cfg.noteType || 'Babel 生词',
    type: 0,
    mod: now,
    usn: 0,
    sortf: 0,
    did,
    tmpls: [
      {
        name: 'Card 1',
        ord: 0,
        qfmt: front,
        afmt: back,
        bqfmt: '',
        bafmt: '',
        did: null as any,
        bfont: '',
        bsize: 0,
      },
    ],
    flds: NOTE_FIELDS.map((name, i) => ({
      name,
      ord: i,
      sticky: false,
      rtl: false,
      font: 'Arial',
      size: 20,
      media: [],
    })),
    css,
    latexPre: '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n',
    latexPost: '\\end{document}',
    latexsvg: false,
    req: [[0, 'any', [0]]],
    tags: [],
    vers: [],
  };

  const deck = {
    [did]: {
      id: did,
      name: cfg.deckName || 'Babel',
      mod: now,
      usn: 0,
      desc: '由巴别塔阅读导出',
      dyn: 0,
      collapsed: false,
      browserCollapsed: false,
      newToday: [0, 0],
      revToday: [0, 0],
      lrnToday: [0, 0],
      timeToday: [0, 0],
      conf: 1,
      extendNew: 0,
      extendRev: 0,
      newGradIvl: [0, 0],
    },
  };

  const dconf = {
    1: {
      id: 1,
      name: 'Default',
      mod: 0,
      usn: 0,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      new: { bury: true, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 7], order: 1, perDay: 20, separate: true },
      lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
      rev: { bury: true, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
    },
  };

  const conf = {
    nextPos: entries.length + 1,
    estTimes: true,
    activeDecks: [did],
    sortType: 'noteFld',
    timeLim: 0,
    sortBackwards: false,
    addToCur: true,
    curDeck: did,
    newBury: true,
    newSpread: 0,
    dueCounts: true,
    curModel: mid,
    collapseTime: 1200,
  };

  db.run(
    `INSERT INTO col (id, crt, mod, scm, ver, dty, usn, ls, conf, models, decks, dconf, tags)
     VALUES (1, ${now}, ${now}, ${Date.now()}, 11, 0, 0, 0, ?, ?, ?, ?, '{}')`,
    [JSON.stringify(conf), JSON.stringify({ [mid]: model }), JSON.stringify(deck), JSON.stringify(dconf)],
  );

  for (let i = 0; i < entries.length; i++) {
    const v = entries[i];
    const flds = fieldValues(v);
    // Anki 的身份是 GUID，不是 note id。GUID 必须由稳定内容派生，
    // 否则每次 Date.now() 都会生成新 GUID，重复导出就会重复插卡。
    const identity = await sha1(`${v.lemma.toLowerCase()}|${v.bookId ?? ''}`);
    const guid = identity.slice(0, 12);
    const noteId = 1_600_000_000_000 + (parseInt(identity.slice(12, 24), 16) % 100_000_000_000);
    const csum = await fieldChecksum(flds[0]);
    const sfld = htmlText(flds[0]);
    const tags = Array.from(new Set(['babel', ...(v.tags ?? [])])).join(' ');

    db.run(
      `INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
       VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')`,
      [noteId, guid, mid, now, ` ${tags} `, flds.join(SEP), sfld, csum],
    );
    db.run(
      `INSERT INTO cards (id, nid, did, ord, mod, usn, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data)
       VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 2500, 0, 0, 0, 0, 0, 0, '')`,
      [noteId + 500000, noteId, did, now, i + 1],
    );
  }

  // 索引（Anki 打开时会自行补充，这里保持结构完整）
  db.run(`CREATE INDEX ix_notes_usn ON notes (usn); CREATE INDEX ix_cards_usn ON cards (usn); CREATE INDEX ix_revlog_usn ON revlog (usn); CREATE INDEX ix_cards_nid ON cards (nid); CREATE INDEX ix_cards_sched ON cards (did, queue, due); CREATE INDEX ix_revlog_cid ON revlog (cid); CREATE INDEX ix_notes_csum ON notes (csum);`);

  const data = db.export();
  db.close();

  const zip = new JSZip();
  zip.file('collection.anki2', data);
  zip.file('media', '{}');
  // 不写 meta：新版 Anki 会按 protobuf 解析它，写错反而导入失败；缺省走传统 schema 11 路径
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** 纯文本导出：字段用 Tab 分隔，Anki 可直接导入后再套模板 */
export function buildTsv(entries: VocabEntry[]): string {
  const head = ['Word', 'Definition', 'Sentence', 'IPA', 'POS', 'Book', 'Example', 'Level'].join('\t');
  const rows = entries.map((v) =>
    [v.lemma, v.zh, v.sentence ?? '', v.ipa ?? '', v.pos ?? '', v.bookTitle ?? '', v.example ?? '', v.level ?? '']
      .map((s) => String(s).replace(/\t/g, ' ').replace(/\n/g, ' '))
      .join('\t'),
  );
  return [head, ...rows].join('\n');
}
