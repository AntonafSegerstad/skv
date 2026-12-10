// Steg 2 (D-17): validering av kunduppgifter. Delas av server och webbläsare (KR-039, KR-060).
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

export const normalizeEmail = (e) => String(e ?? '').trim().toLowerCase();
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const FIELD_LABELS = {
  name: 'Namn', email: 'E-post', password: 'Lösenord', phone: 'Telefon (valfritt)',
  street: 'Gatuadress', postalCode: 'Postnummer (5 siffror)', city: 'Ort',
};

/**
 * Validerar kunduppgifter. Returnerar { ok, value, errors } där errors är { fält: meddelande }.
 * requirePassword: true vid nytt konto.
 */
export function validateProfile(input, { requirePassword = false } = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const errors = {};
  const value = {};

  value.name = str(src.name);
  if (!value.name) errors.name = 'Ange ditt namn.';
  else if (value.name.length > 100) errors.name = 'Namnet får vara högst 100 tecken.';

  value.email = normalizeEmail(src.email);
  if (!value.email) errors.email = 'Ange din e-postadress.';
  else if (!EMAIL_RE.test(value.email) || value.email.length > 254) errors.email = 'Ange en giltig e-postadress, till exempel namn@exempel.se.';

  if (requirePassword) {
    const pw = typeof src.password === 'string' ? src.password : '';
    if (pw.length < PASSWORD_MIN) errors.password = `Lösenordet måste ha minst ${PASSWORD_MIN} tecken.`;
    else if (pw.length > PASSWORD_MAX) errors.password = `Lösenordet får ha högst ${PASSWORD_MAX} tecken.`;
    value.password = pw;
  }

  const phone = str(src.phone);
  if (phone) {
    const digits = phone.replace(/\D/g, '');
    if (!/^\+?[\d\s()-]+$/.test(phone) || digits.length < 6 || digits.length > 15) errors.phone = 'Ange ett giltigt telefonnummer, till exempel 070-123 45 67, eller lämna fältet tomt.';
  }
  value.phone = phone || null;

  value.street = str(src.street);
  if (!value.street) errors.street = 'Ange din gatuadress.';
  else if (value.street.length > 100) errors.street = 'Gatuadressen får vara högst 100 tecken.';

  const pc = str(src.postalCode).replace(/\s/g, '');
  if (!/^\d{5}$/.test(pc)) errors.postalCode = 'Postnumret ska bestå av fem siffror, till exempel 123 45.';
  value.postalCode = /^\d{5}$/.test(pc) ? `${pc.slice(0, 3)} ${pc.slice(3)}` : str(src.postalCode);

  value.city = str(src.city);
  if (!value.city) errors.city = 'Ange ort.';
  else if (value.city.length > 60) errors.city = 'Orten får vara högst 60 tecken.';

  return { ok: Object.keys(errors).length === 0, value, errors };
}

/** Steg 3 (KR-028): leveransadress – samma regler som i kontot. */
export function validateAddress(input) {
  const src = input && typeof input === 'object' ? input : {};
  const r = validateProfile({ name: 'x', email: 'x@x.se', street: src.street, postalCode: src.postalCode, city: src.city });
  const errors = Object.fromEntries(Object.entries(r.errors).filter(([k]) => ['street', 'postalCode', 'city'].includes(k)));
  return { ok: Object.keys(errors).length === 0, value: { street: r.value.street, postalCode: r.value.postalCode, city: r.value.city }, errors };
}

/** D-26: kontaktuppgifter för gästbeställning (namn, e-post, valfritt telefon). */
export function validateContact(input) {
  const src = input && typeof input === 'object' ? input : {};
  const r = validateProfile({ name: src.name, email: src.email, phone: src.phone, street: 'x', postalCode: '12345', city: 'x' });
  const errors = Object.fromEntries(Object.entries(r.errors).filter(([k]) => ['name', 'email', 'phone'].includes(k)));
  return { ok: Object.keys(errors).length === 0, value: { name: r.value.name, email: r.value.email, phone: r.value.phone }, errors };
}
