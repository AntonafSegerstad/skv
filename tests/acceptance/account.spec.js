// Acceptanstester för steg 2: konto, kunduppgifter, bonus och inköp (D-17–D-19). Körs på dator och mobil.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { ACCEPTANCE_STORE } from '../../playwright.config.js';

const SEED = new URL('../../data/Katalog.txt', import.meta.url);
const PASSWORD = 'julklapp2026!';
const uniqueEmail = () => `kund-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@exempel.se`;

async function fillRegister(page, { email = uniqueEmail(), name = 'Tomte Nissesson' } = {}) {
  await page.locator('#register-name').fill(name);
  await page.locator('#register-email').fill(email);
  await page.locator('#register-password').fill(PASSWORD);
  await page.locator('#register-street').fill('Tomtegatan 1');
  await page.locator('#register-postalCode').fill('12345');
  await page.locator('#register-city').fill('Mora');
  return email;
}
/** Skapar konto via API:t (delar cookies med sidan) och öppnar kontovyn. */
async function registerViaApi(page, email = uniqueEmail()) {
  const r = await page.request.post('/api/account/register', { data: { name: 'Tomte Nissesson', email, password: PASSWORD, street: 'Tomtegatan 1', postalCode: '12345', city: 'Mora' } });
  expect(r.status()).toBe(201);
  return email;
}
const accountHeading = (page) => page.getByRole('heading', { level: 1 });

test.beforeEach(async ({ page }) => {
  writeFileSync(ACCEPTANCE_STORE, readFileSync(SEED));
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
});

test('KR-019/KR-039/KR-060: konto skapas; fel visas i text per fält med sammanfattning', async ({ page }) => {
  await page.goto('/#konto');
  await page.getByRole('button', { name: 'Skapa konto' }).click();
  const summary = page.locator('#register-summary');
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('Postnumret ska bestå av fem siffror');
  await expect(page.locator('#register-name')).toHaveAttribute('aria-invalid', 'true');
  await fillRegister(page);
  await page.getByRole('button', { name: 'Skapa konto' }).click();
  await expect(accountHeading(page)).toHaveText('Hej, Tomte Nissesson!');
  await expect(page.locator('#account-link')).toContainText('Mitt konto');
});

test('KR-043: andra kontot med samma e-post skapas inte; kunden hänvisas till inloggning', async ({ page }) => {
  const email = await registerViaApi(page);
  await page.request.post('/api/account/logout', { data: {} });
  await page.goto('/#konto');
  await fillRegister(page, { email: email.toUpperCase() });
  await page.getByRole('button', { name: 'Skapa konto' }).click();
  await expect(page.locator('#register-summary')).toContainText('Det finns redan ett konto');
  await expect(page.locator('#register-name')).toHaveValue('Tomte Nissesson'); // KR-041: inmatning finns kvar
  await expect(page.locator('#register-password')).toHaveValue('');
});

test('KR-020/KR-042/KR-021: inloggning, felaktig inloggning och utloggning', async ({ page }) => {
  const email = await registerViaApi(page);
  await page.request.post('/api/account/logout', { data: {} });
  await page.goto('/#konto');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill('fel-lösenord-123');
  await page.getByRole('button', { name: 'Logga in', exact: true }).click();
  await expect(page.locator('#login-summary')).toContainText('Inloggningen misslyckades');
  await page.locator('#login-password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Logga in', exact: true }).click();
  await expect(accountHeading(page)).toHaveText('Hej, Tomte Nissesson!');
  await page.getByRole('button', { name: 'Logga ut' }).click();
  await expect(page.getByRole('heading', { name: 'Logga in' })).toBeVisible();
  expect((await page.request.get('/api/account/me')).status()).toBe(401);
});

test('KR-022/KR-023: ändrade uppgifter sparas och finns kvar efter omladdning', async ({ page }) => {
  await registerViaApi(page);
  await page.goto('/#konto');
  await page.locator('#profile-street').fill('Renvägen 7');
  await page.locator('#profile-postalCode').fill('abc');
  await page.getByRole('button', { name: 'Spara ändringar' }).click();
  await expect(page.locator('#profile-summary')).toContainText('fem siffror');
  await page.locator('#profile-postalCode').fill('98138');
  await page.locator('#profile-city').fill('Kiruna');
  await page.getByRole('button', { name: 'Spara ändringar' }).click();
  await expect(page.locator('#profile-summary')).toContainText('Dina uppgifter är sparade.');
  await page.reload();
  await expect(page.locator('#profile-street')).toHaveValue('Renvägen 7');
  await expect(page.locator('#profile-postalCode')).toHaveValue('981 38');
  await expect(page.locator('#profile-city')).toHaveValue('Kiruna');
});

