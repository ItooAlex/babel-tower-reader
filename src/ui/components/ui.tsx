import React, { useEffect, useRef } from 'react';
import { cn } from '@/core/util';
import { Icon, type IconName } from './Icon';

/* --------------------------------------------------------------- Button */

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'ghost' | 'soft' | 'outline' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  block?: boolean;
}

export function Button({
  variant = 'soft',
  size = 'md',
  icon,
  iconRight,
  loading,
  block,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={cn('btn', `btn-${variant}`, `btn-${size}`, block && 'btn-block', loading && 'is-loading', className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <span className="spinner" /> : icon ? <Icon name={icon} size={size === 'sm' ? 15 : 17} /> : null}
      {children ? <span className="btn-label">{children}</span> : null}
      {iconRight ? <Icon name={iconRight} size={size === 'sm' ? 15 : 17} /> : null}
    </button>
  );
}

export function IconButton({
  name,
  label,
  active,
  className,
  size = 18,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { name: IconName; label: string; active?: boolean; size?: number }) {
  return (
    <button className={cn('icon-btn', active && 'is-active', className)} title={label} aria-label={label} {...rest}>
      <Icon name={name} size={size} />
    </button>
  );
}

/* ----------------------------------------------------------------- Modal */

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = 520,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  className?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cn('modal', className)} style={{ width }} role="dialog" aria-modal="true">
        {title && (
          <header className="modal-head">
            <h3>{title}</h3>
            <IconButton name="close" label="关闭" onClick={onClose} />
          </header>
        )}
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- Field */

export function Field({ label, hint, children, inline }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; inline?: boolean }) {
  return (
    <label className={cn('field', inline && 'field-inline')}>
      <span className="field-label">
        {label}
        {hint ? <em>{hint}</em> : null}
      </span>
      <span className="field-control">{children}</span>
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn('input', props.className)} />;
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn('input textarea', props.className)} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn('input select', props.className)} />;
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={cn('switch', checked && 'is-on', disabled && 'is-disabled')}
      onClick={() => !disabled && onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
}: {
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
}) {
  return (
    <div className={cn('segmented', `seg-${size}`)}>
      {options.map((o) => (
        <button key={o.value} className={cn('seg-item', value === o.value && 'is-active')} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size={14} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  suffix?: string;
}) {
  return (
    <div className="slider-row">
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ ['--p' as any]: `${((value - min) / (max - min)) * 100}%` }}
      />
      <span className="slider-val">
        {value}
        {suffix}
      </span>
    </div>
  );
}

/* ---------------------------------------------------------------- Toasts */

export function Toasts({ items, onDismiss }: { items: { id: number; text: string; kind: string }[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className={cn('toast', `toast-${t.kind}`)} onClick={() => onDismiss(t.id)}>
          <Icon name={t.kind === 'error' ? 'info' : t.kind === 'success' ? 'check' : 'sparkles'} size={16} />
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ misc */

export function EmptyState({ icon, title, desc, action }: { icon: IconName; title: string; desc?: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={26} />
      </div>
      <h3>{title}</h3>
      {desc && <p>{desc}</p>}
      {action}
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} />;
}

export function Divider({ label }: { label?: string }) {
  return <div className="divider">{label && <span>{label}</span>}</div>;
}

export function Popover({
  open,
  onClose,
  children,
  className,
  anchor = 'right',
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  anchor?: 'right' | 'left' | 'center';
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const t = setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div ref={ref} className={cn('popover', `pop-${anchor}`, className)}>
      {children}
    </div>
  );
}
