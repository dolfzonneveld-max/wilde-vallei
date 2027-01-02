// Samen spelen: twee spelers vinden elkaar met een code, via een nagemaakte doorgeefserver.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { CHROME, WACHT, kiesVooraf, luister, serveer, startknop } from './spel.js';

/* zo lang moet een verkeerde code aantoonbaar zonder verbinding blijven; een goede code verbindt in enkele seconden */
const GEEN_VERBINDING = 20_000;
let browser;
before(async () => { browser = await chromium.launch(CHROME); });
after(() => browser?.close());

/* Doorgeefserver in het geheugen, met het kleine deel van MQTT dat het spel gebruikt.
   Alle verbindingen van het spel naar buiten komen hier uit, dus de openbare servers worden nooit gebruikt. */
function doorgeefserver() {
  const lijnen = new Map(), D = { aan: true, doorgegeven: 0, zet(aan) { D.aan = aan; if (!aan) for (const ws of [...lijnen.keys()]) { lijnen.delete(ws); ws.close(); } } };
  D.koppel = context => context.routeWebSocket(/^wss:/, ws => {
    if (!D.aan || !ws.url().includes('mqtt')) return ws.close();
    lijnen.set(ws, null);
    ws.onClose(() => lijnen.delete(ws));
    ws.onMessage(bericht => {
      const b = Buffer.from(bericht), soort = b[0] >> 4;
      let i = 1;
      while (b[i++] & 128);
      if (soort === 1) ws.send(Buffer.from([0x20, 2, 0, 0]));
      else if (soort === 12) ws.send(Buffer.from([0xd0, 0]));
      else if (soort === 8) {
        lijnen.set(ws, b.toString('utf8', i + 4, i + 4 + b.readUInt16BE(i + 2)).replace('/+', '/'));
        ws.send(Buffer.from([0x90, 3, b[i], b[i + 1], 0]));
      } else if (soort === 3) {
        const naar = b.toString('utf8', i + 2, i + 2 + b.readUInt16BE(i));
        for (const [ander, luistert] of lijnen) if (luistert && naar.startsWith(luistert)) { ander.send(b); D.doorgegeven++; }
      }
    });
  });
  return D;
}

/* Twee spellen tegelijk tekenen is zonder videokaart te traag. Het spel zelf loopt gewoon door, alleen het tekenen
   per beeld stopt. Dat geldt ook na het wisselen van wereld. */
function tekenNiet() {
  let spel = null, vorig = 0;
  setInterval(() => {
    if (!window.sim || document.querySelector('#go').disabled) return;
    if (spel !== sim) { spel = sim; spel.hold(); }
    const nu = performance.now(), dt = Math.min(.05, (nu - vorig) / 1000);
    vorig = nu;
    spel.step(dt);
  }, 40);
}

/* Zet een aantal spelers klaar op het startscherm, elk met een eigen tablet. */
async function metSpelers(werelden, werk, { tijden = [], stuk, rechtstreeks = false } = {}) {
  const server = await serveer([], stuk), relais = doorgeefserver(), contexten = [];
  try {
    const spelers = await Promise.all(werelden.map(async (wereld, nr) => {
      const context = await browser.newContext({ viewport: { width: 480, height: 320 }, serviceWorkers: 'block' });
      contexten.push(context);
      await relais.koppel(context);
      await context.addInitScript(aan => {
        /* geen openbare hulpserver voor de rechtstreekse verbinding, of helemaal geen rechtstreekse verbinding */
        const Echt = window.RTCPeerConnection;
        window.RTCPeerConnection = aan ? class extends Echt { constructor() { super({ iceServers: [] }); } } : undefined;
      }, rechtstreeks);
      await context.addInitScript(tekenNiet);
      const pagina = await context.newPage();
      pagina.fouten = [];
      luister(pagina, pagina.fouten);
      await kiesVooraf(pagina, wereld, tijden[nr]);
      await pagina.goto(server.url);
      assert.equal(await startknop(pagina), 'Begin');
      return pagina;
    }));
    await werk(spelers, relais);
  } finally {
    await Promise.all(contexten.map(c => c.close()));
    server.stop();
  }
}

const wacht = (pagina, wat, arg, timeout = WACHT) => pagina.waitForFunction(wat, arg, { timeout, polling: 200 });
const verbonden = pagina => wacht(pagina, () => sim?.NET.staat === 'samen');
const staat = pagina => pagina.evaluate(() => sim.NET.staat);

