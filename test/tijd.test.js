// De huidige tijd: kiezen op het startscherm, wegen, auto's en vliegtuigen, en botsen zonder gevolgen.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { CHROME, WACHT, WERELDEN, laadRuimteEnMaan, openWereld, serveer, startknop } from './spel.js';

let browser, server;
before(async () => {
  server = await serveer();
  browser = await chromium.launch(CHROME);
});
after(async () => { await browser?.close(); server?.stop(); });

const gekozen = pagina => pagina.evaluate(() => ({ tijd: document.querySelector('#tijd [aria-checked=true]').dataset.t, nu: !!sim.nu }));
/* Zet het tekenen stil en maakt `loop(s)`: het spel loopt dan s seconden door, steeds rond het middaguur. */
const stil = pagina => pagina.evaluate(() => {
  sim.hold();
  window.loop = s => { for (let i = 0; i < s * 20; i++) { if (i % 100 === 0) sim.uur(12); sim.step(.05); } };
});

for (const wereld of WERELDEN) test(`huidige tijd in ${wereld}: wegen, gebouwen, rijdende auto's en vliegtuigen, zonder foutmelding`, async () => {
  assert.deepEqual(await openWereld(browser, server.url, wereld, async pagina => {
    assert.deepEqual(await gekozen(pagina), { tijd: 'nu', nu: true });
    await stil(pagina);
    const r = await pagina.evaluate(() => {
      document.querySelector('#go').click();
      loop(2);
      const { auto, weg, huis } = sim.nu, vlieg = sim.nu.vlieg.map(v => ({ p: v.g.position })), plek = L => L.map(o => o.p.toArray());
      const ver = (L, van) => L.map((o, i) => Math.hypot(o.p.x - van[i][0], o.p.z - van[i][2]));
      const gereden = auto.map(() => 0), wacht = auto.map(() => 0), lucht = plek(vlieg);
      let langst = 0, zweeft = 0;
      for (let i = 0; i < 60; i++) {
        const van = plek(auto);
        loop(1);
        ver(auto, van).forEach((d, j) => { gereden[j] += d; wacht[j] = d < .1 ? wacht[j] + 1 : 0; langst = Math.max(langst, wacht[j]); });
        /* wielen op de weg: niet in de grond en niet erboven, behalve op een brug */
        for (const a of auto) if (!a.k.br && Math.abs(a.p.y - sim.gh(a.p.x, a.p.z)) > .6) zweeft++;
      }
      return { auto: auto.length, traagste: Math.min(...gereden), langst, zweeft: zweeft / auto.length / 60, vlieg: vlieg.length, lucht: Math.min(...ver(vlieg, lucht)), hoog: Math.min(...vlieg.map(v => v.p.y - sim.gh(v.p.x, v.p.z))), weg: weg.reduce((s, k) => s + k.L, 0), huis };
    });
    assert.ok(r.auto >= 15 && r.weg > 800 && r.huis >= 25 && r.vlieg >= 3, JSON.stringify(r));
    assert.ok(r.traagste > 30 && r.langst < 25, `auto's staan vast: ${JSON.stringify(r)}`);
    assert.ok(r.zweeft < .05, `auto's zweven of zakken weg: ${JSON.stringify(r)}`);
    assert.ok(r.lucht > 100 && r.hoog > 15, `vliegtuigen vliegen niet: ${JSON.stringify(r)}`);
  }, 'nu'), []);
});

