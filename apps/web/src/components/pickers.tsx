import { useEffect, useId, useRef, useState } from 'react';
import { api, qs } from '../lib/api';
import { maskCep, normalize, onlyDigits } from '../lib/format';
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
  error,
}: {
  value: CityValue;
  onChange: (v: CityValue) => void;
  label?: string;
  placeholder?: string;
  allowCep?: boolean;
  hideLabel?: boolean;
  error?: string | null;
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
  const [notFound, setNotFound] = useState(false);

  /**
   * Ao sair do campo sem escolher na lista, tenta reconhecer a cidade digitada
   * ("fortaleza", "Fortaleza - CE", "sao paulo/sp"). Se houver uma só correspondência, ela é selecionada.
   */
  const resolve = async () => {
    const raw = text.trim();
    if (!raw || (raw === value.label && (value.cityId || value.cep))) return;
    if (looksLikeCep) return pickCep();
    const ufMatch = raw.match(/\s*[-–/,]\s*([A-Za-z]{2})$/);
    const name = ufMatch ? raw.slice(0, ufMatch.index).trim() : raw;
    const uf = ufMatch?.[1].toUpperCase();
    if (name.length < 2) return;
    try {
      const found = await api.get<CityRef[]>(`/locations/cities${qs({ q: name, uf })}`, false);
      const inUf = uf ? found.filter((c) => c.state.uf === uf) : found;
      const exact = inUf.filter((c) => normalize(c.name) === normalize(name));
      const choice = exact.length === 1 ? exact[0] : inUf.length === 1 ? inUf[0] : null;
      if (choice) {
        setNotFound(false);
        pick(choice);
      } else {
        setNotFound(true);
        setOpen(false);
        onChange({ label: raw });
      }
    } catch {
      /* sem conexão: mantém o texto; a validação do formulário avisa */
    }
  };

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
        onBlur={() => void resolve()}
        onChange={(e) => {
          setNotFound(false);
          setText(e.target.value);
          setOpen(true);
          if (!e.target.value) onChange({ label: '' });
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.min(a + 1, list.length - 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
          else if (e.key === 'Tab' && open && list.length && text.trim() !== value.label) pick(list[active]);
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
      {notFound ? (
        <p className="field-msg error-text">Cidade não encontrada. Digite o nome e escolha uma opção da lista.</p>
      ) : error ? (
        <p className="field-msg error-text">{error}</p>
      ) : null}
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
  if (!a.cityId) e.cityLabel = a.cityLabel.trim() ? 'Cidade não reconhecida. Escolha uma opção da lista.' : 'Informe a cidade.';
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
  const numberId = useId();
  // Sempre o valor mais recente: as consultas de CEP e cidade são assíncronas e não podem
  // sobrescrever o que o usuário digitou enquanto elas estavam em andamento.
  const latest = useRef(value);
  latest.current = value;
  const set = (patch: Partial<AddressForm>) => {
    latest.current = { ...latest.current, ...patch };
    onChange(latest.current);
  };

  /** Consulta o CEP quando o usuário sai do campo (blur). */
  const lookup = async (cep: string) => {
    if (!cep) return;
    if (cep.length !== 8) {
      setStatus('error');
      setMsg('CEP incompleto: informe os 8 dígitos.');
      return;
    }
    if (cep === lastCep.current && latest.current.cityId) return;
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
      set({
        cep: maskCep(cep),
        street: info.street ?? '',
        neighborhood: info.neighborhood ?? '',
        // O "complemento" do ViaCEP descreve a faixa do CEP (ex.: "até 1500/1501"), não o apto/casa: não é copiado.
        cityId: info.city.id,
        cityLabel: `${info.city.name} - ${info.state.uf}`,
      });
      setStatus(info.street ? 'idle' : 'manual');
      setMsg(info.street ? 'Endereço encontrado. Confira e informe o número.' : 'CEP geral da cidade: preencha a rua e o bairro.');
      // Leva o cursor para o próximo campo que falta preencher
      setTimeout(() => {
        const next = info.street ? document.getElementById(numberId) : null;
        next?.focus();
      }, 0);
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
        error={errors.cep ?? (status === 'error' ? msg : null)}
        hint={status === 'loading' ? 'Buscando endereço…' : msg ?? 'Digite o CEP e saia do campo: o endereço é preenchido automaticamente.'}
        onChange={(e) => {
          set({ cep: maskCep(e.target.value) });
          if (status === 'error') {
            setStatus('idle');
            setMsg(null);
          }
        }}
        onBlur={(e) => void lookup(onlyDigits(e.target.value))}
        onKeyDown={(e) => {
          // Enter no CEP também busca, sem enviar o formulário
          if (e.key === 'Enter') {
            e.preventDefault();
            void lookup(onlyDigits(e.currentTarget.value));
          }
        }}
      />
      {status === 'manual' || !value.cityId ? (
        <CityPicker
          label="Cidade"
          allowCep={false}
          placeholder="Digite o nome da cidade"
          value={{ cityId: value.cityId, label: value.cityLabel }}
          onChange={(c) => set({ cityId: c.cityId, cityLabel: c.label })}
          error={errors.cityLabel}
        />
      ) : (
        <InputField label="Cidade" value={value.cityLabel} readOnly error={errors.cityLabel} />
      )}
      <div className="span-2">
        <InputField label="Rua" autoComplete="address-line1" value={value.street} error={errors.street} onChange={(e) => set({ street: e.target.value })} />
      </div>
      <InputField id={numberId} label="Número" value={value.number} error={errors.number} maxLength={20} onChange={(e) => set({ number: e.target.value })} />
      <InputField label="Complemento" optional value={value.complement} maxLength={100} onChange={(e) => set({ complement: e.target.value })} />
      <InputField label="Bairro" value={value.neighborhood} error={errors.neighborhood} onChange={(e) => set({ neighborhood: e.target.value })} />
      {showReference && (
        <InputField label="Ponto de referência" optional value={value.reference} maxLength={150} onChange={(e) => set({ reference: e.target.value })} />
      )}
    </div>
  );
}
