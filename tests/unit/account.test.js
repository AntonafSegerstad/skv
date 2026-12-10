// Steg 2: validering av kunduppgifter (D-17) och lösenordsskydd (KR-048).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProfile, normalizeEmail, PASSWORD_MIN } from '../../shared/account.js';
import { hashPassword, verifyPassword, newToken, hashToken } from '../../server/auth.js';

const valid = { name: 'Anna Andersson', email: 'Anna@Exempel.se', password: 'julklapp2026!', street: 'Tomtegatan 1', postalCode: '12345', city: 'Stockholm', phone: '' };

test('KR-039/D-17: giltiga uppgifter godkänns och normaliseras', () => {
  const r = validateProfile(valid, { requirePassword: true });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.value.email, 'anna@exempel.se');
  assert.equal(r.value.postalCode, '123 45');
  assert.equal(r.value.phone, null);
  assert.equal(r.value.password, valid.password);
});

test('KR-039/KR-060: saknade och ogiltiga värden stoppas med begripligt meddelande per fält', () => {
  const r = validateProfile({ name: ' ', email: 'inte-en-adress', password: 'kort', street: '', postalCode: '1234', city: '', phone: 'abc' }, { requirePassword: true });
  assert.equal(r.ok, false);
  for (const f of ['name', 'email', 'password', 'street', 'postalCode', 'city', 'phone']) assert.ok(r.errors[f], `fel för ${f}`);
  assert.match(r.errors.password, new RegExp(String(PASSWORD_MIN)));
  assert.match(r.errors.postalCode, /fem siffror/);
  assert.match(r.errors.email, /e-post/i);
});

test('D-17: adress krävs; telefon är valfri men kontrolleras om den anges', () => {
  assert.equal(validateProfile({ ...valid, street: '' }, { requirePassword: true }).ok, false);
  assert.equal(validateProfile({ ...valid, phone: '070-123 45 67' }, { requirePassword: true }).value.phone, '070-123 45 67');
  assert.equal(validateProfile({ ...valid, phone: '12' }, { requirePassword: true }).ok, false);
});

test('profiländring utan lösenord kräver inget lösenord', () => {
  const { password, ...rest } = valid;
  assert.equal(validateProfile(rest).ok, true);
});

test('normalizeEmail tar bort mellanslag och gör gemener', () => {
  assert.equal(normalizeEmail('  A@B.SE '), 'a@b.se');
  assert.equal(normalizeEmail(undefined), '');
});

test('KR-048: lösenord lagras som saltad envägshash och kan verifieras', async () => {
  const h1 = await hashPassword('julklapp2026!');
  const h2 = await hashPassword('julklapp2026!');
  assert.notEqual(h1, h2, 'olika salt');
  assert.doesNotMatch(h1, /julklapp/);
  assert.match(h1, /^scrypt\$/);
  assert.equal(await verifyPassword('julklapp2026!', h1), true);
  assert.equal(await verifyPassword('fel-lösenord!', h1), false);
  assert.equal(await verifyPassword('x', 'trasig-hash'), false);
});

test('sessionstoken är slumpad och lagras bara som hash', () => {
  const t = newToken();
  assert.ok(t.length >= 40);
  assert.notEqual(newToken(), t);
  assert.equal(hashToken(t), hashToken(t));
  assert.notEqual(hashToken(t), t);
});
