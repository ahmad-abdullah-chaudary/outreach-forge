import { useState, useRef } from 'react';
import { clamp, statusMeta } from '../utils/constants';
import { Icons } from './Icons';

export const Badge = ({ status, label }) => {
  const m = statusMeta[status] || { color: '#475569', bg: '#f1f5f9', border: '#cbd5e1' };
  return (
    <span style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 6,
      padding: '3px 10px',
      borderRadius: 100,
      background: m.bg,
      border: `1px solid ${m.border || `${m.color}33`}`,
      color: m.color,
      fontSize: 10.5,
      fontWeight: 700,
      letterSpacing: 0.35,
      whiteSpace: 'nowrap',
      fontFamily: 'var(--font-mono)',
      textTransform: 'uppercase',
    }}>
      <span style={{ width: 5.5, height: 5.5, borderRadius: '50%', background: m.color, flexShrink: 0 }} />
      {label || status}
    </span>
  );
};

export const Chip = ({ label, color = 'var(--accent)', onRemove }) => (
  <span style={{
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '4px 10px',
    borderRadius: 7,
    background: 'var(--bg3)',
    border: '1px solid var(--border2)',
    color,
    fontSize: 12,
    fontWeight: 600,
  }}>
    {label}
    {onRemove && (
      <span onClick={onRemove} style={{ cursor: 'pointer', opacity: 0.7, fontSize: 15, lineHeight: 1, marginLeft: 2 }}>×</span>
    )}
  </span>
);

