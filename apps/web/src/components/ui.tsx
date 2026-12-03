import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { initials } from '../lib/format';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  block?: boolean;
};

export function Button({ variant = 'primary', size = 'md', loading, block, className = '', children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      className={`btn btn-${variant} btn-${size}${block ? ' btn-block' : ''} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <span className="spinner spinner-sm" aria-hidden />}
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
  htmlFor,
  optional,
}: {
  label: string;
  error?: string | null;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
  optional?: boolean;
}) {
  return (
    <div className={`field${error ? ' field-error' : ''}`}>
      <label htmlFor={htmlFor}>
        {label}
        {optional && <span className="optional"> (opcional)</span>}
      </label>
      {children}
      {error ? <p className="field-msg error-text">{error}</p> : hint ? <p className="field-msg">{hint}</p> : null}
    </div>
  );
}

type InputFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string | null;
  hint?: string;
  optional?: boolean;
};

export function InputField({ label, error, hint, optional, id, ...rest }: InputFieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field label={label} error={error} hint={hint} htmlFor={fieldId} optional={optional}>
      <input id={fieldId} className="input" aria-invalid={!!error || undefined} {...rest} />
    </Field>
  );
}

type TextareaFieldProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string | null; hint?: string; optional?: boolean };

export function TextareaField({ label, error, hint, optional, id, ...rest }: TextareaFieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field label={label} error={error} hint={hint} htmlFor={fieldId} optional={optional}>
      <textarea id={fieldId} className="input textarea" aria-invalid={!!error || undefined} {...rest} />
    </Field>
  );
}

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string | null; hint?: string; children: ReactNode };

export function SelectField({ label, error, hint, id, children, ...rest }: SelectFieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field label={label} error={error} hint={hint} htmlFor={fieldId}>
      <select id={fieldId} className="input" {...rest}>
        {children}
      </select>
    </Field>
  );
}

export function PasswordField(props: Omit<InputFieldProps, 'type'>) {
  const [show, setShow] = useState(false);
  return (
    <div className="password-wrap">
      <InputField {...props} type={show ? 'text' : 'password'} />
      <button type="button" className="password-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}>
        {show ? 'Ocultar' : 'Mostrar'}
      </button>
    </div>
  );
}

export function Alert({ kind = 'info', title, children }: { kind?: 'info' | 'success' | 'warning' | 'error'; title?: string; children?: ReactNode }) {
  return (
    <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {title && <strong>{title}</strong>}
      {children && <div>{children}</div>}
    </div>
  );
}

export function Spinner({ label = 'Carregando…' }: { label?: string }) {
  return (
    <div className="loading">
      <span className="spinner" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function Stars({ value, count, size = 'md' }: { value: number; count?: number; size?: 'sm' | 'md' | 'lg' }) {
  const rounded = Math.round(value * 2) / 2;
  return (
    <span className={`stars stars-${size}`} aria-label={`Nota ${value.toFixed(1)} de 5${count !== undefined ? `, ${count} avaliações` : ''}`}>
      <span className="stars-icons" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={i <= rounded ? 'star full' : i - 0.5 === rounded ? 'star half' : 'star'}>
            ★
          </span>
        ))}
      </span>
      {count !== undefined && (
        <span className="stars-text">
          {count > 0 ? (
            <>
              <b>{value.toFixed(1)}</b> ({count} {count === 1 ? 'avaliação' : 'avaliações'})
            </>
          ) : (
            'Sem avaliações ainda'
          )}
        </span>
      )}
    </span>
  );
}

export function Avatar({ name, url, size = 48 }: { name: string; url?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  return url && !broken ? (
    <img className="avatar" src={url} alt={name} width={size} height={size} style={{ width: size, height: size }} onError={() => setBroken(true)} />
  ) : (
    <span className="avatar avatar-initials" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-label={name}>
      {initials(name)}
    </span>
  );
}

export function Badge({ tone = 'gray', children }: { tone?: 'gray' | 'blue' | 'green' | 'yellow' | 'red'; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden>
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="M21 21l-4.3-4.3" />
        </svg>
      </div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // onClose costuma ser uma função nova a cada render: guardamos numa ref para o efeito
  // rodar só quando a janela abre (antes, o foco voltava ao início a cada tecla digitada).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    document.addEventListener('keydown', onKey);
    // Foco no primeiro campo do formulário (não no botão de fechar)
    ref.current?.querySelector<HTMLElement>('.modal-body input:not([type=hidden]), .modal-body select, .modal-body textarea, .modal-body button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={`toggle${disabled ? ' disabled' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden>
        <span className="toggle-thumb" />
      </span>
      <span>{label}</span>
    </label>
  );
}

/** Seleção de arquivo de imagem com validação no navegador (o servidor valida de novo). */
export function ImagePicker({
  label,
  onPick,
  loading,
  disabled,
  variant = 'secondary',
}: {
  label: string;
  onPick: (file: File) => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="image-picker">
      <input
        ref={ref}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setError('Use JPG, PNG ou WEBP.');
          if (file.size > 5 * 1024 * 1024) return setError('A imagem deve ter no máximo 5 MB.');
          setError(null);
          onPick(file);
        }}
      />
      <Button type="button" variant={variant} size="sm" loading={loading} disabled={disabled} onClick={() => ref.current?.click()}>
        {label}
      </Button>
      {error && <span className="error-text small">{error}</span>}
    </span>
  );
}

export function Pagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pagination" aria-label="Paginação">
      <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        ← Anterior
      </Button>
      <span>
        Página {page} de {totalPages}
      </span>
      <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Próxima →
      </Button>
    </nav>
  );
}

const STAR_LABELS = ['', 'Ruim', 'Regular', 'Bom', 'Muito bom', 'Excelente'];

/** Seleção de 1 a 5 estrelas (teclado: setas esquerda/direita). */
export function StarInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="star-input">
      <div
        role="radiogroup"
        aria-label="Nota de 1 a 5 estrelas"
        onMouseLeave={() => setHover(0)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') (e.preventDefault(), onChange(Math.min(5, value + 1)));
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') (e.preventDefault(), onChange(Math.max(1, value - 1)));
        }}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} ${n === 1 ? 'estrela' : 'estrelas'} — ${STAR_LABELS[n]}`}
            tabIndex={value === n || (!value && n === 1) ? 0 : -1}
            className={n <= shown ? 'star-btn on' : 'star-btn'}
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(n)}
          >
            ★
          </button>
        ))}
      </div>
      <span className="star-input-label">{shown ? STAR_LABELS[shown] : 'Toque nas estrelas'}</span>
    </div>
  );
}