async function maakCode(pagina) {
  await pagina.locator('#es').click();
  await pagina.getByRole('button', { name: 'Maak een code' }).click();
  return pagina.locator('#bb .code').textContent();
}
async function vulIn(pagina, code) {
  await pagina.locator('#es').click();
  await pagina.getByLabel('Code van de andere iPad').fill(code);
  await pagina.getByRole('button', { name: 'Verbind' }).click();
}
const sluit = pagina => pagina.locator('#bk').click();

/* Loopt met het stuurrondje op het scherm, zoals op een iPad. Kijkt of het dier bij de ander zichtbaar op dezelfde plek aankomt. */
async function zietLopen(loper, kijker) {
  const van = await loper.evaluate(() => sim.me.pos.toArray());
  await wacht(kijker, ([x, , z]) => sim.vr?.n && sim.vr.zicht && Math.hypot(sim.vr.n.pos.x - x, sim.vr.n.pos.z - z) < 3, van);
  const { x, y, width, height } = await loper.locator('#stick').boundingBox();
  await loper.mouse.move(x + width / 2, y + height / 2);
  await loper.mouse.down();
  await loper.mouse.move(x + width / 2, y);
  await wacht(loper, ([x, , z]) => Math.hypot(sim.me.pos.x - x, sim.me.pos.z - z) > 6, van);
  await loper.mouse.up();
  await wacht(loper, () => sim.me.v < .05);
  const naar = await loper.evaluate(() => sim.me.pos.toArray());
  await wacht(kijker, ([x, , z]) => sim.vr.zicht && Math.hypot(sim.vr.n.pos.x - x, sim.vr.n.pos.z - z) < 3, naar);
}

for (const rechtstreeks of [false, true]) test(`twee spelers zien elkaar lopen, ${rechtstreeks ? 'rechtstreeks' : 'via de doorgeefserver'}`, async () => {
  await metSpelers(['dal', 'trop'], async ([maker, gast], relais) => {
    await vulIn(gast, await maakCode(maker));
    await Promise.all([verbonden(maker), verbonden(gast)]);
    if (rechtstreeks) await Promise.all([maker, gast].map(p => wacht(p, () => sim.NET.weg === 'direct')));
    await Promise.all([sluit(maker), sluit(gast)]);
    await maker.locator('#go').click();
    /* de gast gaat vanzelf naar de wereld van de maker */
    await wacht(gast, () => document.querySelector('#wer [aria-checked=true]').dataset.w === 'dal' && !document.querySelector('#go').disabled);
    if (await gast.locator('#go').isVisible()) await gast.locator('#go').click();
    await wacht(gast, () => sim.s.mode === 'play');
    await zietLopen(maker, gast);
    await zietLopen(gast, maker);
    assert.equal(await gast.evaluate(() => sim.NET.weg), rechtstreeks ? 'direct' : 'server');
    assert.ok(relais.doorgegeven > 0);
    /* één beeld tekenen, met de ander erin */
    await Promise.all([maker, gast].map(p => p.evaluate(() => sim.render())));
    assert.deepEqual([maker.fouten, gast.fouten], [[], []]);
  }, { rechtstreeks });
});

test('de ander ziet de poolvos met vleugels, dezelfde bol en hetzelfde noorderlicht', async () => {
  await metSpelers(['dal', 'dal'], async ([maker, gast]) => {
    await maker.locator('#pick [data-k=poolvos]').click();
    await wacht(maker, () => !document.querySelector('#go').disabled && sim.me.vos);
    await maker.evaluate(() => sim.rRuiter({ sex: 'v' }));
    await vulIn(gast, await maakCode(maker));
    await Promise.all([verbonden(maker), verbonden(gast)]);
    await Promise.all([sluit(maker), sluit(gast)]);
    await maker.locator('#go').click();
    await gast.locator('#go').click();
    await wacht(gast, () => sim.vr?.n?.vos && sim.vr.n.wg && sim.vr.zicht);
    await maker.evaluate(() => { sim.uur(.4); });
    await gast.evaluate(() => { sim.uur(.4); });
    await maker.locator('#a-noor').dispatchEvent('pointerdown');
    await wacht(gast, () => sim.spell.vl > .5 && sim.spell.noor === 1);
    await maker.locator('#a-fly').dispatchEvent('pointerdown');
    await wacht(maker, () => sim.me.pos.y > sim.floorY(sim.me.pos.x, sim.me.pos.z, sim.me.pos.y) + 1);
    await maker.evaluate(() => { sim.me.pos.y += 700; });
    await wacht(maker, () => sim.rt.bM?.visible && sim.rt.bM.parent === sim.me.o);
    await wacht(gast, () => sim.vr.rt.bM?.visible && sim.vr.rt.bM.parent === sim.vr.n.o);
    await Promise.all([maker, gast].map(p => p.evaluate(() => sim.render())));
    assert.deepEqual([maker.fouten, gast.fouten], [[], []]);
  });
});

