import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCatalog, fromSourceFile, CATEGORIES, productName } from '../../shared/catalog.js';

const seed = JSON.parse(readFileSync(new URL('../../data/Katalog.txt', import.meta.url), 'utf8'));

test('KR-001/KR-002: seedfilen ger sju kategorier och 126 produkter; metadata är inte produkter', () => {
  const res = parseCatalog(fromSourceFile(seed));
  assert.equal(res.ok, true);
  assert.deepEqual(Object.keys(res.catalog.categories), CATEGORIES.map((c) => c.key));
  const total = Object.values(res.catalog.categories).reduce((n, a) => n + a.length, 0);
  assert.equal(total, 126);
  assert.equal(res.catalog.categories.cpu.length, 30);
});

test('KR-038: giltigt tomt svar är inte ett fel', () => {
  const empty = { categories: Object.fromEntries(CATEGORIES.map((c) => [c.key, []])) };
  const res = parseCatalog(empty);
  assert.equal(res.ok, true);
  assert.equal(res.isEmpty, true);
});

test('ogiltiga svar avvisas utan krasch', () => {
  for (const bad of [null, 'text', 42, [], {}, { categories: null }, { categories: { cpu: [] } }]) {
    const res = parseCatalog(bad);
    assert.equal(res.ok, false, JSON.stringify(bad));
    assert.ok(res.error);
  }
  const notArray = { categories: Object.fromEntries(CATEGORIES.map((c) => [c.key, []])) };
  notArray.categories.gpu = {};
  assert.equal(parseCatalog(notArray).ok, false);
});

test('dubblett-ID gör katalogen ogiltig', () => {
  const cats = Object.fromEntries(CATEGORIES.map((c) => [c.key, []]));
  cats.cpu = [{ id: 'a', vendor: 'x', model: 'y' }];
  cats.gpu = [{ id: 'a', vendor: 'x', model: 'z' }];
  assert.equal(parseCatalog({ categories: cats }).ok, false);
});

test('produkter utan giltigt ID hoppas över med varning', () => {
  const cats = Object.fromEntries(CATEGORIES.map((c) => [c.key, []]));
  cats.cpu = [{ vendor: 'x' }, 'skräp', { id: 'ok', vendor: 'A', model: 'B' }];
  const res = parseCatalog({ categories: cats });
  assert.equal(res.ok, true);
  assert.equal(res.catalog.categories.cpu.length, 1);
  assert.equal(res.warnings.length, 2);
});

test('produktnamn = tillverkare + modell, saknade värden fabriceras inte', () => {
  assert.equal(productName({ vendor: 'AMD', model: 'Ryzen 5' }), 'AMD Ryzen 5');
  assert.equal(productName({ id: 'x' }), 'Namn saknas (x)');
});
