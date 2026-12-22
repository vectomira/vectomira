// Lingua: la scelta esplicita viene ricordata; senza scelta, solo un suggerimento.
const CHIAVE = 'lingua';
const pagina = document.documentElement.lang.split('-')[0];
const leggi = () => { try { return localStorage.getItem(CHIAVE); } catch { return null; } };
const scrivi = (v) => { try { localStorage.setItem(CHIAVE, v); } catch { /* memoria negata: si va avanti senza */ } };

const suggerimento = document.getElementById('suggerimento');
const altra = suggerimento?.querySelector('a[data-lingua]');
const scelta = leggi();

if (altra && scelta === altra.dataset.lingua && !document.referrer.startsWith(location.origin + '/')) {
  location.replace(altra.href);
} else if (altra && !scelta) {
  const preferita = (navigator.languages ?? [navigator.language])
    .map((l) => l.split('-')[0]).find((l) => l === pagina || l === altra.dataset.lingua);
  suggerimento.hidden = preferita !== altra.dataset.lingua;
}
document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-lingua]');
  if (link) scrivi(link.dataset.lingua);
});
suggerimento?.querySelector('button').addEventListener('click', () => { scrivi(pagina); suggerimento.hidden = true; });

if (document.getElementById('tavola')) import('./curva.js');
