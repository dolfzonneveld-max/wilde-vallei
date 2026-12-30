import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { CHROME, MAP, WERELDEN, laadRuimteEnMaan, lijsten, openWereld, pakketFouten, serveer } from './spel.js';

let browser, server;
before(async () => {
  server = await serveer();
  browser = await chromium.launch(CHROME);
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

test('het spel, sw.js en versie.json hebben hetzelfde versiekenmerk', () => {
  const lees = (naam, zoek) => readFileSync(join(MAP, naam), 'utf8').match(zoek)?.slice(1);
  const { v, d } = JSON.parse(readFileSync(join(MAP, 'versie.json'), 'utf8'));
  assert.deepEqual(lees('index.html', /NU='(\w+)',DAG='([^']+)'/), [v, d]);
  assert.deepEqual(lees('sw.js', /V='(\w+)'/), [v]);
});

for (const wereld of WERELDEN) test(`wereld ${wereld} laadt zonder foutmelding`, async () => {
  assert.deepEqual(await openWereld(browser, server.url, wereld), []);
});

test('de ruimte en de maan laden zonder foutmelding', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', laadRuimteEnMaan), []);
});

test('lopen met het toetsenbord', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    await pagina.locator('#go').click();
    for (const toets of ['w', 'ArrowUp']) {
      await pagina.keyboard.down(toets);
      await pagina.waitForFunction(() => sim.me.v > .5, null, { timeout: 30_000 });
      await pagina.keyboard.up(toets);
      await pagina.waitForFunction(() => sim.me.v < .05, null, { timeout: 30_000 });
    }
  }), []);
});

/* Zet de speler op vier meter van de poolvos, op uur `uur`, met `speel_` om het spel een aantal seconden of tot `klaar` te laten doorlopen. */
const bijPoolvos = (pagina, uur) => pagina.evaluate(async uur => {
  sim.hold();
  document.querySelector('#go').click();
  const groep = sim.packs.find(p => p.k === 'poolvos');
  for (let i = 0; i < 3000 && !groep.m.length; i++) { sim.step(.05); await new Promise(ok => setTimeout(ok, 20)); }
  const vos = groep.m[0], stand = window.stand_ = { vlucht: 0 };
  sim.uur(uur);
  sim.put(vos.p.x + 4, vos.p.z, 0);
  window.speel_ = (tijd, klaar = () => false) => {
    for (let i = 0; i < tijd * 20; i++) {
      if (i % 200 === 0) sim.uur(uur);
      sim.step(.05);
      if (vos.st === 'vlucht') stand.vlucht++;
      if (klaar(vos, sim.spell)) return true;
    }
    return false;
  };
  window.vos_ = vos;
}, uur);

test('poolvos: in de nacht slaat hij met zijn staart, komt er noorderlicht, dooft dat en herhaalt het zich', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'ijs', async pagina => {
    await bijPoolvos(pagina, .4);
    const r = await pagina.evaluate(() => {
      const r = { vooraf: sim.spell.vl, hoog: -9, laag: 9 }, plek = new sim.T.Vector3();
      r.slag = speel_(30, vos => {
        if (vos.sla) { vos.pb.tail3.getWorldPosition(plek); r.hoog = Math.max(r.hoog, plek.y - vos.p.y); if (vos.slagen) r.laag = plek.y - vos.p.y; }
        return vos.slagen === 1;
      });
      r.licht = speel_(15, (vos, s) => s.vl > .9);
      r.eenhoorn = sim.spell.nl;
      r.gedoofd = speel_(90, (vos, s) => s.vl === 0);
      r.nogEens = speel_(120, vos => vos.slagen === 2) && speel_(15, (vos, s) => s.vl > .9);
      r.vlucht = stand_.vlucht;
      return r;
    });
    assert.ok(r.hoog > .4, `staart komt niet omhoog: ${r.hoog}`);
    assert.ok(r.laag < .12, `staart raakt de grond niet: ${r.laag}`);
    const { hoog, laag, ...rest } = r;
    assert.deepEqual(rest, { vooraf: 0, slag: true, licht: true, eenhoorn: 0, gedoofd: true, nogEens: true, vlucht: 0 });
  }), []);
});

/* Afwijkende gevallen: hier moet de controle zelf een fout vinden. */
function metKopie(werk) {
  const map = mkdtempSync(join(tmpdir(), 'pak-'));
  try { cpSync(join(MAP, 'pak'), map, { recursive: true }); return werk(map); } finally { rmSync(map, { recursive: true }); }
}

test('afwijkend: overdag slaat de poolvos niet en komt er geen noorderlicht', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'ijs', async pagina => {
    await bijPoolvos(pagina, 12);
    assert.deepEqual(await pagina.evaluate(() => ({ iets: speel_(150, (vos, s) => vos.sla > 0 || vos.slagen > 0 || s.vl > 0), vlucht: stand_.vlucht })), { iets: false, vlucht: 0 });
  }), []);
});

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
