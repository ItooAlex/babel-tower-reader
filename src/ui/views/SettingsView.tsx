import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '@/core/store';
import { PROVIDERS, providerById } from '@/core/ai/providers';
import { testConnection } from '@/core/ai/client';
import { clearAICache, aiCacheSize } from '@/core/ai/client';
import { performSync, testStore } from '@/core/sync/engine';
import { exportBackup, importBackup } from '@/core/backup';
import { storageEstimate } from '@/core/idb';
import { pickFolder } from '@/core/fileio';
import { saveBlob } from '@/core/fileio';
import { Button, Field, Modal, Select, Slider, Switch, TextInput, Divider, Segmented } from '@/ui/components/ui';
import { Icon } from '@/ui/components/Icon';
import { cn, formatBytes, platform, relativeTime } from '@/core/util';
import type { AIConfig } from '@/core/types';

type Section = 'ai' | 'reading' | 'srs' | 'sync' | 'backup' | 'about';

const SECTIONS: { key: Section; label: string; icon: any }[] = [
  { key: 'ai', label: 'AI 服务', icon: 'sparkles' },
  { key: 'reading', label: '阅读偏好', icon: 'book' },
  { key: 'srs', label: '生词复习', icon: 'target' },
  { key: 'sync', label: '同步', icon: 'cloud' },
  { key: 'backup', label: '备份与恢复', icon: 'download' },
  { key: 'about', label: '关于', icon: 'info' },
];

