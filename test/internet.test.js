// Spelen zonder internet: alles bewaren, internet uit, en dan opnieuw starten.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { CHROME, WACHT, WERELDEN, kiesVooraf, laadRuimteEnMaan, luister, serveer, startknop } from './spel.js';

const BEWAARD = 'Speelt nu ook zonder internet';
let browser;
before(async () => { browser = await chromium.launch(CHROME); });
after(() => browser?.close());

/* Eén tablet met het spel op het beginscherm. Alles wat het spel bewaart, blijft tussen twee keer openen staan. */
async function tablet(werk, stuk) {
  const server = await serveer([], stuk);
  const context = await browser.newContext({ viewport: { width: 480, height: 320 } });
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  /* opent het spel, geeft de startknop en de fouten, en sluit het weer */
  const open = async (wereld, daarna, tijd) => {
    const pagina = await context.newPage(), fouten = [];
    try {
      luister(pagina, fouten);
      await kiesVooraf(pagina, wereld, tijd);
      await pagina.goto(server.url);
      const knop = await startknop(pagina);
      if (daarna) await daarna(pagina);
      /* dieren, ruiter en geluid laden na de start nog door */
      await pagina.waitForTimeout(2000);
      return { knop, fouten };
    } finally { await pagina.close(); }
  };
  const internet = async aan => { server.net.aan = aan; await context.setOffline(!aan); };
  try { return await werk({ open, internet, net: server.net }); } finally { await context.close(); server.stop(); }
}

/* Wacht tot de app zelf bewaard is: het deel dat het spel start zonder internet. */
const appBewaard = pagina => pagina.evaluate(() => navigator.serviceWorker.ready.then(() => true));

/* Stopt het tekenen, anders komt een tik zonder videokaart te laat aan. Kiest daarna het formaat van een iPad:
   op 480 bij 320 ligt een knop over de wereldkaarten. */
async function opIpad(pagina) {
  await pagina.evaluate(() => sim.hold());
  await pagina.setViewportSize({ width: 1024, height: 768 });
}

/* Tikt op de knop en wacht tot het bewaren klaar is of stopt. Geeft de tekst die de speler dan ziet. */
async function bewaarAlles(pagina) {
  /* eerst het tekenen stoppen, anders duurt het bewaren zonder videokaart veel langer */
  await pagina.evaluate(() => sim.hold());
  await pagina.locator('#a-bew').click();
  /* na een mislukte poging staat de oude melding er nog even; wacht tot het bewaren echt begonnen is */
  await pagina.waitForFunction(() => /^Bewaren|zonder internet/.test(document.querySelector('#a-bew')?.textContent), null, { timeout: 30_000 });
  return pagina.waitForFunction(() => {
    const t = document.querySelector('#a-bew')?.textContent ?? '';
    return /zonder internet|niet helemaal/.test(t) ? t : false;
  }, null, { timeout: WACHT, polling: 100 }).then(h => h.jsonValue());
}

test('na Bewaar alles laadt alles zonder internet', async t => {
  await tablet(async ({ open, internet }) => {
    let tekst;
    await open('dal', async p => { await appBewaard(p); tekst = await bewaarAlles(p); });
    assert.equal(tekst, BEWAARD);
    await internet(false);
    for (const wereld of WERELDEN) await t.test(`wereld ${wereld}`, async () => {
      let gekozen;
      const uit = await open(wereld, async p => { gekozen = await p.locator('#wer [aria-checked=true]').getAttribute('data-w'); });
      assert.deepEqual({ ...uit, gekozen }, { knop: 'Begin', fouten: [], gekozen: wereld });
    });
    await t.test('de ruimte en de maan', async () => {
      assert.deepEqual(await open('dal', laadRuimteEnMaan), { knop: 'Begin', fouten: [] });
    });
    await t.test('de huidige tijd', async () => {
      let nu;
      const uit = await open('dal', async p => { nu = await p.evaluate(() => !!sim.nu); }, 'nu');
      assert.deepEqual({ ...uit, nu }, { knop: 'Begin', fouten: [], nu: true });
    });
  });
});

test('afwijkend: een wereld die niet bewaard is, meldt dat; een bewaarde wereld werkt', async () => {
  await tablet(async ({ open, internet }) => {
    await open('dal', appBewaard);
    await internet(false);
    assert.equal((await open('zand')).knop, 'Geen internet. Deze wereld is nog niet bewaard');
    assert.deepEqual(await open('dal'), { knop: 'Begin', fouten: [] });
  });
});

test('afwijkend: het internet valt weg tijdens het bewaren', async () => {
  await tablet(async ({ open, internet, net }) => {
    await open('dal', async p => {
      await appBewaard(p);
      net.pakketten = 5;
      assert.equal(await bewaarAlles(p), 'Het lukte niet helemaal. Tik om verder te gaan');
      assert.equal(net.aan, false);
      net.pakketten = Infinity;
      await internet(true);
      assert.equal(await bewaarAlles(p), BEWAARD);
    });
    await internet(false);
    assert.deepEqual(await open('zand'), { knop: 'Begin', fouten: [] });
  });
});

test('afwijkend: als het bewaren stuk is, merkt de test dat', async () => {
  await tablet(async ({ open }) => {
    await open('dal', async p => { await appBewaard(p); assert.notEqual(await bewaarAlles(p), BEWAARD); });
  }, ['index.html', 'await k.put(sl(n),', 'await 0&&(']);
});

test('afwijkend: na een mislukte wereld zonder internet laat een tik op een dier de terugknop staan', async () => {
  await tablet(async ({ open, internet }) => {
    const uit = await open('dal', async p => {
      await appBewaard(p);
      await internet(false);
      await opIpad(p);
      await p.locator('#wer [data-w="zand"]').click();
      assert.equal(await startknop(p), 'Geen internet. Terug naar het dal');
      await p.locator('#pick [data-k="schimmel"]').click();
      await p.waitForFunction(() => !document.querySelector('#go').disabled, null, { timeout: WACHT, polling: 100 });
      assert.equal((await p.locator('#go').textContent()).trim(), 'Geen internet. Terug naar het dal');
      await p.locator('#go').click();
      await p.waitForFunction(() => window.sim && !document.querySelector('#go').disabled, null, { timeout: WACHT, polling: 250 });
      assert.equal((await p.locator('#go').textContent()).trim(), 'Begin');
      assert.equal(await p.locator('#wer [aria-checked=true]').getAttribute('data-w'), 'dal');
      assert.equal(await p.locator('#menu').isVisible(), true);
    });
    assert.deepEqual(uit.fouten.filter(f => f.startsWith('fout in het spel:')), []);
  });
});

test('afwijkend: opnieuw proberen na een mislukte wereld opent dezelfde wereld', async () => {
  await tablet(async ({ open, net }) => {
    const uit = await open('dal', async p => {
      await appBewaard(p);
      net.aan = false;
      await opIpad(p);
      await p.locator('#wer [data-w="zand"]').click();
      assert.equal(await startknop(p), 'Laden mislukt. Tik om het opnieuw te proberen');
      net.aan = true;
      await p.locator('#go').click();
      await p.waitForFunction(() => window.sim && !document.querySelector('#go').disabled, null, { timeout: WACHT, polling: 250 });
      assert.equal((await p.locator('#go').textContent()).trim(), 'Begin');
      assert.equal(await p.locator('#wer [aria-checked=true]').getAttribute('data-w'), 'zand');
    });
    assert.deepEqual(uit.fouten.filter(f => f.startsWith('fout in het spel:')), []);
  });
});
