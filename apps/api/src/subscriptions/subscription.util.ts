/**
 * Regras de período da assinatura do profissional.
 * Sem dependências de runtime (só tipos), para poder ser testado com node --test.
 */
import type { Prisma } from '@prisma/client';

export type Cycle = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUALLY' | 'YEARLY';

export const MONTHS_BY_CYCLE: Record<Cycle, number> = { MONTHLY: 1, QUARTERLY: 3, SEMIANNUALLY: 6, YEARLY: 12 };

export const CYCLE_LABEL: Record<Cycle, string> = {
  MONTHLY: 'mensal',
  QUARTERLY: 'trimestral',
  SEMIANNUALLY: 'semestral',
  YEARLY: 'anual',
};

const DAY = 86_400_000;
const TZ = 'America/Fortaleza';

/** A assinatura é obrigatória para aparecer nas buscas e receber pedidos? (SUBSCRIPTION_REQUIRED=true) */
export function subscriptionRequired(): boolean {
  return ['true', '1', 'sim', 'yes'].includes(String(process.env.SUBSCRIPTION_REQUIRED ?? '').trim().toLowerCase());
}

/** Dias de tolerância depois do fim do período pago (SUBSCRIPTION_GRACE_DAYS, padrão 3). */
export function graceDays(): number {
  const n = Number(process.env.SUBSCRIPTION_GRACE_DAYS ?? 3);
  return Number.isFinite(n) && n >= 0 && n <= 30 ? Math.floor(n) : 3;
}

export function isActive(activeUntil: Date | string | null | undefined, now = new Date()): boolean {
  return !!activeUntil && new Date(activeUntil).getTime() > now.getTime();
}

/** Filtro do Prisma: só profissionais com assinatura em dia (vazio quando a assinatura não é obrigatória). */
export function activeSubscriptionWhere(now = new Date()): Prisma.ProfessionalWhereInput {
  return subscriptionRequired() ? { subscriptionActiveUntil: { gt: now } } : {};
}

/** O profissional pode aparecer e receber pedidos? */
export function canWork(activeUntil: Date | string | null | undefined, now = new Date()): boolean {
  return !subscriptionRequired() || isActive(activeUntil, now);
}

/** Data de hoje no fuso de Fortaleza, no formato AAAA-MM-DD (usado como vencimento no Asaas). */
export function todayBR(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);
}

/** AAAA-MM-DD de uma data, no fuso de Fortaleza. */
export function dateBR(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
}

/** "2026-01-31" → Date para colunas @db.Date */
export function toDbDate(ymd: string): Date {
  return new Date(`${ymd.slice(0, 10)}T00:00:00.000Z`);
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  // 31/01 + 1 mês vira o último dia de fevereiro, não 03/03
  if (d.getUTCDate() < day) d.setUTCDate(0);
  return d;
}

/**
 * Até quando o perfil fica ativo depois de pagar uma cobrança.
 * O período começa no fim do dia do vencimento (horário de Fortaleza) ou no fim do
 * período já pago, o que for maior — pagar adiantado não faz perder dias.
 */
export function computeActiveUntil(params: {
  dueDate: string;
  cycle: Cycle;
  currentActiveUntil?: Date | string | null;
  grace?: number;
}): Date {
  const grace = params.grace ?? graceDays();
  let start = new Date(`${params.dueDate.slice(0, 10)}T23:59:59-03:00`);
  if (params.currentActiveUntil) {
    const paidEnd = new Date(new Date(params.currentActiveUntil).getTime() - grace * DAY);
    if (paidEnd > start) start = paidEnd;
  }
  const end = addMonths(start, MONTHS_BY_CYCLE[params.cycle] ?? 1);
  return new Date(end.getTime() + grace * DAY);
}

/**
 * Vencimento da primeira cobrança de uma assinatura nova:
 * hoje, ou o fim do período já pago (sem a tolerância), se ele ainda não acabou.
 */
export function firstDueDate(currentActiveUntil: Date | string | null | undefined, now = new Date()): string {
  const today = todayBR(now);
  if (!isActive(currentActiveUntil, now)) return today;
  const paidEnd = dateBR(new Date(new Date(currentActiveUntil!).getTime() - graceDays() * DAY));
  return paidEnd > today ? paidEnd : today;
}

/** Valor em reais (Asaas) → centavos */
export const toCents = (value: number) => Math.round(Number(value) * 100);

/**
 * Fim do teste grátis: fim do dia (Fortaleza) de hoje + N dias, mais a tolerância.
 * Assim o 1º vencimento do plano pago (firstDueDate) cai exatamente no último dia do teste.
 * Se o profissional já estiver ativo, os dias do teste somam ao período atual.
 */
export function trialActiveUntil(days: number, currentActiveUntil?: Date | string | null, now = new Date()): Date {
  const grace = graceDays();
  let startDay = todayBR(now);
  if (isActive(currentActiveUntil, now)) {
    startDay = dateBR(new Date(new Date(currentActiveUntil!).getTime() - grace * DAY));
  }
  const end = new Date(`${startDay}T23:59:59-03:00`);
  return new Date(end.getTime() + (days + grace) * DAY);
}

/** Vencimento seguinte a uma cobrança paga (AAAA-MM-DD). */
export function nextCycleDueDate(dueDate: string, cycle: Cycle): string {
  return addMonths(new Date(`${dueDate.slice(0, 10)}T12:00:00Z`), MONTHS_BY_CYCLE[cycle] ?? 1).toISOString().slice(0, 10);
}
