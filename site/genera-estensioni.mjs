// Ricava site/estensioni.json e site/estensioni-editor.json dalla prova sistematica (prove/estensioni/tabella.md) e dai nomi nei file .inx.
// Uso: node site/genera-estensioni.mjs [cartella delle estensioni di Inkscape]
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const qui = (f) => fileURLToPath(new URL(f, import.meta.url));
const cartella = process.argv[2] ?? join(homedir(), 'spike-tools/w/src/inkscape/share/extensions');
const testo = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();

const ESITI = [[/^OK senza modifiche/, 'informa'], [/^OK/, 'ok'], [/^richiede Inkscape/, 'editor'], [/^richiede un programma/, 'programma'],
  [/^solo Windows/, 'windows'], [/^XSLT/, 'xslt'], [/^altro errore/, 'errore']];
const PROGRAMMI = { ps2pdf: 'Ghostscript', fig2dev: 'fig2dev', pdflatex: 'pdfLaTeX', optipng: 'OptiPNG', scribus: 'Scribus', typst: 'Typst' };
const MENU = { Arrange: 'arrange', Color: 'color', Document: 'document', Export: 'save', 'Generate from Path': 'generate', Images: 'images', JessyInk: 'jessyink',
  'Modify Path': 'modify', Render: 'render', Styles: 'styles', Text: 'text', Typography: 'typography', 'Visualize Path': 'visualize', Web: 'web' };
const SENZA_MENU = { 'image_embed_selected.inx': 'images', 'image_extract_selected.inx': 'images', 'inkscape_follow_link.inx': 'web' };

const righe = readFileSync(qui('../prove/estensioni/tabella.md'), 'utf8').split('\n').map((r) => r.split(' | ')).filter((r) => /^\| \S+\.inx$/.test(r[0]));
const voci = righe.map(([primo, tipo, esito, dettaglio]) => {
  const file = primo.slice(2);
  const inx = readFileSync(join(cartella, file), 'utf8');
  const menu = inx.match(/<submenu[^>]*\sname="([^"]+)"/)?.[1];
  const categoria = { input: 'open', output: 'save', template: 'templates' }[tipo] ?? SENZA_MENU[file] ?? MENU[menu];
  const stato = ESITI.find(([re]) => re.test(esito))?.[1];
  if (!categoria || !stato) throw new Error(`${file}: menu "${menu}" o esito "${esito}" non previsto`);
  const programma = stato === 'programma' ? PROGRAMMI[dettaglio.trim()] : undefined;
  if (stato === 'programma' && !programma) throw new Error(`${file}: programma "${dettaglio}" non previsto`);
  // "Classic" da solo non dice nulla: nel menu sta sotto "Barcode / QR Code"
  const nome = testo(inx.match(/<name[^>]*>([^<]*)/)[1]).replace(/^Classic$/, 'Classic Barcode');
  return { file, nome, categoria, stato, ...(programma && { programma }) };
});
voci.sort((a, b) => a.nome.localeCompare(b.nome, 'en', { numeric: true }));
writeFileSync(qui('./estensioni.json'), `[\n${voci.map((v) => `  ${JSON.stringify(v)}`).join(',\n')}\n]\n`);
// Gli stessi effetti provati dentro l'editor: tests/inkscape-estensioni.spec.mjs
const editor = JSON.parse(readFileSync(qui('../prove/inkscape-estensioni/tabella.json'), 'utf8'));
writeFileSync(qui('./estensioni-editor.json'), `${JSON.stringify({ provate: editor.length, riuscite: editor.filter((e) => ['ok', 'invariato'].includes(e.classe)).length })}\n`);
const conta = Object.groupBy(voci, (v) => v.stato);
console.log(voci.length, Object.fromEntries(Object.entries(conta).map(([k, v]) => [k, v.length])));