test('KR-025/KR-026: kunden kan gå med i och lämna bonusprogrammet; status sparas', async ({ page }) => {
  await registerViaApi(page);
  await page.goto('/#konto');
  await expect(page.locator('#bonus-status')).toContainText('inte medlem');
  await page.getByRole('button', { name: 'Gå med i bonusprogrammet' }).click();
  await expect(page.locator('#bonus-status')).toContainText('Du är medlem');
  await page.reload();
  await expect(page.locator('#bonus-status')).toContainText('Du är medlem');
  await page.getByRole('button', { name: 'Lämna bonusprogrammet' }).click();
  await expect(page.locator('#bonus-status')).toContainText('inte medlem');
});

test('D-18/KR-024/KR-028/KR-033/KR-034/KR-035: utloggad kund ombeds logga in; inloggad går till kassan, väljer tid och adress, granskar och beställer', async ({ page }) => {
  await page.goto('/');
  await page.locator('.preset-card', { hasText: 'Gaming – 1440p' }).getByRole('button', { name: /^Lägg i varukorg/ }).click();
  await page.locator('#cart-button').click();
  await expect(page.locator('#checkout')).toContainText('Du kan logga in eller beställa som gäst i kassan'); // D-26
  await page.getByRole('link', { name: 'Till kassan' }).click();
  await page.locator('#kassa').getByRole('link', { name: 'Logga in', exact: true }).click();
  await expect(page.locator('#konto')).toContainText('Du har 1 bygge i varukorgen');
  await fillRegister(page);
  await page.getByRole('button', { name: 'Skapa konto' }).click();
  await expect(accountHeading(page)).toHaveText('Hej, Tomte Nissesson!');
  await expect(page.locator('#konto')).toContainText('Du har inga tidigare köp.');
  await page.getByRole('button', { name: 'Öppna varukorgen och slutför köpet' }).click();
  await page.getByRole('link', { name: 'Till kassan' }).click();
  await expect(page.getByRole('heading', { name: 'Kassa', level: 1 })).toBeVisible();
  // KR-028: adressen är förifylld från kontot och kan ändras
  await expect(page.locator('#checkout-street')).toHaveValue('Tomtegatan 1');
  await page.locator('#checkout-street').fill('Renvägen 7');
  // KR-029: ingen tid under Kalle Anka
  await expect(page.locator('.slot-option')).not.toContainText(['15:00–16:00']);
  await expect(page.locator('#kassa')).toContainText('Kalle Anka');
  // Bekräfta utan tid → fel
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.locator('#checkout-summary')).toContainText('Välj en ledig leveranstid');
  await page.locator('.slot-option:not(.is-full)').first().click();
  // KR-034: granskning visar bygge, montering, adress, tid och betalning före bekräftelse
  const review = page.locator('.checkout-review');
  await expect(review).toContainText('monterade och inslagna i julklappspapper');
  await expect(review).toContainText('Renvägen 7, 123 45 Mora');
  await expect(review).toContainText('Julafton');
  await expect(review).toContainText('Faktura, 14 dagars betalningstid');
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.getByRole('heading', { name: /Tack för din beställning/ })).toBeVisible();
  const confirmation = page.locator('#kassa .order-confirmation');
  await expect(confirmation).toContainText('julafton');
  await expect(confirmation).toContainText('ska betalas senast');
  const orderNumber = (await confirmation.locator('strong').first().textContent()).trim();
  expect(orderNumber).toMatch(/^KV-\d{8}-[A-Z0-9]{6}$/);
  await expect(page.locator('#cart-count')).toHaveText('0');
  await page.getByRole('link', { name: /Följ din beställning/ }).click();
  await expect(page.locator('.order')).toHaveCount(1);
  const order = page.locator('.order');
  await expect(order).toContainText(orderNumber);
  await expect(order).toContainText('Renvägen 7');
  // KR-036: status kan följas
  await expect(order.locator('.status-steps')).toContainText('Beställd');
  await expect(order.locator('[aria-current="step"]')).toContainText('Beställd');
  // D-24: faktura med 14 dagars betalningstid
  await order.locator('.invoice-details summary').click();
  await expect(order.locator('.invoice')).toContainText('14 dagar netto');
  await expect(order.locator('.invoice')).toContainText('Moms 25 %');
});

