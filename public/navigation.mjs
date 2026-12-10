const byId = id => document.getElementById(id);
const views = new Map([
  ['bygg', { heading: 'catalog-heading', title: 'Bygg din dator' }],
  ['varukorg', { heading: 'cart-heading', title: 'Granska din varukorg' }],
  ['konto', { heading: 'account-heading', title: 'Ditt kundkonto' }],
  ['leverans', { heading: 'delivery-heading', title: 'Boka leverans' }],
]);
const menuLinks = document.querySelectorAll('.flow-navigation a[data-view-link]');
let activeView;

function showView(key, focus) {
  const { heading, title } = views.get(key);
  for (const id of views.keys()) byId(id).hidden = id !== key;
  for (const link of menuLinks) {
    if (link.dataset.viewLink === key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  activeView = key;
  document.body.dataset.view = key;
  byId('page-heading').textContent = title;
  document.title = title + ' – Kretsverket';
  if (focus) byId(heading).focus();
}

function syncView(focus) {
  const target = location.hash.slice(1);
  const legacyView = [...views].find(([, view]) => view.heading === target)?.[0];
  const key = target === 'main' ? activeView ?? 'bygg' : views.has(target) ? target : legacyView ?? 'bygg';
  if (key !== activeView) showView(key, focus);
}

export function navigate(key) {
  if (!views.has(key)) return;
  if (key !== activeView) history.pushState(null, '', '#' + key);
  showView(key, true);
}

document.addEventListener('click', event => {
  const link = event.target.closest('a[data-view-link]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(link.dataset.viewLink);
});

window.addEventListener('hashchange', () => syncView(true));
window.addEventListener('popstate', () => syncView(true));
syncView(false);
