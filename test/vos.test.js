// De poolvos als rijdier en de bol om ruiter en dier.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { CHROME, laadRuimteEnMaan, openWereld, serveer } from './spel.js';

let browser, server;
before(async () => {
  server = await serveer();
  browser = await chromium.launch(CHROME);
});
after(async () => { await browser?.close(); server?.stop(); });

/* Kiest een dier op het startscherm, zet de ruiter erop en begint. `loop(n)` laat het spel n stappen van 1/20 s doorlopen. */
const begin = async (pagina, dier) => {
  await pagina.evaluate(() => sim.hold());
  await pagina.locator(`#pick [data-k=${dier}]`).click();
  await pagina.waitForFunction(k => !document.querySelector('#go').disabled && sim.me && document.querySelector(`#pick [data-k=${k}]`).getAttribute('aria-checked') === 'true', dier, { timeout: 150_000 });
  await pagina.evaluate(async () => {
    window.loop = n => { for (let i = 0; i < n; i++) sim.step(.05); };
    await sim.rRuiter({ sex: 'v' });
    document.querySelector('#go').click();
    loop(20);
  });
};

/* Hoogte van de rug boven de grond, en of elk bot en elk gewricht van de ruiter binnen de bol valt. */
const meet = pagina => pagina.evaluate(() => {
  const m = sim.me, bol = sim.rt.bM, uit = { bol: !!bol && bol.visible, buiten: 0, punten: 0 };
  if (!uit.bol) return uit;
  m.o.updateMatrixWorld(true);
  const naarBol = bol.matrixWorld.clone().invert(), p = new sim.T.Vector3();
  const tel = () => { uit.punten++; if (p.applyMatrix4(naarBol).length() > 1.02) uit.buiten++; };
  for (const q in m.b) { p.setFromMatrixPosition(m.b[q].matrixWorld); tel(); }
  const huid = [];
  m.m.traverse(o => { if (o.isSkinnedMesh && o.name !== 'haar') huid.push(o); });
  for (const o of huid) for (let i = 0; i < o.geometry.attributes.position.count; i += 7) { o.getVertexPosition(i, p).applyMatrix4(o.matrixWorld); tel(); }
  for (let i = 0; i < 22; i++) { p.fromArray(sim.rt.L.P, i * 3).applyMatrix4(sim.rt.g.matrixWorld); tel(); }
  return uit;
});

test('poolvos kiezen: net zo groot als een eenhoorn, met ruiter en vleugels, lopen, rennen, vliegen en landen', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    const hoog = () => pagina.evaluate(() => sim.me.ank.Chest.getWorldPosition(new sim.T.Vector3()).y - sim.me.pos.y);
    await begin(pagina, 'schimmel');
    const eenhoorn = await hoog();
    await pagina.locator('#men').click();
    await begin(pagina, 'poolvos');
    const vos = await hoog();
    assert.ok(vos > eenhoorn * .8 && vos < eenhoorn * 1.2, `borst van de vos op ${vos} m, van de eenhoorn op ${eenhoorn} m`);
    assert.ok(await pagina.evaluate(() => !!sim.me.wg && sim.rt.g.visible && sim.rt.g.parent === sim.me.o && !sim.me.horn));
    assert.ok(await pagina.locator('#a-noor').isVisible());
    assert.equal(await pagina.locator('#a-rear, #a-magic').count(), 0);
    await pagina.keyboard.down('w');
    assert.ok(await pagina.evaluate(() => { loop(60); return sim.me.v; }) > 1);
    await pagina.keyboard.down('Shift');
    assert.ok(await pagina.evaluate(() => { loop(80); return sim.me.v; }) > 6);
    await pagina.keyboard.up('Shift');
    await pagina.keyboard.up('w');
    await pagina.evaluate(() => loop(80));
    await pagina.locator('#a-fly').dispatchEvent('pointerdown');
    assert.ok(await pagina.evaluate(() => { loop(80); return sim.me.pos.y - sim.floorY(sim.me.pos.x, sim.me.pos.z, sim.me.pos.y); }) > 1.5, 'de vos komt niet van de grond');
    await pagina.locator('#a-land').dispatchEvent('pointerdown');
    await pagina.evaluate(() => loop(300));
    assert.equal(await pagina.locator('#a-fly').count(), 1, 'de vos landt niet');
    await pagina.locator('#a-slaap').dispatchEvent('pointerdown');
    assert.ok(await pagina.evaluate(() => { loop(120); return sim.me.sl; }) === 1, 'de vos gaat niet liggen');
    await pagina.evaluate(() => sim.render());
  }), []);
});

test('poolvos: noorderlicht in de nacht, en overdag (afwijkend) gebeurt er niets', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    await begin(pagina, 'poolvos');
    const tik = (uur, n) => pagina.evaluate(([uur, n]) => {
      sim.uur(uur); loop(2); document.querySelector('#a-noor').dispatchEvent(new PointerEvent('pointerdown')); sim.uur(uur); loop(n);
      return { aan: sim.spell.noor, vos: sim.spell.vl > .5, licht: sim.spell.nl > .5 };
    }, [uur, n]);
    assert.deepEqual(await tik(12, 60), { aan: 0, vos: false, licht: false });
    assert.deepEqual(await tik(.4, 120), { aan: 1, vos: true, licht: true });
    assert.equal((await tik(.4, 400)).vos, false);
  }), []);
});

test('afwijkend: de toetsen voor steigeren, regen, licht en bloei doen niets bij de poolvos en het spel loopt door', async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    await begin(pagina, 'poolvos');
    for (const toets of ['r', '1', '2', 'f']) {
      await pagina.keyboard.down(toets);
      await pagina.evaluate(() => loop(20));
      await pagina.keyboard.up(toets);
    }
    assert.deepEqual(await pagina.evaluate(() => { loop(20); return [sim.me.act, sim.spell.regen, sim.spell.licht, sim.spell.bl]; }), [null, 0, 0, 0]);
  }), []);
});

/* Wacht tot de bol er is: hoog boven de wereld, en daarna in de ruimte. */
for (const dier of ['poolvos', 'schimmel', 'rood', 'groen']) test(`bol om ruiter en dier: ${dier}, en op aarde is hij weg`, async () => {
  assert.deepEqual(await openWereld(browser, server.url, 'dal', async pagina => {
    await laadRuimteEnMaan(pagina);
    await begin(pagina, dier);
    assert.deepEqual((await meet(pagina)).bol, false, 'op de grond hoort geen bol');
    await pagina.evaluate(() => { sim.doAct('fly'); loop(20); sim.me.pos.y += 700; loop(100); });
    for (const waar of ['hoog in de lucht', 'in de ruimte']) {
      if (waar === 'in de ruimte') await pagina.evaluate(() => { sim.doAct('ruim'); loop(900); });
      const r = await meet(pagina);
      assert.ok(r.bol && r.punten > 100, `${waar}: geen bol`);
      assert.equal(r.buiten, 0, `${waar}: ${r.buiten} van ${r.punten} punten buiten de bol`);
    }
    await pagina.evaluate(() => sim.render());
    await pagina.evaluate(() => { sim.ruimteUit(true); loop(100); });
    assert.equal((await meet(pagina)).bol, false, 'terug op aarde hoort de bol weg te zijn');
  }), []);
});