test('een auto rijdt tegen elk soort dier aan: niemand valt eraf en je speelt door', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    await stil(pagina);
    for (const dier of ['schimmel', 'poolvos', 'rood']) {
      await pagina.locator(`#pick [data-k=${dier}]`).click();
      await pagina.waitForFunction(k => !document.querySelector('#go').disabled && document.querySelector(`#pick [data-k=${k}]`).getAttribute('aria-checked') === 'true', dier, { timeout: WACHT });
      const r = await pagina.evaluate(async () => {
        await sim.rRuiter({ sex: 'v' });
        document.querySelector('#go').click();
        loop(1);
        const { nu, me, rt } = sim, a = nu.auto.filter(a => a.t !== 'bus' && !a.bz && !a.k.br).sort((a, b) => b.v - a.v)[0], telling = nu.botsN;
        sim.put(a.p.x + Math.sin(a.hd) * 3.4, a.p.z + Math.cos(a.hd) * 3.4, a.hd + Math.PI / 2);
        for (let i = 0; i < 40 && nu.botsN === telling; i++) loop(.05);
        const r = { bots: nu.botsN - telling, speelt: sim.s.mode, zit: !rt.te && rt.g.visible };
        loop(1);
        /* daarna gewoon omhoog en verder vliegen */
        const van = me.pos.y;
        document.querySelector('#a-fly').dispatchEvent(new Event('pointerdown', { bubbles: true }));
        loop(6);
        r.vliegt = me.pos.y - van > 3;
        return r;
      });
      assert.deepEqual(r, { bots: 1, speelt: 'play', zit: true, vliegt: true }, dier);
      await pagina.locator('#men').click();
    }
  }, 'nu'), []);
});

test('de tijd kiezen op het startscherm, en na opnieuw openen sta je weer in die tijd', async () => {
  const context = await browser.newContext({ viewport: { width: 480, height: 320 }, serviceWorkers: 'block' });
  try {
    const pagina = await context.newPage();
    /* een speler van voor deze versie: een bewaard spel zonder tijd */
    await pagina.addInitScript(() => {
      if (localStorage.getItem('wv-wereld')) return;
      localStorage.setItem('wv-wereld', 'dal');
      localStorage.setItem('wv-inst', '{"beeld":"licht"}');
    });
    await pagina.goto(server.url);
    assert.equal(await startknop(pagina), 'Begin');
    assert.deepEqual(await gekozen(pagina), { tijd: 'oud', nu: false });
    for (const [tijd, nu] of [['nu', true], ['oud', false], ['nu', true]]) {
      await pagina.locator(`#tijd [data-t=${tijd}]`).click();
      await pagina.waitForFunction(nu => window.sim && !!sim.nu === nu && !document.querySelector('#go').disabled, nu, { timeout: WACHT, polling: 250 });
      assert.deepEqual(await gekozen(pagina), { tijd, nu });
    }
    await pagina.locator('#go').click();
    await pagina.reload();
    assert.equal(await startknop(pagina), 'Begin');
    assert.deepEqual(await gekozen(pagina), { tijd: 'nu', nu: true });
    assert.equal(await pagina.locator('#wer [aria-checked=true]').getAttribute('data-w'), 'dal');
  } finally { await context.close(); }
});

test('het verkeer is stil in de ruimte', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    await laadRuimteEnMaan(pagina);
    await stil(pagina);
    await pagina.locator('#go').click();
    /* naast een rijdende auto is het verkeer te horen */
    await pagina.evaluate(() => { const a = sim.nu.auto[0]; loop(1); sim.put(a.p.x + 6, a.p.z, 0); });
    await pagina.waitForFunction(() => { loop(.2); return sim.nu.geluid > .02; }, null, { timeout: 30_000, polling: 100 });
    await pagina.evaluate(() => sim.naarMaan());
    await pagina.waitForFunction(() => { loop(.2); return sim.rm.z > 0 && sim.nu.geluid < .001; }, null, { timeout: 30_000, polling: 100 });
  }, 'nu'), []);
});

test('afwijkend: twee keer snel van tijd wisselen start maar één wereld, in de laatste tijd', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    await pagina.evaluate(() => {
      sim.hold();
      let s = sim;
      window.gestart = 0;
      Object.defineProperty(window, 'sim', { configurable: true, get: () => s, set: v => { s = v; if (v) gestart++; } });
      for (const t of ['nu', 'oud', 'nu']) document.querySelector(`#tijd [data-t=${t}]`).click();
    });
    await pagina.waitForFunction(() => gestart && !!sim?.nu && !document.querySelector('#go').disabled, null, { timeout: WACHT, polling: 250 });
    await pagina.waitForTimeout(3000);
    assert.equal(await pagina.evaluate(() => gestart), 1);
  }), []);
});

test('afwijkend: bij een onbekende bewaarde tijd opent de sprookjestijd, zonder auto\'s', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    assert.deepEqual(await gekozen(pagina), { tijd: 'oud', nu: false });
  }, 'morgen'), []);
});
