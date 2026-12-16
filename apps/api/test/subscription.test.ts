import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMonths, computeActiveUntil, firstDueDate, isActive, toCents } from '../src/subscriptions/subscription.util';

test('addMonths não pula o fim do mês', () => {
  assert.equal(addMonths(new Date('2026-01-31T12:00:00Z'), 1).toISOString().slice(0, 10), '2026-02-28');
  assert.equal(addMonths(new Date('2026-03-15T12:00:00Z'), 12).toISOString().slice(0, 10), '2027-03-15');
});

test('pagamento mensal ativa até vencimento + 1 mês + carência', () => {
  const until = computeActiveUntil({ dueDate: '2026-12-16', cycle: 'MONTHLY', grace: 3 });
  // 16/01/2027 23:59:59 em Fortaleza + 3 dias
  assert.equal(until.toISOString(), '2027-01-20T02:59:59.000Z');
});

test('pagar adiantado soma ao período já pago', () => {
  const current = new Date('2027-01-20T02:59:59.000Z'); // pago até 16/01 + 3 dias
  const until = computeActiveUntil({ dueDate: '2027-01-16', cycle: 'MONTHLY', currentActiveUntil: current, grace: 3 });
  assert.equal(until.toISOString(), '2027-02-20T02:59:59.000Z');
});

test('primeira cobrança: hoje se inativo, fim do período pago se ativo', () => {
  const now = new Date('2026-12-16T15:00:00Z');
  assert.equal(firstDueDate(null, now), '2026-12-16');
  process.env.SUBSCRIPTION_GRACE_DAYS = '3';
  assert.equal(firstDueDate(new Date('2027-01-20T02:59:59Z'), now), '2027-01-16');
});

test('auxiliares', () => {
  assert.equal(toCents(29.9), 2990);
  assert.equal(isActive(new Date(Date.now() + 1000)), true);
  assert.equal(isActive(null), false);
});

test('teste grátis: 30 dias + tolerância, e o 1º vencimento pago cai no fim do teste', async () => {
  const { trialActiveUntil, nextCycleDueDate } = await import('../src/subscriptions/subscription.util');
  process.env.SUBSCRIPTION_GRACE_DAYS = '3';
  const now = new Date('2026-12-16T19:30:00Z'); // 16/12 16:30 em Fortaleza
  const until = trialActiveUntil(30, null, now);
  assert.equal(until.toISOString(), '2027-01-19T02:59:59.000Z');
  assert.equal(firstDueDate(until, now), '2027-01-15');
  assert.equal(nextCycleDueDate('2027-01-31', 'MONTHLY'), '2027-02-28');
});
