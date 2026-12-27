import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { MAP, WERELDEN, laadRuimteEnMaan, lijsten, openWereld, pakketFouten, serveer } from './spel.js';

let browser, server;
before(async () => {
  server = await serveer();
  /* tekent met de processor, want de computer van GitHub heeft geen videokaart */
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => { await browser?.close(); server?.stop(); });

test('alle 24 pakketten zijn aanwezig en onbeschadigd', () => {
  assert.equal(Object.keys(lijsten().spel).length, 24);
  assert.deepEqual(pakketFouten(), []);
});

test('het spel, sw.js en versie.json noemen dezelfde pakketten', () => {
  const { spel, sw, versie } = lijsten();
  assert.deepEqual(versie, spel);
  assert.deepEqual(sw, Object.fromEntries(Object.entries(spel).map(([n, p]) => [n, p.h])));
});

test('het startscherm toont precies de geteste werelden', async () => {
  const pagina = await browser.newPage({ serviceWorkers: 'block' });
  await pagina.goto(server.url);
  await pagina.locator('#wer [data-w]').first().waitFor();
  assert.deepEqual(await pagina.locator('#wer [data-w]').evaluateAll(L => L.map(b => b.dataset.w)), WERELDEN);
  await pagina.close();
});

for (const wereld of WERELDEN) test(`wereld ${wereld} laadt zonder foutmelding`, async () => {
  assert.deepEqual(await openWereld(browser, server.url, wereld), []);
});

test('de ruimte en de maan laden zonder foutmelding', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', laadRuimteEnMaan), []);
});

/* Afwijkende gevallen: hier moet de controle zelf een fout vinden. */
function metKopie(werk) {
  const map = mkdtempSync(join(tmpdir(), 'pak-'));
  try { cpSync(join(MAP, 'pak'), map, { recursive: true }); return werk(map); } finally { rmSync(map, { recursive: true }); }
}

test('afwijkend: een weggehaald wereldpakket wordt gemeld bij het openen', async () => {
  const kapot = await serveer(['pak/zand.bin']);
  try {
    const fouten = await openWereld(browser, kapot.url, 'zand');
    assert.ok(fouten.includes('niet gevonden: pak/zand.bin'), fouten.join('\n'));
    assert.ok(fouten.some(f => f.startsWith('startknop meldt: Laden mislukt')), fouten.join('\n'));
  } finally { kapot.stop(); }
});

test('afwijkend: een weggehaald pakket dat bij de start niet nodig is, wordt gemeld', () => {
  metKopie(map => {
    rmSync(join(map, 'jong_ice.bin'));
    assert.deepEqual(pakketFouten(map), ['pak/jong_ice.bin ontbreekt']);
  });
});

test('afwijkend: een beschadigd pakket wordt gemeld', () => {
  metKopie(map => {
    const pad = join(map, 'jong_ice.bin'), b = readFileSync(pad);
    b[1000] ^= 1;
    writeFileSync(pad, b);
    assert.deepEqual(pakketFouten(map), ['pak/jong_ice.bin is beschadigd']);
  });
});
