import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { decryptValue, encryptValue, hmacValue, sha256 } from '../src/common/crypto/crypto.util';
import { ageInYears, generateCpf, isValidCpf, maskCpf, onlyDigits, slugify, timeToMinutes } from '../src/common/utils/br.util';

test('CPF: valida dígitos verificadores', () => {
  assert.equal(isValidCpf('529.982.247-25'), true);
  assert.equal(isValidCpf('52998224725'), true);
  assert.equal(isValidCpf('529.982.247-24'), false);
  assert.equal(isValidCpf('111.111.111-11'), false);
  assert.equal(isValidCpf('123'), false);
});

test('CPF: gerador produz CPFs válidos', () => {
  for (let i = 0; i < 500; i++) assert.equal(isValidCpf(generateCpf(i)), true, generateCpf(i));
});

test('CPF: máscara não expõe início nem dígitos verificadores', () => {
  assert.equal(maskCpf('52998224725'), '***.982.247-**');
});

test('Criptografia AES-256-GCM: ida e volta, IV aleatório e detecção de adulteração', () => {
  const key = randomBytes(32).toString('base64');
  const a = encryptValue('52998224725', key);
  const b = encryptValue('52998224725', key);
  assert.notEqual(a, b);
  assert.equal(decryptValue(a, key), '52998224725');
  const parts = a.split(':');
  parts[3] = Buffer.from('00000000000', 'utf8').toString('base64');
  assert.throws(() => decryptValue(parts.join(':'), key));
  assert.throws(() => decryptValue(a, randomBytes(32).toString('base64')));
});

test('HMAC e SHA-256 determinísticos', () => {
  assert.equal(hmacValue('x', 'k'), hmacValue('x', 'k'));
  assert.notEqual(hmacValue('x', 'k'), hmacValue('x', 'k2'));
  assert.equal(sha256('abc').length, 64);
});

test('Utilidades: dígitos, slug, idade, horário', () => {
  assert.equal(onlyDigits('(85) 99999-0000'), '85999990000');
  assert.equal(slugify('São João do Jaguaribe'), 'sao-joao-do-jaguaribe');
  assert.equal(slugify('  Técnico em ar-condicionado  '), 'tecnico-em-ar-condicionado');
  assert.equal(ageInYears(new Date('2008-12-03T00:00:00Z'), new Date('2026-12-02T00:00:00Z')), 17);
  assert.equal(ageInYears(new Date('2008-12-02T00:00:00Z'), new Date('2026-12-02T00:00:00Z')), 18);
  assert.equal(timeToMinutes('08:30'), 510);
});
