// Kompletterande acceptanstester: tangentbord (KR-054), lagringsfel (KR-040), sista platsen (KR-044) och XSS (OWASP A03).
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { ACCEPTANCE_STORE } from '../../playwright.config.js';

const SEED = new URL('../../data/Katalog.txt', import.meta.url);
const email = () => `krav-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@exempel.se`;

async function register(page) {
  const r = await page.request.post('/api/account/register', { data: { name: 'Krav Testsson', email: email(), password: 'julklapp2026!', street: 'Tomtegatan 1', postalCode: '12345', city: 'Mora' } });
  expect(r.status()).toBe(201);
}
/** Tabbar tills elementet har fokus (max 80 steg) – bevisar att det nås med tangentbord. */
async function tabTo(page, locator, max = 80) {
  for (let i = 0; i < max; i++) {
    if (await locator.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Elementet nåddes inte med Tab');
}

test.beforeEach(async ({ page }) => {
  writeFileSync(ACCEPTANCE_STORE, readFileSync(SEED));
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/');
  await expect(page.locator('.preset-card').first()).toBeVisible();
});

test('KR-054: hela köpet som gäst går att göra med enbart tangentbord', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const buy = page.locator('.preset-card', { hasText: 'Kontor & studier' }).getByRole('button', { name: /^Lägg i varukorg/ });
  await tabTo(page, buy);
  await page.keyboard.press('Enter');
  await expect(page.locator('#cart-count')).toHaveText('1');
  await tabTo(page, page.locator('#cart-button'), 200);
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByRole('link', { name: 'Till kassan' }), 20);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Kassa', level: 1 })).toBeFocused();
  await tabTo(page, page.locator('#checkout-name'));
  await page.keyboard.type('Tangent Bordsson');
  await page.keyboard.press('Tab'); await page.keyboard.type(email());
  await page.keyboard.press('Tab'); // telefon (valfritt)
  await tabTo(page, page.locator('#checkout-street')); await page.keyboard.type('Pilgatan 2');
  await page.keyboard.press('Tab'); await page.keyboard.type('12345');
  await page.keyboard.press('Tab'); await page.keyboard.type('Mora');
  await tabTo(page, page.locator('.slot-option input:not([disabled])').first());
  await page.keyboard.press('Space');
  await expect(page.locator('.slot-option.is-chosen')).toHaveCount(1);
  await tabTo(page, page.getByRole('button', { name: 'Bekräfta beställning' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Tack för din beställning/ })).toBeFocused();
});

test('KR-040: vid lagringsfel visas ingen bekräftelse och kunden kan försöka igen', async ({ page }) => {
  await register(page);
  await page.goto('/#konto');
  await page.reload();
  await page.locator('#profile-city').fill('Kiruna');
  await page.route('**/api/account/me', (route) => (route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Ett internt fel uppstod."}' })
    : route.continue()));
  await page.getByRole('button', { name: 'Spara ändringar' }).click();
  await expect(page.locator('#profile-summary')).toContainText('Ändringarna sparades inte');
  await expect(page.locator('#profile-summary')).not.toContainText('sparade.');
  await expect(page.locator('#profile-city')).toHaveValue('Kiruna'); // KR-041
  await page.unroute('**/api/account/me');
  await page.getByRole('button', { name: 'Spara ändringar' }).click();
  await expect(page.locator('#profile-summary')).toContainText('Dina uppgifter är sparade.');
});

test('KR-044: om sista platsen hann tas får kunden välja en ny tid och inget bekräftas', async ({ page }) => {
  await register(page);
  await page.locator('.preset-card', { hasText: 'Kontor & studier' }).getByRole('button', { name: /^Lägg i varukorg/ }).click();
  await page.goto('/#kassa');
  await page.reload();
  const first = page.locator('.slot-option:not(.is-full)').first();
  const label = (await first.locator('.slot-time').textContent()).trim();
  await first.click();
  await page.route('**/api/orders', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'slot_full', error: `Tiden ${label} hann bli fullbokad. Välj en ny tid.` }) }), { times: 1 });
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.locator('#checkout-summary')).toContainText('Välj en ny tid');
  await expect(page.locator('#checkout-summary')).toContainText('Beställningen har inte skickats');
  await expect(page.locator('.slot-option.is-chosen')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Tack/ })).toHaveCount(0);
  await page.locator('.slot-option:not(.is-full)').nth(1).click();
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.getByRole('heading', { name: /Tack för din beställning/ })).toBeVisible();
});

test('OWASP A03: produktdata från API:t tolkas aldrig som HTML eller skript', async ({ page }) => {
  const data = JSON.parse(readFileSync(SEED, 'utf8'));
  data.cpu.unshift({ ...data.cpu[0], id: 'cpu-xss-test', vendor: '<img src=x onerror="window.__xss=1">', model: '<script>window.__xss=2</script>Elak', notes: '"><svg onload=window.__xss=3>', source: 'javascript:window.__xss=4' });
  writeFileSync(ACCEPTANCE_STORE, JSON.stringify(data));
  await page.reload();
  await page.locator('#category-list').getByRole('button', { name: /^\s*Processor/ }).click();
  const card = page.locator('article', { hasText: 'Elak' });
  await expect(card).toContainText('<script>window.__xss=2</script>Elak');
  await card.getByText('Alla specifikationer').click();
  await expect(card.locator('a[href^="javascript:"]')).toHaveCount(0);
  await page.getByRole('button', { name: /^Välj .*Elak$/ }).click();
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  await expect(page.locator('#build-list')).toContainText('<img src=x');
});
