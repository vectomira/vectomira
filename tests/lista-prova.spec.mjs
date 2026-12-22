// Scorre la lista di demo/lista-prova e pretende almeno 20 fotogrammi al secondo (obiettivo del brief),
// sia in GTK sia sullo schermo. Richiede demo/lista-prova/dist/ (bash demo/lista-prova/build.sh).
// Le soglie risentono del carico della macchina, stampato nell'ultima colonna.
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { misura, riga, PROVE, TESTATA } from './lista-prova/misura.mjs';

for (const [larghezza, altezza] of [[1280, 720], [1920, 1080]]) {
  test(`scorrimento ${larghezza}x${altezza}`, async () => {
    test.setTimeout(120_000);
    mkdirSync(PROVE, { recursive: true });
    const nome = join(PROVE, `finale-${larghezza}x${altezza}`);
    const { esiti, log, errori } = await misura({ larghezza, altezza, schermata: `${nome}.png` });
    writeFileSync(`${nome}.log`, log.join('\n') + '\n');
    writeFileSync(`${nome}.json`, JSON.stringify(esiti, null, 1) + '\n');
    console.log([TESTATA, ...esiti.map(riga)].join('\n'));

    const costante = esiti.find((e) => e.serie === 'costante');
    expect(errori).toEqual([]);
    expect(log.filter((l) => l.includes('CRITICAL'))).toEqual([]);
    expect(costante.pixelAlSecondo, 'la lista scorre davvero').toBeGreaterThan(1000);
    expect(costante.rotellaAlSecondo, 'eventi arrivati alla pagina').toBeGreaterThan(40);
    expect(costante.gtkMedi, 'fps di GTK').toBeGreaterThanOrEqual(20);
    expect(costante.fps.contenuto.fpsMedi, 'fps sullo schermo').toBeGreaterThanOrEqual(20);
    for (const e of esiti) expect(e.textureVive, 'texture rilasciate').toBeLessThan(1000);
  });
}
