import React, { useMemo, useState } from 'react';
import type { AnkiConfig, VocabEntry } from '@/core/types';
import { useApp } from '@/core/store';
import { buildApkg, buildTsv } from '@/core/anki/apkg';
import { NOTE_FIELDS, PRESETS, presetById } from '@/core/anki/templates';
import { Button, Field, Modal, Segmented, Select, TextArea, TextInput } from '@/ui/components/ui';
import { Icon } from '@/ui/components/Icon';
import { saveBlob, saveText } from '@/core/fileio';
import { cn } from '@/core/util';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}

function renderTemplate(tpl: string, fields: Record<string, string>): string {
  let s = tpl.replace(/\{\{FrontSide\}\}/g, '');
  // 模板允许条件块嵌套（例如 {{#Sentence}}{{#Chapter}}…{{/Chapter}}{{/Sentence}}）。
  // 单次 replace 只会处理最外层，内层会以字面量漏到预览里，所以反复折叠到稳定。
  for (let i = 0; i < 20; i++) {
    const next = s.replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_m, k, inner) => (fields[k] ? inner : ''));
    if (next === s) break;
    s = next;
  }
  // 模板本身是 HTML；字段是用户/备份/同步数据，绝不能作为 HTML 注入。
  return s.replace(/\{\{(\w+)\}\}/g, (_m, k) => escapeHtml(fields[k] ?? ''));
}

/** 不构造正则，避免 C++ / a+b / [x] 这类词把预览打崩。 */
function blankOut(sentence: string, lemma: string): string {
  if (!sentence || !lemma) return sentence;
  const i = sentence.toLocaleLowerCase().indexOf(lemma.toLocaleLowerCase());
  if (i < 0) return sentence;
  return sentence.slice(0, i) + '____' + sentence.slice(i + lemma.length);
}

function previewDocument(html: string, css: string): string {
  // 双重隔离：字段先转义，整段仍放进 sandbox="" 的 iframe；即使自定义模板带脚本也不会执行。
  // iframe 内再限制 default-src 'none'，避免预览里的 CSS/图片回连外网。
  const safeCss = String(css || '').replace(/<\/style/gi, '<\\/style');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:;"><style>html,body{margin:0;padding:0;background:transparent;} body{padding:2px;} ${safeCss}</style></head><body><div class="card">${html}</div></body></html>`;
}