export default function SettingsView() {
  const [section, setSection] = useState<Section>('ai');
  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <h1>设置</h1>
          <p className="sub">所有数据保存在本机；AI 使用你自己的密钥</p>
        </div>
      </header>
      <div className="settings-layout">
        <nav className="settings-nav">
          {SECTIONS.map((s) => (
            <button key={s.key} className={cn(section === s.key && 'is-active')} onClick={() => setSection(s.key)}>
              <Icon name={s.icon} size={17} />
              {s.label}
            </button>
          ))}
        </nav>
        <div className="settings-body">
          {section === 'ai' && <AISection />}
          {section === 'reading' && <ReadingSection />}
          {section === 'srs' && <SrsSection />}
          {section === 'sync' && <SyncSection />}
          {section === 'backup' && <BackupSection />}
          {section === 'about' && <AboutSection />}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- AI */

function AISection() {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  const toast = useApp((s) => s.toast);
  const hasApiKey = useApp((s) => s.hasApiKey);
  const saveApiKey = useApp((s) => s.saveApiKey);
  const clearApiKey = useApp((s) => s.clearApiKey);
  const refreshKeyPresence = useApp((s) => s.refreshKeyPresence);
  const flushSettings = useApp((s) => s.flushSettings);
  const ai = settings.ai;
  const provider = providerById(ai.provider);
  const [testing, setTesting] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [cacheNo, setCacheNo] = useState(0);

  useEffect(() => {
    void aiCacheSize().then(setCacheNo);
  }, []);

  const onProvider = (id: string) => {
    if (id === ai.provider) return;
    const p = providerById(id);
    update((s) => {
      s.ai.providerConfigs = s.ai.providerConfigs ?? {};
      // 先把当前服务商的编辑结果落进它的槽位，再切到目标服务商。
      s.ai.providerConfigs[s.ai.provider] = { baseUrl: s.ai.baseUrl, model: s.ai.model };
      const saved = s.ai.providerConfigs[id];
      s.ai.provider = id;
      s.ai.baseUrl = saved?.baseUrl ?? p.baseUrl;
      s.ai.model = saved?.model ?? p.models[0] ?? '';
      s.ai.providerConfigs[id] = { baseUrl: s.ai.baseUrl, model: s.ai.model };
    });
    setKeyDraft('');
    void refreshKeyPresence();
    void flushSettings();
  };

  const updateAi = (fn: (value: AIConfig) => void) => {
    update((s) => {
      fn(s.ai);
      s.ai.providerConfigs = s.ai.providerConfigs ?? {};
      s.ai.providerConfigs[s.ai.provider] = { baseUrl: s.ai.baseUrl, model: s.ai.model };
    });
  };

  const saveKey = async () => {
    if (!keyDraft.trim()) return;
    setSavingKey(true);
    try {
      await saveApiKey(keyDraft);
      setKeyDraft('');
      toast('密钥已保存', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '密钥保存失败', 'error');
    } finally {
      setSavingKey(false);
    }
  };

  const clearKey = async () => {
    await clearApiKey();
    setKeyDraft('');
    toast('已清除该服务商的密钥');
  };

  const test = async () => {
    setTesting(true);
    try {
      // 输入框里有新值就先落盘，避免“测试的是旧 Key”
      if (keyDraft.trim()) {
        await saveApiKey(keyDraft);
        setKeyDraft('');
      } else {
        await flushSettings();
      }
      const reply = await testConnection(ai);
      toast(`连接成功：${reply.slice(0, 30)}`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '连接失败', 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="settings-section">
      <div className="section-head">
        <h2>AI 服务</h2>
        <p>
          阅读时的翻译、语法解析、单词释义都由这里的模型完成。密钥只保存在本机
          {platform.isElectron ? '的系统凭据库（safeStorage）' : '的应用私有存储'}，不进备份、不上传。
          每个服务商单独保存，切换服务商不会把 A 家的 Key 发给 B 家。
        </p>
      </div>

      <div className="provider-grid">
        {PROVIDERS.map((p) => (
          <button key={p.id} className={cn('provider', ai.provider === p.id && 'is-active')} onClick={() => onProvider(p.id)}>
            <strong>{p.name}</strong>
            <span>{p.note ?? p.models.slice(0, 2).join(' / ')}</span>
            {ai.provider === p.id && <Icon name="check" size={15} />}
          </button>
        ))}
      </div>

      <div className="form-grid">
        <Field
          label="API Key"
          hint={hasApiKey ? '已保存，输入新值可替换；不会回显' : provider.keyHint}
        >
          <div className="folder-row">
            <TextInput
              type="password"
              value={keyDraft}
              placeholder={hasApiKey ? '••••••••（已保存）' : provider.keyHint}
              onChange={(e) => setKeyDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void saveKey()}
            />
            <Button size="sm" loading={savingKey} disabled={!keyDraft.trim()} onClick={saveKey}>
              保存
            </Button>
            {hasApiKey && (
              <Button size="sm" variant="ghost" onClick={clearKey}>
                清除
              </Button>
            )}
          </div>
        </Field>
        <Field label="Base URL" hint="每个服务商独立保存，切换后会恢复上次配置">
          <TextInput
            value={ai.baseUrl}
            onChange={(e) => updateAi((s) => void (s.baseUrl = e.target.value))}
            onBlur={() => void flushSettings()}
            placeholder={provider.baseUrl}
          />
        </Field>
        <Field label="模型">
          <div className="model-row">
            <TextInput
              value={ai.model}
              onChange={(e) => updateAi((s) => void (s.model = e.target.value))}
              onBlur={() => void flushSettings()}
              list="model-list"
            />
            <datalist id="model-list">
              {provider.models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            {!!provider.models.length && <span className="model-hint">{provider.models[0]}</span>}
          </div>
        </Field>
        <Field label="并发请求数" hint="过高可能触发限流">
          <Slider value={ai.concurrency} min={1} max={8} step={1} onChange={(v) => update((s) => void (s.ai.concurrency = v))} />
        </Field>
      </div>

      <div className="settings-actions">
        <Button variant="primary" loading={testing} icon="wifi" onClick={test}>
          测试连接
        </Button>
        <span className="muted">
          AI 结果会按原文缓存，重读同一页不会重复计费 · 已缓存 {cacheNo} 条
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={async () => {
            await clearAICache();
            const n = await aiCacheSize();
            setCacheNo(n);
            toast('已清空 AI 缓存');
          }}
        >
          清空缓存
        </Button>
      </div>

      <div className="tip-card">
        <Icon name="info" size={16} />
        <div>
          <strong>怎么选？</strong>
          <p>
            追求性价比选 DeepSeek；长句语法分析选 Claude；免费额度选 Gemini；小米 MiMo 选 Xiaomi MiMo（Token Plan 需改 Base URL）；完全离线选 Ollama。任何兼容 OpenAI 协议的服务都可以用「自定义」接入。
          </p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- Reading */

function ReadingSection() {
  const settings = useApp((s) => s.settings);
  const updateReader = useApp((s) => s.updateReader);
  const r = settings.reader;

  return (
    <div className="settings-section">
      <div className="section-head">
        <h2>阅读偏好</h2>
        <p>排版参数在阅读界面的「aA」里也能随时调整，这里设置默认值。</p>
      </div>

      <div className="form-grid">
        <Field label="阅读主题">
          <Segmented
            value={r.theme}
            onChange={(v) => updateReader({ theme: v })}
            options={[
              { value: 'light', label: '纸白' },
              { value: 'sepia', label: '米黄' },
              { value: 'dark', label: '夜读' },
            ]}
          />
        </Field>
        <Field label="正文字体">
          <Segmented
            value={r.fontFamily}
            onChange={(v) => updateReader({ fontFamily: v })}
            options={[
              { value: 'serif', label: '衬线' },
              { value: 'sans', label: '无衬线' },
              { value: 'mono', label: '等宽' },
            ]}
          />
        </Field>
        <Field label="字号">
          <Slider value={r.fontSize} min={15} max={28} onChange={(v) => updateReader({ fontSize: v })} suffix="px" />
        </Field>
        <Field label="行距">
          <Slider value={r.lineHeight} min={1.3} max={2.2} step={0.05} onChange={(v) => updateReader({ lineHeight: v })} />
        </Field>
        <Field label="默认双语模式">
          <Select value={r.bilingual} onChange={(e) => updateReader({ bilingual: e.target.value as any })}>
            <option value="off">关闭</option>
            <option value="paragraph">段落后附译文</option>
            <option value="sentence">逐句对照</option>
            <option value="popup">仅点按时显示</option>
          </Select>
        </Field>
        <Field label="译文语言">
          <Select value={r.targetLang} onChange={(e) => updateReader({ targetLang: e.target.value as any })}>
            <option value="zh-CN">简体中文</option>
            <option value="zh-TW">繁體中文</option>
            <option value="en">English（释义用英文）</option>
          </Select>
        </Field>
      </div>

      <Divider />
      <label className="typo-switch">
        <span>翻页时自动翻译当前页</span>
        <Switch checked={r.autoTranslate} onChange={(v) => updateReader({ autoTranslate: v })} />
      </label>
      <label className="typo-switch">
        <span>底部显示阅读进度</span>
        <Switch checked={r.showProgress} onChange={(v) => updateReader({ showProgress: v })} />
      </label>
    </div>
  );
}

/* --------------------------------------------------------------- 生词复习 */

function SrsSection() {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  const toast = useApp((s) => s.toast);
  const s = settings.srs;
  const retention = Math.round(s.desiredRetention * 100);

  const patch = (p: Partial<typeof s>) => update((value) => Object.assign(value.srs, p));

  return (
    <div className="settings-section">
      <div className="section-head">
        <h2>生词复习</h2>
        <p>
          生词本和复习页使用 FSRS-6（Free Spaced Repetition Scheduler）。它根据每次评级的“忘记 / 模糊 / 记得 / 简单”，
          更新每个词的记忆稳定度与难度，再按目标记忆率计算下次复习时间。所有计算都在本机完成。
        </p>
      </div>

      <div className="fsrs-hero">
        <div className="fsrs-hero-mark">FSRS</div>
        <div>
          <strong>目标记忆率 {retention}%</strong>
          <p>
            数值越高，复习越频繁、记得越牢；90% 是通用起点。生词量很大时可以先保持 90%，不要为了“少复习”把目标降到 80% 以下。
          </p>
        </div>
      </div>

      <div className="form-grid">
        <Field label="目标记忆率" hint="复习时希望想起来的概率">
          <Slider
            value={retention}
            min={80}
            max={97}
            step={1}
            suffix="%"
            onChange={(v) => patch({ desiredRetention: v / 100 })}
          />
        </Field>
        <Field label="最大间隔" hint="天；避免一个词几年后才再出现">
          <TextInput
            key={`max-${s.maximumInterval}`}
            type="number"
            defaultValue={s.maximumInterval}
            min={30}
            max={36500}
            onBlur={(e) => {
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n)) patch({ maximumInterval: Math.min(36500, Math.max(30, n)) });
            }}
          />
        </Field>
        <Field label="每轮复习上限" hint="到期卡片优先；一轮结束后可以再来一轮">
          <TextInput
            key={`review-${s.reviewLimit}`}
            type="number"
            defaultValue={s.reviewLimit}
            min={1}
            max={200}
            onBlur={(e) => {
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n)) patch({ reviewLimit: Math.min(200, Math.max(1, n)) });
            }}
          />
        </Field>
        <Field label="每轮新词上限" hint="新词和到期复习分开排队，避免新词淹没复习">
          <TextInput
            key={`new-${s.newLimit}`}
            type="number"
            defaultValue={s.newLimit}
            min={0}
            max={100}
            onBlur={(e) => {
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n)) patch({ newLimit: Math.min(100, Math.max(0, n)) });
            }}
          />
        </Field>
      </div>

      <div className="settings-actions">
        <Button
          icon="refresh"
          onClick={() => {
            patch({ desiredRetention: 0.9, maximumInterval: 3650, reviewLimit: 50, newLimit: 20 });
            toast('已恢复默认复习参数', 'success');
          }}
        >
          恢复默认
        </Button>
        <span className="muted">参数修改会立即保存并重建本地调度器；不会上传任何复习数据。</span>
      </div>

      <div className="tip-card">
        <Icon name="info" size={16} />
        <div>
          <strong>旧生词会怎样？</strong>
          <p>
            旧 SM-2 卡片不会丢失。第一次用 FSRS 复习时，会用原有间隔和 ease 估算一个初始稳定度/难度，然后从这次评级开始接管；
            原有到期时间不变，直到你实际复习它。
          </p>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Sync */

function SyncSection() {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  const toast = useApp((s) => s.toast);
  const refreshLibrary = useApp((s) => s.refreshLibrary);
  const refreshVocab = useApp((s) => s.refreshVocab);
  const refreshHighlights = useApp((s) => s.refreshHighlights);
  const hasSyncPassword = useApp((s) => s.hasSyncPassword);
  const saveSyncPassword = useApp((s) => s.saveSyncPassword);
  const sync = settings.sync;
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState('');
  const [pwDraft, setPwDraft] = useState('');

  const patch = (p: Partial<typeof sync>) => update((s) => Object.assign(s.sync, p));

  const commitPassword = async () => {
    if (sync.kind !== 'webdav' || !pwDraft) return;
    await saveSyncPassword(pwDraft);
    setPwDraft('');
  };

  const test = async () => {
    setBusy(true);
    setLog('连接中…');
    try {
      await commitPassword();
      await testStore(sync);
      setLog('连接成功');
      toast('连接成功', 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLog(msg);
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const doSync = async () => {
    if (!sync.enabled) {
      toast('请先打开「在此设备启用同步」', 'error');
      return;
    }
    setBusy(true);
    setLog('开始同步…');
    try {
      await commitPassword();
      const res = await performSync(sync, setLog);
      patch({ lastSyncAt: Date.now() });
      await Promise.all([refreshLibrary(), refreshVocab(), refreshHighlights()]);
      setLog(res.message);
      toast(res.message, 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLog(msg);
      toast(`同步失败：${msg}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-section">
      <div className="section-head">
        <h2>多端同步</h2>
        <p>不需要账号。用你已有的 WebDAV（坚果云 / Nextcloud / 群晖）或一个同步文件夹，在 Windows 与安卓之间同步进度、生词和摘录。</p>
      </div>

      <label className="typo-switch big">
        <span>
          在此设备启用同步
          <em>{sync.lastSyncAt ? `上次同步 ${relativeTime(sync.lastSyncAt)}` : '尚未同步过'}</em>
        </span>
        <Switch checked={sync.enabled} onChange={(v) => patch({ enabled: v })} />
      </label>

      <div className="form-grid">
        <Field label="方式">
          <Segmented
            value={sync.kind}
            onChange={(v) => patch({ kind: v })}
            options={
              platform.isAndroid
                ? [{ value: 'webdav', label: 'WebDAV' }]
                : [
                    { value: 'webdav', label: 'WebDAV' },
                    { value: 'folder', label: '本地文件夹' },
                  ]
            }
          />
        </Field>

        {platform.isAndroid && sync.kind === 'folder' ? (
          <Field label="同步文件夹" hint="Android 上没有桌面文件桥，文件夹同步仅支持 Windows">
            <Button size="sm" onClick={() => patch({ kind: 'webdav' })}>
              切换到 WebDAV
            </Button>
          </Field>
        ) : sync.kind === 'webdav' ? (
          <>
            <Field label="WebDAV 地址" hint="坚果云：https://dav.jianguoyun.com/dav">
              <TextInput value={sync.url} onChange={(e) => patch({ url: e.target.value })} placeholder="https://dav.jianguoyun.com/dav" />
            </Field>
            <Field label="用户名">
              <TextInput value={sync.username} onChange={(e) => patch({ username: e.target.value })} />
            </Field>
            <Field label="密码 / 应用密码" hint={hasSyncPassword ? '已保存，输入新值可替换' : '坚果云请使用应用密码'}>
              <div className="folder-row">
                <TextInput
                  type="password"
                  value={pwDraft}
                  placeholder={hasSyncPassword ? '••••••••（已保存）' : '应用密码'}
                  onChange={(e) => setPwDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void commitPassword()}
                />
                <Button size="sm" disabled={!pwDraft} onClick={() => void commitPassword()}>
                  保存
                </Button>
                {hasSyncPassword && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await saveSyncPassword('');
                      setPwDraft('');
                      toast('已清除保存的同步密码');
                    }}
                  >
                    清除
                  </Button>
                )}
              </div>
            </Field>
          </>
        ) : (
          <Field label="同步文件夹" hint="选择一个被网盘同步的目录即可">
            <div className="folder-row">
              <TextInput value={sync.localFolder} onChange={(e) => patch({ localFolder: e.target.value })} readOnly />
              <Button
                icon="folder"
                onClick={async () => {
                  const p = await pickFolder();
                  if (p) patch({ localFolder: p });
                }}
              >
                选择
              </Button>
            </div>
          </Field>
        )}

        <Field label="云端目录">
          <TextInput
            value={sync.remoteDir}
            onChange={(e) => patch({ remoteDir: e.target.value })}
            placeholder="/BabelReader"
            disabled={sync.kind === 'folder'}
          />
        </Field>
      </div>

      <label className="typo-switch">
        <span>
          同时同步书籍文件
          <em>体积较大，首次会慢一些</em>
        </span>
        <Switch checked={sync.syncBooks} onChange={(v) => patch({ syncBooks: v })} />
      </label>
      <label className="typo-switch">
        <span>
          启动时自动同步
          <em>最多每 30 分钟一次；关闭后仍可手动同步</em>
        </span>
        <Switch checked={sync.autoSync} onChange={(v) => patch({ autoSync: v })} disabled={!sync.enabled} />
      </label>

      <div className="settings-actions">
        <Button icon="wifi" onClick={test} loading={busy}>
          测试连接
        </Button>
        <Button variant="primary" icon="refresh" onClick={doSync} loading={busy} disabled={!sync.enabled}>
          立即同步
        </Button>
        {log && <span className="sync-log">{log}</span>}
      </div>

      <div className="tip-card">
        <Icon name="cloud" size={16} />
        <div>
          <strong>冲突怎么处理？</strong>
          <p>同一本书的进度、同一条生词，以「最近修改」为准（后写覆盖）。多设备同时阅读同一本书时，最多只会丢失其中一端的几页进度。</p>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- Backup */

function BackupSection() {
  const toast = useApp((s) => s.toast);
  const refreshLibrary = useApp((s) => s.refreshLibrary);
  const refreshVocab = useApp((s) => s.refreshVocab);
  const refreshHighlights = useApp((s) => s.refreshHighlights);
  const reloadSettings = useApp((s) => s.reloadSettings);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState('');
  const [includeBooks, setIncludeBooks] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [storage, setStorage] = useState({ usage: 0, quota: 0 });
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void storageEstimate().then(setStorage);
  }, []);

  const doExport = async () => {
    setBusy(true);
    setLog('准备备份…');
    try {
      const blob = await exportBackup(includeBooks, setLog);
      const path = await saveBlob(blob, {
        filename: `BabelReader-${new Date().toISOString().slice(0, 10)}.babelbak`,
        filters: [{ name: '巴别塔备份', extensions: ['babelbak'] }],
      });
      setLog(path ? `已保存：${path}` : '已取消');
      if (path) toast('备份完成', 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLog(msg);
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (file: File) => {
    setBusy(true);
    setLog('正在恢复…');
    try {
      const res = await importBackup(file, setLog);
      await reloadSettings();
      await Promise.all([refreshLibrary(), refreshVocab(), refreshHighlights()]);
      const skippedNote = res.unsupported
        ? `；跳过 ${res.unsupported} 本旧 PDF（格式已停止支持）`
        : res.skipped
          ? `；跳过 ${res.skipped} 本（缺少原文件或已存在）`
          : '';
      const msg = `恢复完成：${res.books} 本书、${res.vocab} 个生词、${res.reviewLogs} 条复习日志、${res.highlights} 条摘录${skippedNote}`;
      setLog(msg);
      toast(msg, 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLog(msg);
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-section">
      <div className="section-head">
        <h2>备份与恢复</h2>
        <p>
          生成一个 .babelbak 文件，包含书架信息、进度、生词、复习日志、摘录与阅读/导出偏好；勾选后还会带上书籍原文件。
          <strong>不包含 API Key、同步地址与同步密码</strong>，换设备后需要在设置里重新填写。
        </p>
      </div>

      <label className="typo-switch">
        <span>
          备份中包含书籍文件
          <em>不含时体积很小，但恢复后需要重新导入书籍</em>
        </span>
        <Switch checked={includeBooks} onChange={setIncludeBooks} />
      </label>

      <div className="settings-actions">
        <Button variant="primary" icon="download" loading={busy} onClick={doExport}>
          导出备份
        </Button>
        <Button icon="upload" onClick={() => setConfirmOpen(true)} disabled={busy}>
          从备份恢复
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".babelbak,.zip"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void doImport(f);
            e.currentTarget.value = '';
          }}
        />
        {log && <span className="sync-log">{log}</span>}
      </div>

      <Divider />
      <div className="kv-rows">
        <div>
          <span>本机数据占用</span>
          <strong>{formatBytes(storage.usage)}</strong>
        </div>
        <div>
          <span>浏览器可用配额</span>
          <strong>{storage.quota ? formatBytes(storage.quota) : '未知'}</strong>
        </div>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="从备份恢复"
        width={460}
        footer={
          <>
            <Button onClick={() => setConfirmOpen(false)}>取消</Button>
            <Button
              variant="primary"
              icon="upload"
              onClick={() => {
                setConfirmOpen(false);
                fileRef.current?.click();
              }}
            >
              选择备份文件
            </Button>
          </>
        }
      >
        <p className="modal-quote">
          恢复会把备份中的书籍、进度、生词与摘录合并到本机，不会清空现有数据；
          同一份记录以较新的修改为准。
        </p>
        <p className="muted">
          备份中的 AI 与同步配置不会被导入，当前 API Key、WebDAV 密码也不会被覆盖。
          换设备后需要在设置里重新填写。
        </p>
      </Modal>
    </div>
  );
}

/* --------------------------------------------------------------- About */

function AboutSection() {
  return (
    <div className="settings-section about">
      <div className="about-head">
        <div className="about-mark">Aa</div>
        <div>
          <h2>巴别塔阅读</h2>
          <p>Babel Reader · v{__APP_VERSION__} · 开源本地版</p>
        </div>
      </div>
      <p className="about-text">
        为读英文原版书而做的阅读器。没有账号、没有云厂商锁定、不收集任何数据；AI 用你自己的密钥，书籍与笔记都在你自己的设备上。
      </p>

      <Divider label="站在这些开源项目的肩膀上" />
      <ul className="credits">
        <li>
          <strong>Readium / Thorium</strong> — EPUB 渲染与阅读系统的工程范式
        </li>
        <li>
          <strong>Foliate</strong> — 分页阅读与排版交互的参考
        </li>
        <li>
          <strong>Koodo Reader</strong> — 多格式解析与桌面阅读器的产品形态
        </li>
        <li>
          <strong>JSZip / sql.js</strong> — EPUB 解包与 Anki 数据库生成
        </li>
        <li>
          <strong>Anki</strong> — 间隔重复与 .apkg 卡片格式
        </li>
      </ul>

      <Divider label="快捷键" />
      <div className="shortcuts">
        <span>
          <kbd>←</kbd> <kbd>→</kbd> 翻页
        </span>
        <span>
          <kbd>Space</kbd> 下一页 / 显示答案
        </span>
        <span>
          <kbd>Esc</kbd> 关闭面板
        </span>
        <span>双击单词 查词</span>
      </div>
    </div>
  );
}
