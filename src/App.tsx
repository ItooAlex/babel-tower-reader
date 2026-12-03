import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '@/core/store';
import { autoSyncIfDue } from '@/core/sync/engine';
import { cn } from '@/core/util';
import { Icon, Logo, type IconName } from './ui/components/Icon';
import { Toasts } from './ui/components/ui';
import Library from './ui/views/Library';
import Reader from './ui/views/Reader';
import VocabView from './ui/views/VocabView';
import ReviewView from './ui/views/ReviewView';
import NotesView from './ui/views/NotesView';
import SettingsView from './ui/views/SettingsView';

const NAV: { key: 'library' | 'vocab' | 'review' | 'notes' | 'settings'; label: string; icon: IconName }[] = [
  { key: 'library', label: '书架', icon: 'books' },
  { key: 'vocab', label: '生词本', icon: 'cards' },
  { key: 'review', label: '复习', icon: 'target' },
  { key: 'notes', label: '摘录', icon: 'notes' },
  { key: 'settings', label: '设置', icon: 'settings' },
];

export default function App() {
  const ready = useApp((s) => s.ready);
  const view = useApp((s) => s.view);
  const settings = useApp((s) => s.settings);
  const vocab = useApp((s) => s.vocab);
  const init = useApp((s) => s.init);
  const setView = useApp((s) => s.setView);
  const toasts = useApp((s) => s.toasts);
  const dismissToast = useApp((s) => s.dismissToast);
  const [booted, setBooted] = useState(false);
  const autoSyncStarted = useRef(false);

  useEffect(() => {
    init().finally(() => setBooted(true));
  }, [init]);

  // 启动时自动同步：延后到首屏稳定之后，失败不阻塞阅读。
  useEffect(() => {
    if (!booted || autoSyncStarted.current) return;
    autoSyncStarted.current = true;
    const timer = setTimeout(() => {
      const cfg = useApp.getState().settings.sync;
      void autoSyncIfDue(cfg)
        .then((res) => {
          if (res) {
            useApp.getState().updateSettings((s) => {
              s.sync.lastSyncAt = Date.now();
            });
          }
        })
        .catch((e) => {
          const msg = e instanceof Error ? e.message : String(e);
          useApp.getState().toast(`自动同步失败：${msg}`, 'error');
        });
    }, 2500);
    return () => clearTimeout(timer);
  }, [booted]);

  // 全局拖拽导入
  useEffect(() => {
    const prevent = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  const dueCount = React.useMemo(() => vocab.filter((v) => !v.suspended && v.due <= Date.now()).length, [vocab]);

  if (!booted) {
    return (
      <div className="splash">
        <Logo size={52} />
        <div className="splash-name">巴别塔阅读</div>
        <div className="splash-sub">Babel Reader</div>
      </div>
    );
  }

  if (view === 'reader') {
    return (
      <div className="app app-reader">
        <Reader />
        <Toasts items={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  return (
    <div className={cn('app', `theme-${settings.reader.theme}`)}>
      <aside className="sidebar">
        <div className="brand">
          <Logo size={34} />
          <div className="brand-text">
            <strong>巴别塔阅读</strong>
            <span>Babel Reader</span>
          </div>
        </div>

        <nav className="nav">
          {NAV.map((item) => (
            <button key={item.key} className={cn('nav-item', view === item.key && 'is-active')} onClick={() => setView(item.key)}>
              <span className="nav-icon">
                <Icon name={item.icon} size={19} />
              </span>
              <span className="nav-label">{item.label}</span>
              {item.key === 'review' && dueCount > 0 && <span className="nav-badge">{dueCount}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sync-pill" onClick={() => setView('settings')}>
            <span className={cn('dot', settings.sync.enabled ? 'dot-on' : 'dot-off')} />
            <span>{settings.sync.enabled ? '云同步已开启' : '本地模式'}</span>
          </div>
          <div className="ver">v{__APP_VERSION__} · 开源版</div>
        </div>
      </aside>

      <main className="main">
        {view === 'library' && <Library />}
        {view === 'vocab' && <VocabView />}
        {view === 'review' && <ReviewView />}
        {view === 'notes' && <NotesView />}
        {view === 'settings' && <SettingsView />}
      </main>

      <Toasts items={toasts} onDismiss={dismissToast} />
    </div>
  );
}
