// Legge un profilo CPU di Chromium (Profiler.stop): tempo proprio per funzione e per categoria.
// La categoria di un campione e' quella della prima funzione riconosciuta salendo dalla foglia,
// cosi' malloc o memcpy finiscono nel lavoro che li ha chiesti.
const CATEGORIE = [
  ['codifica PNG', /^(gdk_save_png|gdk_texture_save_to_png_bytes|png_|deflate|adler32|crc32)/],
  ['rendering Cairo dei nodi', /^(gsk_render_node_draw|gsk_text_node_draw|cairo_|_cairo_|pixman_|FT_)/],
  ['copia verso JS', /^(broadway_page_js_output|broadway_output_upload_texture|broadway_output_flush)/],
  ['nodi GSK e protocollo Broadway', /^(gsk_broadway_renderer_|gdk_broadway_|broadway_|broadwayd_|client_handle_request|append_node)/],
  ['aggiornamento righe (bind, testo)', /^(gtk_list_item_|gtk_label_set_|gtk_image_set_|bind_cb|gtk_list_factory_widget_|gtk_list_item_manager_)/],
  ['misura e disposizione', /^(gtk_widget_(allocate|size_allocate|measure|ensure_allocate)|gtk_widget_query_size|gtk_label_measure|gtk_list_view_|gtk_css_|pango_)/],
  ['snapshot GTK', /^(gtk_widget_(do_)?snapshot|gtk_widget_render|gtk_widget_create_render_node|gtk_snapshot_|gsk_|gtk_label_snapshot)/],
  ['eventi', /^(gtk_main_do_event|gdk_surface_handle_event|gtk_propagate_event)/],
];

export function analizza(profile) {
  const nodi = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const n of profile.nodes) for (const c of n.children ?? []) nodi.get(c).parent = n;
  const nome = (n) => n.callFrame.functionName.replace(/^\$/, '') || `(anonima ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1})`;
  const categoria = (n) => {
    if (n.categoria) return n.categoria;
    const f = n.callFrame, k = nome(n);
    let c;
    if (k === '(idle)') c = 'fermo';
    else if (k === '(garbage collector)') c = 'garbage collector';
    else if (k === '(program)') c = 'browser (stile, layout, disegno, IPC)';
    else if (/broadway\.js$|gtk-shell\.js$/.test(f.url)) c = 'broadway.js e DOM';
    else c = CATEGORIE.find(([, re]) => re.test(k))?.[0] ?? (n.parent ? categoria(n.parent) : 'altro');
    return (n.categoria = c);
  };
  const proprio = new Map(), perCategoria = new Map();
  let totale = 0;
  profile.samples.forEach((id, i) => {
    const n = nodi.get(id), ms = Math.max(0, profile.timeDeltas[i + 1] ?? 0) / 1000;
    totale += ms;
    proprio.set(nome(n), (proprio.get(nome(n)) ?? 0) + ms);
    perCategoria.set(categoria(n), (perCategoria.get(categoria(n)) ?? 0) + ms);
  });
  const ordina = (m) => [...m].sort((a, b) => b[1] - a[1]).map(([voce, ms]) => ({ voce, ms: Math.round(ms), quota: Math.round((ms / totale) * 1000) / 10 }));
  const categorie = ordina(perCategoria), funzioni = ordina(proprio).filter((f) => !/^\((idle|program|garbage collector)\)$/.test(f.voce)).slice(0, 15);
  const tab = (l) => l.map((x) => `${String(x.quota).padStart(6)}%  ${String(x.ms).padStart(6)} ms  ${x.voce}`).join('\n');
  return { totaleMs: Math.round(totale), categorie, funzioni, testo: `Ripartizione su ${Math.round(totale)} ms\n${tab(categorie)}\nPrime 15 funzioni per tempo proprio\n${tab(funzioni)}` };
}