/* De speler die de code maakt, kiest de tijd. De ander gaat vanzelf mee, ook terug naar de sprookjestijd. */
for (const tijden of [['nu', 'oud'], ['oud', 'nu']]) test(`samen spelen in dezelfde tijd: de maker kiest ${tijden[0]}, de gast stond op ${tijden[1]}`, async () => {
  await metSpelers(['dal', 'dal'], async ([maker, gast]) => {
    assert.deepEqual(await Promise.all([maker, gast].map(p => p.evaluate(() => !!sim.nu))), tijden.map(t => t === 'nu'));
    await vulIn(gast, await maakCode(maker));
    await Promise.all([verbonden(maker), verbonden(gast)]);
    await Promise.all([sluit(maker), sluit(gast)]);
    await maker.locator('#go').click();
    await wacht(gast, nu => !!window.sim && !!sim.nu === nu && !document.querySelector('#go').disabled, tijden[0] === 'nu');
    assert.equal(await gast.locator('#tijd [aria-checked=true]').getAttribute('data-t'), tijden[0]);
    if (await gast.locator('#go').isVisible()) await gast.locator('#go').click();
    await wacht(gast, () => sim.s.mode === 'play');
    await zietLopen(maker, gast);
    /* dezelfde plattegrond: wegen en huizen staan bij beide op dezelfde plek */
    const kaart = p => p.evaluate(() => sim.nu && [sim.nu.huis, ...sim.nu.weg.map(k => Math.round(k.L))].join());
    assert.equal(await kaart(gast), await kaart(maker));
    assert.deepEqual([maker.fouten, gast.fouten], [[], []]);
  }, { tijden });
});

/* Beide spelers bereiken de doorgeefserver, en vinden elkaar daar toch niet. */
async function geenVerbinding(een, ander) {
  await Promise.all([een, ander].map(p => wacht(p, () => sim.NET.verb)));
  await een.waitForTimeout(GEEN_VERBINDING);
  assert.deepEqual([await staat(een), await staat(ander)], ['zoekt', 'zoekt']);
}

test('afwijkend: verkeerde code, verbinding weg en een derde speler', async t => {
  await metSpelers(['dal', 'dal', 'dal'], async ([maker, gast, derde], relais) => {
    const code = await maakCode(maker), fout = (code[0] === 'A' ? 'B' : 'A') + code.slice(1);

    await t.test('een verkeerde code geeft geen verbinding', async () => {
      await vulIn(derde, fout);
      await geenVerbinding(maker, derde);
      await derde.getByRole('button', { name: 'Stop met zoeken' }).click();
      await sluit(derde);
    });
    await t.test('valt de verbinding weg, dan meldt het spel dat en verbindt het vanzelf opnieuw', async () => {
      await vulIn(gast, code);
      await Promise.all([verbonden(maker), verbonden(gast)]);
      relais.zet(false);
      for (const p of [maker, gast]) await p.getByText('Er is geen verbinding met internet').waitFor({ timeout: WACHT });
      relais.zet(true);
      await Promise.all([verbonden(maker), verbonden(gast)]);
      await maker.getByText('Verbonden met').waitFor();
    });
    await t.test('een derde speler hoort dat er al twee spelen', async () => {
      await vulIn(derde, code);
      await derde.getByText('Met deze code spelen al twee iPads').waitFor({ timeout: WACHT });
      assert.deepEqual([await staat(maker), await staat(gast)], ['samen', 'samen']);
    });
  });
});

test('afwijkend: als het verbinden stuk is, merkt de test dat', async () => {
  await metSpelers(['dal', 'dal'], async spelers => {
    await vulIn(spelers[1], await maakCode(spelers[0]));
    await geenVerbinding(...spelers);
  }, { stuk: ['index.html', "top='mysticfantasy/1/'+", "top='mysticfantasy/1/'+Math.random()+"] });
});
