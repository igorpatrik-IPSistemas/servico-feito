import type { BillingCycle, BookingStatus, PriceType, ProfessionalStatus, Service, SubscriptionStatus } from './types';

export const onlyDigits = (v: string) => v.replace(/\D/g, '');

/** Minúsculas e sem acentos, para comparar nomes ("São Paulo" = "sao paulo"). */
export const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function maskCpf(v: string) {
  const d = onlyDigits(v).slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

export function maskCep(v: string) {
  const d = onlyDigits(v).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export function maskPhone(v: string) {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function isValidCpf(v: string) {
  const cpf = onlyDigits(v);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const dv = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(cpf[9]) && dv(10) === Number(cpf[10]);
}

export const isValidEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
export const isStrongPassword = (v: string) => /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/.test(v);

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = (cents: number) => brl.format(cents / 100);

/** "150,00" → 15000 */
export function parseMoney(v: string): number | null {
  const clean = v.replace(/[^\d,.]/g, '').replace(/\./g, '').replace(',', '.');
  if (!clean) return null;
  const n = Math.round(Number(clean) * 100);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function centsToInput(cents: number | null | undefined) {
  if (!cents) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

export const PRICE_TYPE_LABEL: Record<PriceType, string> = {
  FIXED: 'Preço fixo',
  HOURLY: 'Por hora',
  ON_QUOTE: 'Orçamento sob consulta',
};

export function priceLabel(s: Pick<Service, 'priceType' | 'priceCents'>) {
  if (s.priceType === 'ON_QUOTE' || !s.priceCents) return 'Sob consulta';
  return s.priceType === 'HOURLY' ? `${money(s.priceCents)}/hora` : money(s.priceCents);
}

export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const STATUS_LABEL: Record<ProfessionalStatus, string> = {
  PENDING_APPROVAL: 'Em análise',
  APPROVED: 'Aprovado',
  REJECTED: 'Reprovado',
  SUSPENDED: 'Suspenso',
  DEACTIVATED: 'Desativado',
};

export const rating = (v: string | number) => Number(v || 0);

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: 'gray' | 'blue' | 'green' | 'yellow' | 'red' }> = {
  AWAITING_RESPONSE: { label: 'Aguardando resposta', tone: 'yellow' },
  ACCEPTED: { label: 'Aceito', tone: 'blue' },
  REJECTED: { label: 'Recusado', tone: 'red' },
  SCHEDULED: { label: 'Agendado', tone: 'blue' },
  IN_PROGRESS: { label: 'Em andamento', tone: 'blue' },
  AWAITING_CUSTOMER_CONFIRMATION: { label: 'Aguardando confirmação do cliente', tone: 'yellow' },
  COMPLETED: { label: 'Concluído', tone: 'green' },
  CANCELLED: { label: 'Cancelado', tone: 'gray' },
};

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Valor para <input type="datetime-local"> no horário local */
export function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Datas "só dia" vindas do banco (ex.: vencimento) — evita mostrar o dia anterior por causa do fuso. */
export function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export const CYCLE_SUFFIX: Record<BillingCycle, string> = {
  MONTHLY: '/mês',
  QUARTERLY: '/trimestre',
  SEMIANNUALLY: '/semestre',
  YEARLY: '/ano',
};

export const SUBSCRIPTION_STATUS: Record<SubscriptionStatus, { label: string; tone: 'gray' | 'blue' | 'green' | 'yellow' | 'red' }> = {
  NONE: { label: 'Sem assinatura', tone: 'gray' },
  TRIAL: { label: 'Teste grátis', tone: 'blue' },
  PENDING: { label: 'Aguardando pagamento', tone: 'yellow' },
  ACTIVE: { label: 'Ativa', tone: 'green' },
  OVERDUE: { label: 'Em atraso', tone: 'red' },
  SUSPENDED: { label: 'Suspensa', tone: 'red' },
  CANCELLED: { label: 'Cancelada', tone: 'gray' },
};