export const Btn = ({ children, variant = 'primary', size = 'md', loading, icon, style: s, className = '', ...props }) => {
  const variants = {
    primary: { background: 'var(--accent)', color: '#ffffff', boxShadow: '0 1px 3px rgba(37, 99, 235, 0.25)' },
    success: { background: 'var(--green)', color: '#ffffff', boxShadow: '0 1px 3px rgba(5, 150, 105, 0.25)' },
    secondary: { background: '#ffffff', color: 'var(--text0)', borderColor: 'var(--border2)', boxShadow: 'var(--shadow-sm)' },
    ghost: { background: 'transparent', color: 'var(--text1)', borderColor: 'transparent' },
    danger: { background: 'var(--red-soft)', color: 'var(--red)', borderColor: '#fecaca' },
    warning: { background: 'var(--yellow-soft)', color: 'var(--yellow)', borderColor: '#fde68a' },
  };
  const sizes = {
    sm: { padding: '6px 12px', fontSize: 12 },
    md: { padding: '8px 16px', fontSize: 13.5 },
    lg: { padding: '11px 22px', fontSize: 14.5 },
  };

  return (
    <button
      {...props}
      className={`of-btn of-btn-${variant} ${className}`}
      disabled={props.disabled || loading}
      style={{ ...variants[variant], ...sizes[size], ...s }}
    >
      {loading ? (
        <div style={{ width: 13, height: 13, border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin .6s linear infinite' }} />
      ) : icon ? (
        <span style={{ display: 'inline-flex', alignItems: 'center' }}>{icon}</span>
      ) : null}
      {children}
    </button>
  );
};

export const Card = ({ children, style, onClick, hover, glass, className = '' }) => (
  <div
    onClick={onClick}
    className={`of-card ${hover || onClick ? 'of-card-interactive' : ''} ${glass ? 'glass' : ''} ${className}`}
    style={style}
  >
    {children}
  </div>
);

export const Section = ({ title, sub, action, children, style }) => (
  <div style={{ animation: 'fade-in 0.25s ease-out', ...style }}>
    {(title || action) && (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 22, gap: 16, flexWrap: 'wrap' }}>
        <div>
          {title && (
            <h2 style={{ fontSize: 26, fontWeight: 700, color: 'var(--text0)', margin: 0, fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>
              {title}
            </h2>
          )}
          {sub && <p style={{ color: 'var(--text2)', fontSize: 13.5, marginTop: 4, fontWeight: 400 }}>{sub}</p>}
        </div>
        {action && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{action}</div>}
      </div>
    )}
    {children}
  </div>
);

export const Stat = ({ label, value, sub, color = 'var(--text0)', trend, icon }) => (
  <Card style={{ position: 'relative', overflow: 'hidden', padding: '18px 20px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
      <div style={{ color: 'var(--text2)', fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
        {icon && <span style={{ color: 'var(--text3)', display: 'inline-flex' }}>{icon}</span>}
        {label}
      </div>
      {trend !== undefined && trend !== 0 && (
        <div style={{
          padding: '2px 7px',
          borderRadius: 6,
          background: trend >= 0 ? 'var(--green-soft)' : 'var(--red-soft)',
          color: trend >= 0 ? 'var(--green)' : 'var(--red)',
          fontSize: 11,
          fontWeight: 700,
        }}>
          {trend >= 0 ? '+' : ''}{trend}%
        </div>
      )}
    </div>
    <div style={{ fontSize: 30, fontWeight: 700, color, fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', lineHeight: 1.08 }}>
      {value}
    </div>
    {sub && <div style={{ color: 'var(--text2)', fontSize: 12, marginTop: 8, fontWeight: 500 }}>{sub}</div>}
  </Card>
);

export const Input = ({ label, helper, error, style: s, wrapStyle, ...props }) => (
  <div style={{ marginBottom: 16, ...wrapStyle }}>
    {label && <label style={{ display: 'block', color: 'var(--text1)', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>{label}</label>}
    <input
      {...props}
      className="of-input"
      style={{
        borderColor: error ? 'var(--red)' : undefined,
        ...s,
      }}
    />
    {helper && !error && <div style={{ color: 'var(--text2)', fontSize: 11.5, marginTop: 5 }}>{helper}</div>}
    {error && <div style={{ color: 'var(--red)', fontSize: 11.5, marginTop: 5, fontWeight: 500 }}>{error}</div>}
  </div>
);

export const Textarea = ({ label, ...props }) => (
  <div style={{ marginBottom: 16 }}>
    {label && <label style={{ display: 'block', color: 'var(--text1)', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>{label}</label>}
    <textarea
      {...props}
      className="of-input"
      style={{
        resize: 'vertical',
        minHeight: 105,
        ...props.style,
      }}
    />
  </div>
);

export const Select = ({ label, options, ...props }) => (
  <div style={{ marginBottom: 16 }}>
    {label && <label style={{ display: 'block', color: 'var(--text1)', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>{label}</label>}
    <select
      {...props}
      className="of-input"
      style={{ cursor: 'pointer', ...props.style }}
    >
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </div>
);

export const Toggle = ({ label, checked, onChange, desc }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 0', borderBottom: '1px solid var(--border)' }}>
    <div style={{ paddingRight: 20 }}>
      <div style={{ color: 'var(--text0)', fontSize: 13.5, fontWeight: 600 }}>{label}</div>
      {desc && <div style={{ color: 'var(--text2)', fontSize: 12, marginTop: 2, lineHeight: 1.45 }}>{desc}</div>}
    </div>
    <div
      onClick={() => onChange(!checked)}
      style={{
        width: 44,
        height: 24,
        borderRadius: 100,
        background: checked ? 'var(--accent)' : '#cbd5e1',
        position: 'relative',
        cursor: 'pointer',
        transition: 'background 0.2s ease',
        flexShrink: 0,
      }}
    >
      <div style={{
        position: 'absolute',
        top: 2.5,
        left: checked ? 22.5 : 2.5,
        width: 19,
        height: 19,
        borderRadius: '50%',
        background: '#ffffff',
        transition: 'left 0.2s ease',
        boxShadow: '0 1px 2px rgba(15, 23, 42, 0.2)',
      }} />
    </div>
  </div>
);

export const Modal = ({ title, subtitle, onClose, children, width = 640, noPad }) => (
  <div
    style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(15, 23, 42, 0.42)',
      zIndex: 1000,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 20,
      backdropFilter: 'blur(3px)',
      animation: 'fade-in 0.16s ease-out',
    }}
    onClick={onClose}
  >
    <div
      style={{
        background: '#ffffff',
        border: '1px solid var(--border)',
        borderRadius: 16,
        width,
        maxWidth: '100%',
        maxHeight: '90vh',
        overflow: 'hidden',
        animation: 'slide-up 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        boxShadow: 'var(--shadow-lg)',
        display: 'flex',
        flexDirection: 'column',
      }}
      onClick={e => e.stopPropagation()}
    >
      <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', background: '#ffffff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--text0)', fontFamily: 'var(--font-display)' }}>{title}</h3>
            {subtitle && <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text2)' }}>{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            style={{ background: 'var(--bg3)', border: '1px solid var(--border)', color: 'var(--text2)', padding: 6, borderRadius: 8, cursor: 'pointer', display: 'inline-flex' }}
          >
            <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
      </div>
      <div style={{ padding: noPad ? 0 : '22px 24px', overflowY: 'auto', flex: 1 }}>{children}</div>
    </div>
  </div>
);

export const ConfirmModal = ({ open, title, message, confirmLabel = 'Confirm', confirmVariant = 'danger', onConfirm, onCancel }) => {
  if (!open) return null;
  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.42)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(3px)' }}
      onClick={onCancel}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ background: '#ffffff', border: '1px solid var(--border)', borderRadius: 16, width: 430, maxWidth: '92vw', padding: 24, boxShadow: 'var(--shadow-lg)', animation: 'slide-up 0.18s ease-out' }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 20 }}>
          <div style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            background: confirmVariant === 'danger' ? 'var(--red-soft)' : 'var(--yellow-soft)',
            color: confirmVariant === 'danger' ? 'var(--red)' : 'var(--yellow)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            {Icons.alert(18)}
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text0)', marginBottom: 5, fontFamily: 'var(--font-display)' }}>{title}</div>
            <div style={{ fontSize: 13.5, color: 'var(--text2)', lineHeight: 1.5 }}>{message}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
          <Btn variant={confirmVariant === 'danger' ? 'danger' : confirmVariant === 'warning' ? 'warning' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Btn>
        </div>
      </div>
    </div>
  );
};

export const useConfirm = () => {
  const [dialog, setDialog] = useState(null);
  const resolve = useRef(null);

  const confirm = (opts) => new Promise(res => {
    resolve.current = res;
    setDialog(opts);
  });

  const handleConfirm = () => { setDialog(null); resolve.current?.(true); };
  const handleCancel = () => { setDialog(null); resolve.current?.(false); };

  const ConfirmUI = dialog ? (
    <ConfirmModal
      open
      title={dialog.title}
      message={dialog.message}
      confirmLabel={dialog.confirmLabel}
      confirmVariant={dialog.variant}
      onConfirm={handleConfirm}
      onCancel={handleCancel}
    />
  ) : null;

  return { confirm, ConfirmUI };
};

export const Tabs = ({ tabs, active, onChange }) => (
  <div style={{ display: 'inline-flex', gap: 4, padding: 4, background: 'var(--bg3)', borderRadius: 10, border: '1px solid var(--border)', marginBottom: 20, flexWrap: 'wrap' }}>
    {tabs.map(t => (
      <button
        key={t.id}
        onClick={() => onChange(t.id)}
        style={{
          padding: '7px 14px',
          borderRadius: 7,
          border: 'none',
          cursor: 'pointer',
          fontWeight: 600,
          fontSize: 12.5,
          transition: 'all 0.15s',
          background: active === t.id ? '#ffffff' : 'transparent',
          color: active === t.id ? 'var(--text0)' : 'var(--text2)',
          boxShadow: active === t.id ? 'var(--shadow-sm)' : 'none',
        }}
      >
        {t.label}
      </button>
    ))}
  </div>
);

export const Table = ({ cols, rows, empty = 'No data available' }) => (
  <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--border)', background: '#ffffff' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead>
        <tr style={{ background: 'var(--bg0)' }}>
          {cols.map((c, i) => (
            <th
              key={c.key || c.label || i}
              style={{ padding: '11px 16px', textAlign: 'left', color: 'var(--text2)', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6, borderBottom: '1px solid var(--border)' }}
            >
              {c.label || c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr><td colSpan={cols.length} style={{ padding: 48, textAlign: 'center', color: 'var(--text2)', fontSize: 13.5 }}>{empty}</td></tr>
        ) : rows.map((row, i) => (
          <tr
            key={row.id ? String(row.id) : i}
            className="of-tr"
            style={{ borderBottom: i < rows.length - 1 ? '1px solid var(--border)' : 'none' }}
          >
            {cols.map((c, j) => (
              <td key={c.key || c.label || j} style={{ padding: '13px 16px', color: 'var(--text1)', fontSize: 13.5, fontWeight: 500, ...c.style }}>
                {typeof c.render === 'function' ? c.render(row) : (typeof row[c.key] === 'object' ? JSON.stringify(row[c.key]) : row[c.key])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const ProgressBar = ({ value, max = 1, color = 'var(--accent)', height = 6, showLabel, warn, danger }) => {
  const pct = clamp((value / (max || 1)) * 100, 0, 100);
  const col = danger && value >= danger ? 'var(--red)' : warn && value >= warn ? 'var(--yellow)' : color;
  return (
    <div style={{ width: '100%' }}>
      <div style={{ height, background: '#e2e8f0', borderRadius: 100, overflow: 'hidden', width: '100%' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: col, borderRadius: 100, transition: 'width 0.5s ease' }} />
      </div>
      {showLabel && <div style={{ color: 'var(--text2)', fontSize: 11, marginTop: 4, fontWeight: 600, textAlign: 'right' }}>{Math.round(pct)}%</div>}
    </div>
  );
};

export const InfoBox = ({ type = 'info', children }) => {
  const styles = {
    info: { color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', icon: Icons.alert(16) },
    warn: { color: '#b45309', bg: '#fffbeb', border: '#fde68a', icon: Icons.alert(16) },
    error: { color: '#b91c1c', bg: '#fef2f2', border: '#fecaca', icon: Icons.alert(16) },
    success: { color: '#047857', bg: '#ecfdf5', border: '#a7f3d0', icon: Icons.check(16) },
  };
  const s = styles[type] || styles.info;
  return (
    <div style={{ border: `1px solid ${s.border}`, background: s.bg, borderRadius: 10, padding: '11px 14px', marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center' }}>
      <span style={{ color: s.color, display: 'inline-flex', flexShrink: 0 }}>{s.icon}</span>
      <div style={{ color: 'var(--text1)', fontSize: 13, fontWeight: 500, lineHeight: 1.5 }}>{children}</div>
    </div>
  );
};

export const Toast = ({ toasts }) => (
  <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 9999, display: 'flex', flexDirection: 'column', gap: 8 }}>
    {toasts.map(t => (
      <div key={t.id} style={{
        background: '#ffffff',
        border: `1px solid ${t.type === 'error' ? '#fecaca' : '#a7f3d0'}`,
        borderLeft: `4px solid ${t.type === 'error' ? 'var(--red)' : 'var(--green)'}`,
        borderRadius: 10,
        padding: '11px 16px',
        color: 'var(--text0)',
        fontSize: 13,
        fontWeight: 600,
        maxWidth: 380,
        boxShadow: 'var(--shadow-lg)',
        animation: 'slide-up 0.2s ease-out',
        display: 'flex',
        alignItems: 'center',
        gap: 9,
      }}>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: t.type === 'error' ? 'var(--red)' : 'var(--green)', flexShrink: 0 }} />
        {t.msg}
      </div>
    ))}
  </div>
);
