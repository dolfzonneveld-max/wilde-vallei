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

for (const wereld of WERELDEN) test(`huidige tijd in ${wereld}: dieren rusten niet op het asfalt of in een gebouw en iedereen draagt kleren van nu`, async () => {
  assert.deepEqual(await openWereld(browser, server.url, wereld, async pagina => {
    await pagina.waitForFunction(() => sim.herd.length === 4, null, { timeout: WACHT });
    await stil(pagina);
    const r = await pagina.evaluate(async () => {
      const { nu, herd, vee_: vee, packs, folk } = sim, fout = [];
      /* rustende dieren op een plek waar zij niet horen; oversteken mag */
      const kijk = () => {
        const L = [...herd.map(n => ['paard', n.pos, n.v]), ...vee.map(d => [d.id, d.p, d.v]), ...packs.flatMap(p => p.m.map(m => [p.k, m.p, m.v]))];
        return L.filter(([, p, v]) => nu.inGebouw(p.x, p.z) || v < .05 && nu.wegD(p.x, p.z) < nu.WB).map(([k, p]) => `${k} ${p.x | 0},${p.z | 0}`);
      };
      /* de kudde op de weg gezet: die loopt er zelf af */
      const P = nu.weg.slice().sort((a, b) => b.L - a.L)[0].P, m = P.length >> 1;
      herd.forEach((n, i) => { const p = P[m + i * 3]; n.pos.set(p.x, sim.gh(p.x, p.z), p.z); n.st = 'graze'; n.tm = 1; });
      sim.put(P[m].x + 25, P[m].z + 25);
      loop(60);
      let op = 0;
      for (let i = 0; i < 12; i++) { loop(4); const f = kijk(); op += f.length; fout.push(...f); }
      /* kleren: voor elk soort bewoner een moderne set, echte broekspijpen en geen rok tot op de grond */
      const oud = folk.filter(f => f.dl).map(f => `${f.id} met los middeleeuws goed`).slice(0, 5);
      for (const id of new Set(folk.map(f => f.id))) {
        if (!nu.kleed[id]) { oud.push(id); continue; }
        const S = await sim.soort(id), g = S.L[0].g, p = g.attributes.position, uv = g.attributes.uv, ca = g.attributes.ca, h = S.j.rust[0][1];
        let been = 0, rok = 0;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i) / h;
          if (y < .4 && y > .25) uv.getX(i) < .625 ? been++ : !ca.getY(i) && rok++;
        }
        if (been < 20 || rok) oud.push(`${id} been ${been} rok ${rok}`);
      }
      /* iedereen heeft straten om door te lopen; zonder straat liep het spel vast */
      const verdwaald = folk.filter(f => !f.zone.n.length).length;
      return { verdwaald, op, fout: [...new Set(fout)].slice(0, 8), oud, mensen: folk.length };
    });
    assert.ok(r.mensen > 50 && !r.verdwaald, JSON.stringify(r));
    assert.ok(!r.oud.length, `oude kleren: ${r.oud}`);
    assert.ok(r.op <= 3, `dieren op het asfalt of in een gebouw: ${JSON.stringify(r)}`);
  }, 'nu'), []);
});

test("auto's hebben een gladde, gesloten vorm met ramen en lampen, en blijven licht genoeg voor een oudere iPad", async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    await stil(pagina);
    const r = await pagina.evaluate(() => Object.entries(sim.nu.vormen).map(([soort, [dicht, ver]]) => {
      const fout = [];
      for (const m of [dicht, ver]) {
        const n = m.geometry.attributes.normal, p = m.geometry.attributes.position;
        for (let i = 0; i < n.count; i++) {
          if (Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) > .01) { fout.push('normaal'); break; }
          if (![p.getX(i), p.getY(i), p.getZ(i)].every(Number.isFinite)) { fout.push('punt'); break; }
        }
      }
      /* de plaat bevat ruit, kunststof, koplamp en achterlicht */
      const { data } = sim.nu.plaat[soort].image, vol = [0, 0, 0, 0];
      for (let i = 0; i < data.length; i++) if (data[i] > 200) vol[i % 4]++;
      return { soort, fout, dicht: dicht.geometry.index.count / 3, ver: ver.geometry.index.count / 3, leeg: vol.filter(v => v < 40).length };
    }));
    assert.equal(r.length, 5);
    for (const a of r) assert.ok(!a.fout.length && !a.leeg && a.dicht > 1500 && a.dicht < 2600 && a.ver < 800, JSON.stringify(a));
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
    await pagina.locator('#tijd [data-t=nu]').click();
    await pagina.waitForFunction(() => window.sim?.nu && !document.querySelector('#go').disabled, null, { timeout: WACHT, polling: 250 });
    assert.deepEqual(await gekozen(pagina), { tijd: 'nu', nu: true });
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