export function AnkiExportModal({
  open,
  onClose,
  entries,
}: {
  open: boolean;
  onClose: () => void;
  entries: VocabEntry[];
}) {
  const settings = useApp((s) => s.settings);
  const toast = useApp((s) => s.toast);
  const updateSettings = useApp((s) => s.updateSettings);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'apkg' | 'tsv'>('apkg');
  const cfg = settings.anki;
  const preset = presetById(cfg.templateId);

  const sample = entries[0];
  const sampleFields = useMemo(() => {
    if (!sample) return {} as Record<string, string>;
    return {
      Word: sample.lemma,
      IPA: sample.ipa ?? '',
      POS: sample.pos ?? '',
      Definition: sample.zh,
      EnDefinition: sample.en ?? '',
      Sentence: sample.sentence ?? '',
      SentenceBlank: blankOut(sample.sentence ?? '', sample.lemma),
      SentenceZh: sample.sentenceZh ?? '',
      Book: sample.bookTitle ?? '',
      Chapter: sample.chapterTitle ?? '',
      Example: sample.example ?? '',
      ExampleZh: sample.exampleZh ?? '',
      Collocations: (sample.collocations ?? []).join(' · '),
      Level: sample.level ?? '',
    };
  }, [sample]);

  const patch = (p: Partial<AnkiConfig>) => updateSettings((s) => Object.assign(s.anki, p));

  const doExport = async () => {
    if (!entries.length) return;
    setBusy(true);
    try {
      if (tab === 'tsv') {
        const text = buildTsv(entries);
        const path = await saveText(text, {
          filename: `Babel-生词-${new Date().toISOString().slice(0, 10)}.txt`,
          filters: [{ name: '文本', extensions: ['txt'] }],
        });
        if (path) toast('已导出，可在 Anki 中用「导入文件」加载', 'success');
      } else {
        const blob = await buildApkg(entries, cfg);
        const path = await saveBlob(blob, {
          filename: `Babel-${(cfg.deckName || '生词').replace(/::/g, '-')}.apkg`,
          filters: [{ name: 'Anki 牌组', extensions: ['apkg'] }],
        });
        if (path) toast(`已导出 ${entries.length} 张卡片`, 'success');
      }
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : '导出失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const frontHtml = renderTemplate(cfg.templateId === 'custom' && cfg.customFront ? cfg.customFront : preset.front, sampleFields);
  const backHtml = renderTemplate(cfg.templateId === 'custom' && cfg.customBack ? cfg.customBack : preset.back, sampleFields);
  const previewCss = cfg.templateId === 'custom' && cfg.customCss ? cfg.customCss : preset.css;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="导出到 Anki"
      width={880}
      footer={
        <>
          <span className="modal-hint">共 {entries.length} 个生词</span>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" icon="download" loading={busy} onClick={doExport}>
            {tab === 'apkg' ? '导出 .apkg' : '导出 .txt'}
          </Button>
        </>
      }
    >
      <div className="anki-export">
        <div className="anki-left">
          <div className="anki-label">卡片模板</div>
          <div className="preset-list">
            {PRESETS.map((p) => (
              <button key={p.id} className={cn('preset', cfg.templateId === p.id && 'is-active')} onClick={() => patch({ templateId: p.id })}>
                <div className="preset-top">
                  <strong>{p.name}</strong>
                  {cfg.templateId === p.id && <Icon name="check" size={15} />}
                </div>
                <span>{p.desc}</span>
              </button>
            ))}
          </div>

          <div className="anki-label" style={{ marginTop: 18 }}>格式</div>
          <Segmented
            value={tab}
            onChange={(v) => setTab(v)}
            options={[
              { value: 'apkg', label: '.apkg 牌组' },
              { value: 'tsv', label: '.txt 纯文本' },
            ]}
          />
          <p className="anki-note">
            <Icon name="info" size={13} />
            .apkg 自带卡片模板与样式，双击即可导入 Anki；.txt 适合你已有自己的笔记类型时使用。
            导出后由 Anki 自己的调度器接管，应用内的 FSRS 记忆状态不会写入 Anki 复习记录。
          </p>
        </div>

        <div className="anki-right">
          <div className="anki-fields">
            <Field label="牌组名称">
              <TextInput value={cfg.deckName} onChange={(e) => patch({ deckName: e.target.value })} placeholder="Babel::生词" />
            </Field>
            <Field label="笔记类型">
              <TextInput value={cfg.noteType} onChange={(e) => patch({ noteType: e.target.value })} />
            </Field>
          </div>

          <div className="preview-head">
            <span>卡片预览</span>
            <span className="preview-sub">{preset.name}</span>
          </div>
          <div className="anki-preview">
            <iframe
              className="anki-preview-frame anki-preview-front"
              sandbox=""
              title="Anki 卡片正面预览"
              srcDoc={previewDocument(frontHtml, previewCss)}
            />
            <hr />
            <iframe
              className="anki-preview-frame anki-preview-back"
              sandbox=""
              title="Anki 卡片背面预览"
              srcDoc={previewDocument(backHtml, previewCss)}
            />
          </div>

          {cfg.templateId === 'custom' && (
            <div className="custom-tpl">
              <Field label="正面模板 (qfmt)">
                <TextArea rows={4} value={cfg.customFront || preset.front} onChange={(e) => patch({ customFront: e.target.value })} />
              </Field>
              <Field label="背面模板 (afmt)">
                <TextArea rows={5} value={cfg.customBack || preset.back} onChange={(e) => patch({ customBack: e.target.value })} />
              </Field>
              <Field label="样式 (CSS)">
                <TextArea rows={4} value={cfg.customCss || preset.css} onChange={(e) => patch({ customCss: e.target.value })} />
              </Field>
              <div className="token-list">
                {NOTE_FIELDS.map((f) => (
                  <code key={f}>{`{{${f}}}`}</code>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