test('KR-040/KR-041/KR-045: misslyckat köp bekräftas inte, uppgifterna finns kvar och omförsök ger en enda order', async ({ page }) => {
  await registerViaApi(page);
  await page.goto('/');
  await page.locator('.preset-card', { hasText: 'Kontor & studier' }).getByRole('button', { name: /^Lägg i varukorg/ }).click();
  await page.goto('/#kassa');
  await page.reload();
  await page.locator('.slot-option:not(.is-full)').first().click();
  await page.locator('#checkout-city').fill('Kiruna');
  // Första försöket: servern sparar ordern men svaret går förlorat (t.ex. nätverksfel)
  await page.route('**/api/orders', async (route) => { await route.fetch(); await route.abort(); });
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.locator('#checkout-summary')).toContainText('har inte registrerats');
  await expect(page.locator('#checkout-city')).toHaveValue('Kiruna');
  await expect(page.locator('#cart-count')).toHaveText('1');
  await page.unroute('**/api/orders');
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click(); // samma köpförsök skickas igen
  await expect(page.getByRole('heading', { name: /Tack för din beställning/ })).toBeVisible();
  const orders = await (await page.request.get('/api/account/orders')).json();
  expect(orders.orders).toHaveLength(1);
  expect(orders.orders[0].delivery.address.city).toBe('Kiruna');
});

test('KR-062: lösenordsfälten stöder lösenordshanterare och inklistring', async ({ page }) => {
  await page.goto('/#konto');
  await expect(page.locator('#login-password')).toHaveAttribute('autocomplete', 'current-password');
  await expect(page.locator('#register-password')).toHaveAttribute('autocomplete', 'new-password');
  await expect(page.locator('#login-email')).toHaveAttribute('autocomplete', 'email');
  await page.locator('#register-password').focus();
  await page.keyboard.insertText(PASSWORD); // motsvarar inklistring
  await expect(page.locator('#register-password')).toHaveValue(PASSWORD);
});

test('KR-053: kontovyn har inga automatiskt upptäckbara WCAG 2.2 A/AA-fel (utloggad, med fel och inloggad)', async ({ page }) => {
  const scan = async () => {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length} st – ${v.help}`)).toEqual([]);
  };
  await page.goto('/#konto');
  await expect(page.getByRole('heading', { name: 'Skapa konto' })).toBeVisible();
  await scan();
  await page.getByRole('button', { name: 'Skapa konto' }).click();
  await expect(page.locator('#register-summary')).toBeVisible();
  await scan();
  await registerViaApi(page);
  await page.reload();
  await expect(accountHeading(page)).toHaveText('Hej, Tomte Nissesson!');
  await scan();
});

test('D-26: gäst kan beställa utan konto och följa beställningen med ordernummer och e-post', async ({ page }) => {
  await page.goto('/');
  await page.locator('.preset-card', { hasText: 'Budget' }).getByRole('button', { name: /^Lägg i varukorg/ }).click();
  await page.locator('#cart-button').click();
  await page.getByRole('link', { name: 'Till kassan' }).click();
  await expect(page.getByRole('heading', { name: 'Kontaktuppgifter' })).toBeVisible();
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.locator('#checkout-summary')).toContainText('Namn');
  const email = uniqueEmail();
  await page.locator('#checkout-name').fill('Gäst Gästsson');
  await page.locator('#checkout-email').fill(email);
  await page.locator('#checkout-street').fill('Snögatan 3');
  await page.locator('#checkout-postalCode').fill('41101');
  await page.locator('#checkout-city').fill('Göteborg');
  await page.locator('.slot-option:not(.is-full)').first().click();
  await page.getByRole('button', { name: 'Bekräfta beställning' }).click();
  await expect(page.getByRole('heading', { name: /Tack för din beställning/ })).toBeVisible();
  await expect(page.locator('#kassa')).toContainText('Spara ordernumret');
  const orderNumber = (await page.locator('.order-confirmation strong').first().textContent()).trim();
  await page.goto('/#konto');
  await page.locator('#track-orderNumber').fill(orderNumber);
  await page.locator('#track-email').fill('fel@exempel.se');
  await page.getByRole('button', { name: 'Visa beställningen' }).click();
  await expect(page.locator('#track-summary')).toContainText('Ingen beställning hittades');
  await page.locator('#track-email').fill(email);
  await page.getByRole('button', { name: 'Visa beställningen' }).click();
  await expect(page.locator('#track-result')).toContainText(orderNumber);
  await expect(page.locator('#track-result [aria-current="step"]')).toContainText('Beställd');
  await expect(page.locator('#track-result')).toContainText('Snögatan 3');
});
