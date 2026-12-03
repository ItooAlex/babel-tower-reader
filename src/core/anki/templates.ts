export const NOTE_FIELDS = [
  'Word',
  'IPA',
  'POS',
  'Definition',
  'EnDefinition',
  'Sentence',
  'SentenceBlank',
  'SentenceZh',
  'Book',
  'Chapter',
  'Example',
  'ExampleZh',
  'Collocations',
  'Level',
] as const;

export const BASE_CSS = `
.card {
  font-family: "Iowan Old Style", "Palatino Linotype", Georgia, "Songti SC", serif;
  font-size: 20px;
  line-height: 1.6;
  color: #1c1917;
  background: #fbf7ef;
  text-align: left;
  padding: 18px 16px;
}
.nightMode.card, .nightMode .card { color: #e8e1d5; background: #14120f; }
.word { font-size: 34px; font-weight: 600; letter-spacing: -0.01em; }
.word-sm { font-size: 15px; letter-spacing: .18em; text-transform: uppercase; color: #8c3b2e; margin-bottom: 10px; }
.ipa { font-family: "Segoe UI", system-ui, sans-serif; font-size: 15px; color: #6b6257; margin-top: 2px; }
.pos { font-style: italic; color: #6b6257; font-size: 15px; }
.def { font-size: 22px; margin-top: 10px; }
.en { font-size: 15px; color: #6b6257; margin-top: 6px; font-style: italic; }
.ctx { font-size: 19px; line-height: 1.7; }
.ctx b, .hl { color: #8c3b2e; font-weight: 600; }
.zh { font-size: 15px; color: #6b6257; margin-top: 8px; }
.rule { border: 0; border-top: 1px solid rgba(28,25,23,.15); margin: 16px 0 12px; }
.nightMode .rule { border-color: rgba(232,225,213,.2); }
.src { font-size: 13px; color: #9a9081; margin-top: 10px; }
.ex { font-size: 16px; margin-top: 12px; padding-left: 12px; border-left: 2px solid rgba(140,59,46,.35); }
.chips span { display: inline-block; font-size: 13px; padding: 2px 8px; border-radius: 999px; background: rgba(140,59,46,.1); margin: 4px 6px 0 0; }
.ask { font-size: 14px; color: #9a9081; margin-top: 10px; }
`.trim();

export interface Preset {
  id: string;
  name: string;
  desc: string;
  front: string;
  back: string;
  css: string;
}

export const PRESETS: Preset[] = [
  {
    id: 'context',
    name: '语境记忆',
    desc: '正面给原句（目标词挖空），背面给单词与释义 —— 最推荐',
    front: `<div class="ctx">{{SentenceBlank}}</div>
<div class="ask">想想空格里的词是什么意思</div>`,
    back: `{{FrontSide}}
<hr class="rule">
<div class="word">{{Word}}</div>
{{#IPA}}<div class="ipa">{{IPA}}</div>{{/IPA}}
<div class="def"><span class="pos">{{POS}}</span> {{Definition}}</div>
{{#EnDefinition}}<div class="en">{{EnDefinition}}</div>{{/EnDefinition}}
{{#Sentence}}<div class="src">{{Book}}{{#Chapter}} · {{Chapter}}{{/Chapter}}</div>{{/Sentence}}
{{#SentenceZh}}<div class="zh">{{SentenceZh}}</div>{{/SentenceZh}}`,
    css: BASE_CSS,
  },
  {
    id: 'minimal',
    name: '极简词卡',
    desc: '正面单词，背面释义与例句，适合快速过词',
    front: `<div class="word">{{Word}}</div>
{{#IPA}}<div class="ipa">{{IPA}}</div>{{/IPA}}`,
    back: `{{FrontSide}}
<hr class="rule">
<div class="def"><span class="pos">{{POS}}</span> {{Definition}}</div>
{{#EnDefinition}}<div class="en">{{EnDefinition}}</div>{{/EnDefinition}}
{{#Example}}<div class="ex">{{Example}}<div class="zh">{{ExampleZh}}</div></div>{{/Example}}`,
    css: BASE_CSS,
  },
  {
    id: 'recall',
    name: '反向回忆',
    desc: '正面中文释义，背面英文单词，训练主动输出',
    front: `<div class="def">{{Definition}}</div>
{{#POS}}<div class="pos">{{POS}}</div>{{/POS}}`,
    back: `{{FrontSide}}
<hr class="rule">
<div class="word">{{Word}}</div>
{{#IPA}}<div class="ipa">{{IPA}}</div>{{/IPA}}
{{#Sentence}}<div class="ctx">{{Sentence}}</div>{{/Sentence}}`,
    css: BASE_CSS,
  },
  {
    id: 'custom',
    name: '自定义',
    desc: '完全自己写模板，支持上面列出的所有字段',
    front: `<div class="word">{{Word}}</div>`,
    back: `{{FrontSide}}
<hr class="rule">
<div class="def">{{Definition}}</div>`,
    css: BASE_CSS,
  },
];

export function presetById(id: string): Preset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}
