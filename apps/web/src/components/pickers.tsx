import { useEffect, useId, useRef, useState } from 'react';
import { api, qs } from '../lib/api';
import { maskCep, onlyDigits } from '../lib/format';
import { useCategories, useDebounced } from '../lib/hooks';
import type { CepInfo, CityRef } from '../lib/types';
import { Field, InputField } from './ui';

// -----------------------------------------------------------------------------
// Cidade (autocompletar) — aceita também um CEP
// -----------------------------------------------------------------------------

export interface CityValue {
  cityId?: number;
  cep?: string;
  label: string;
}

export function CityPicker({
  value,
  onChange,
  label = 'Cidade',
  placeholder = 'Digite a cidade ou o CEP',
  allowCep = true,
  hideLabel,
}: {
  value: CityValue;
  onChange: (v: CityValue) => void;
  label?: string;
  placeholder?: string;
  allowCep?: boolean;
  hideLabel?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value.label);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<CityRef[]>([]);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(text, 250);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => setText(value.label), [value.label]);

  const digits = onlyDigits(text);
  const looksLikeCep = allowCep && digits.length === 8 && /^[\d\s.-]+$/.test(text);

  useEffect(() => {
    if (!open || debounced.trim().length < 2 || /^\d/.test(debounced)) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    api
      .get<CityRef[]>(`/locations/cities${qs({ q: debounced.trim() })}`, false)
      .then((r) => !cancelled && (setOptions(r.slice(0, 8)), setActive(0)))
      .catch(() => !cancelled && setOptions([]));
    return () => {
      cancelled = true;
    };
  }, [debounced, open]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const pick = (c: CityRef) => {
    const v = { cityId: c.id, label: `${c.name} - ${c.state.uf}` };
    setText(v.label);
    setOpen(false);
    onChange(v);
  };

  const pickCep = () => {
    const v = { cep: digits, label: maskCep(digits) };
    setText(v.label);
    setOpen(false);
    onChange(v);
  };

  const list = looksLikeCep ? [] : options;

  return (
    <div className="combo" ref={boxRef}>
      {!hideLabel && <label htmlFor={id}>{label}</label>}
      <input
        id={id}
        className="input"
        value={text}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={hideLabel ? label : undefined}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          if (!e.target.value) onChange({ label: '' });
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.min(a + 1, list.length - 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
          else if (e.key === 'Enter' && open && (list.length || looksLikeCep)) {
            e.preventDefault();
            if (looksLikeCep) pickCep();
            else pick(list[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && (list.length > 0 || looksLikeCep) && (
        <ul className="combo-list" id={`${id}-list`} role="listbox">
          {looksLikeCep && (
            <li role="option" aria-selected className="active" onMouseDown={(e) => (e.preventDefault(), pickCep())}>
              Buscar perto do CEP <b>{maskCep(digits)}</b>
            </li>
          )}
          {list.map((c, i) => (
            <li
              key={c.id}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : ''}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => (e.preventDefault(), pick(c))}
            >
              {c.name} <span className="muted">- {c.state.uf}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Categorias (seleção múltipla em "chips")
// -----------------------------------------------------------------------------

export function CategoryPicker({
  value,
  onChange,
  error,
  max = 10,
  disabled,
}: {
  value: number[];
  onChange: (ids: number[]) => void;
  error?: string | null;
  max?: number;
  disabled?: boolean;
}) {
  const categories = useCategories();
  const toggle = (id: number) => {
    if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else if (value.length < max) onChange([...value, id]);
  };
  return (
    <Field label="Categorias de serviço" error={error} hint={`Escolha até ${max}. Você aparece nas buscas de cada uma.`}>
      <div className="chips" role="group" aria-label="Categorias de serviço">
        {categories.length === 0 && <span className="muted small">Carregando categorias…</span>}
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={disabled}
            className={`chip${value.includes(c.id) ? ' chip-on' : ''}`}
            aria-pressed={value.includes(c.id)}
            onClick={() => toggle(c.id)}
          >
            {c.name}
          </button>
        ))}
      </div>
    </Field>
  );
}

// -----------------------------------------------------------------------------
// Endereço com preenchimento automático pelo CEP (ViaCEP via API)
// -----------------------------------------------------------------------------

export interface AddressForm {
  cep: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  reference: string;
  cityId?: number;
  cityLabel: string;
  label?: string;
}

export const emptyAddress: AddressForm = {
  cep: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  reference: '',
  cityLabel: '',
};

export function validateAddress(a: AddressForm): Partial<Record<keyof AddressForm, string>> {
  const e: Partial<Record<keyof AddressForm, string>> = {};
  if (onlyDigits(a.cep).length !== 8) e.cep = 'Informe um CEP com 8 dígitos.';
  if (!a.street.trim()) e.street = 'Informe a rua.';
  if (!a.number.trim()) e.number = 'Informe o número (ou S/N).';
  if (!a.neighborhood.trim()) e.neighborhood = 'Informe o bairro.';
  if (!a.cityId) e.cityLabel = 'Selecione a cidade.';
  return e;
}

export function toAddressPayload(a: AddressForm) {
  return {
    cep: onlyDigits(a.cep),
    street: a.street.trim(),
    number: a.number.trim(),
    complement: a.complement.trim() || undefined,
    neighborhood: a.neighborhood.trim(),
    reference: a.reference.trim() || undefined,
    cityId: a.cityId!,
    label: a.label?.trim() || undefined,
  };
}

export function AddressFields({
  value,
  onChange,
  errors = {},
  showReference = true,
  showLabel = false,
}: {
  value: AddressForm;
  onChange: (v: AddressForm) => void;
  errors?: Partial<Record<keyof AddressForm, string>>;
  showReference?: boolean;
  showLabel?: boolean;
}) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'error' | 'manual'>('idle');
  const [msg, setMsg] = useState<string | null>(null);
  const lastCep = useRef('');
  const set = (patch: Partial<AddressForm>) => onChange({ ...value, ...patch });

  const lookup = async (cep: string) => {
    if (cep === lastCep.current) return;
    lastCep.current = cep;
    setStatus('loading');
    setMsg(null);
    try {
      const info = await api.get<CepInfo>(`/locations/cep/${cep}`, false);
      if (!info.city.isActive) {
        setStatus('error');
        setMsg(`${info.city.name} - ${info.state.uf} ainda não é atendida pela plataforma.`);
        return;
      }
      onChange({
        ...value,
        cep: maskCep(cep),
        street: info.street ?? value.street,
        neighborhood: info.neighborhood ?? value.neighborhood,
        cityId: info.city.id,
        cityLabel: `${info.city.name} - ${info.state.uf}`,
      });
      setStatus(info.street ? 'idle' : 'manual');
      if (!info.street) setMsg('CEP geral da cidade: preencha a rua e o bairro.');
    } catch (e) {
      setStatus('manual');
      setMsg(`${(e as Error).message} Você pode preencher manualmente.`);
    }
  };

  return (
    <div className="grid-form">
      {showLabel && (
        <InputField
          label="Nome do endereço"
          optional
          placeholder="Ex.: Casa, Trabalho"
          value={value.label ?? ''}
          maxLength={40}
          onChange={(e) => set({ label: e.target.value })}
        />
      )}
      <InputField
        label="CEP"
        inputMode="numeric"
        autoComplete="postal-code"
        placeholder="00000-000"
        value={value.cep}
        error={errors.cep}
        hint={status === 'loading' ? 'Buscando endereço…' : msg ?? 'O endereço é preenchido automaticamente.'}
        onChange={(e) => {
          const masked = maskCep(e.target.value);
          set({ cep: masked });
          const d = onlyDigits(masked);
          if (d.length === 8) void lookup(d);
        }}
      />
      {status === 'manual' || !value.cityId ? (
        <CityPicker
          label="Cidade"
          allowCep={false}
          placeholder="Digite o nome da cidade"
          value={{ cityId: value.cityId, label: value.cityLabel }}
          onChange={(c) => set({ cityId: c.cityId, cityLabel: c.label })}
        />
      ) : (
        <InputField label="Cidade" value={value.cityLabel} readOnly error={errors.cityLabel} />
      )}
      {errors.cityLabel && (status === 'manual' || !value.cityId) && <p className="error-text small">{errors.cityLabel}</p>}
      <div className="span-2">
        <InputField label="Rua" autoComplete="address-line1" value={value.street} error={errors.street} onChange={(e) => set({ street: e.target.value })} />
      </div>
      <InputField label="Número" value={value.number} error={errors.number} maxLength={20} onChange={(e) => set({ number: e.target.value })} />
      <InputField label="Complemento" optional value={value.complement} maxLength={100} onChange={(e) => set({ complement: e.target.value })} />
      <InputField label="Bairro" value={value.neighborhood} error={errors.neighborhood} onChange={(e) => set({ neighborhood: e.target.value })} />
      {showReference && (
        <InputField label="Ponto de referência" optional value={value.reference} maxLength={150} onChange={(e) => set({ reference: e.target.value })} />
      )}
    </div>
  );
}
