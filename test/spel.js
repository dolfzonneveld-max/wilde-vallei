// Hulpjes voor de test: pakketten controleren, het spel serveren en een wereld openen.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

export const MAP = resolve(import.meta.dirname, '..');
export const WERELDEN = ['dal', 'trop', 'zand', 'ijs', 'vuur', 'wolk'];
/* ruim, want zonder videokaart wisselt de laadtijd sterk */
const WACHT = 150_000;

const SOORT = {
  '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2',
};

const lees = naam => readFileSync(join(MAP, naam), 'utf8');

/* Het spel, sw.js en versie.json noemen elk alle pakketten met hun controlegetal. */
export function lijsten() {
  const spel = {}, sw = {}, versie = {};
  for (const [, n, h, g] of lees('index.html').matchAll(/"(\w+)":\["([0-9a-f]{10})",(\d+)\]/g)) spel[n] = { h, g: +g };
  for (const [, n, h] of lees('sw.js').matchAll(/"(\w+)":"([0-9a-f]{10})"/g)) sw[n] = h;
  for (const [n, [h, g]] of Object.entries(JSON.parse(lees('versie.json')).pk)) versie[n] = { h, g };
  return { spel, sw, versie };
}

/* Geeft een lijst met fouten; leeg betekent dat elk pakket er is en klopt. */
export function pakketFouten(map = join(MAP, 'pak')) {
  const { spel } = lijsten(), fouten = [];
  for (const [n, { h, g }] of Object.entries(spel)) {
    const pad = join(map, n + '.bin');
    if (!existsSync(pad)) { fouten.push(`pak/${n}.bin ontbreekt`); continue; }
    const b = readFileSync(pad);
    if (b.length !== g || createHash('sha256').update(b).digest('hex').slice(0, 10) !== h) fouten.push(`pak/${n}.bin is beschadigd`);
  }
  for (const f of readdirSync(map)) if (!(f.replace(/\.bin$/, '') in spel)) fouten.push(`pak/${f} is onbekend in het spel`);
  return fouten;
}

/* Serveert het spel. Een pad in `zonder` bestaat dan niet, alsof het bestand is weggehaald. */
export async function serveer(zonder = []) {
  const server = createServer((vraag, antwoord) => {
    const pad = decodeURIComponent(new URL(vraag.url, 'http://x').pathname);
    const bestand = join(MAP, pad === '/' ? 'index.html' : pad);
    if (!bestand.startsWith(MAP + sep) || zonder.includes(pad.slice(1)) || !existsSync(bestand)) return antwoord.writeHead(404).end();
    const b = readFileSync(bestand);
    antwoord.writeHead(200, { 'content-type': SOORT[extname(bestand)] ?? 'application/octet-stream', 'content-length': b.length }).end(b);
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}/`, stop: () => { server.closeAllConnections(); server.close(); } };
}

/* Opent een wereld als nieuwe speler. `daarna` krijgt de pagina als het spel klaarstaat.
   Geeft de fouten terug die de speler of de browser zag. */
export async function openWereld(browser, url, wereld, daarna) {
  const context = await browser.newContext({ viewport: { width: 480, height: 320 }, serviceWorkers: 'block' });
  const fouten = [];
  try {
    const pagina = await context.newPage();
    pagina.on('pageerror', e => fouten.push(`fout in het spel: ${e.message}`));
    pagina.on('console', m => { if (m.type() === 'error') fouten.push(`melding: ${m.text().split('\n')[0]}`); });
    pagina.on('response', r => { if (r.status() >= 400) fouten.push(`niet gevonden: ${new URL(r.url()).pathname.slice(1)}`); });
    pagina.on('requestfailed', r => fouten.push(`niet opgehaald: ${r.url()}`));
    await pagina.addInitScript(w => {
      localStorage.setItem('wv-wereld', w);
      localStorage.setItem('wv-inst', '{"beeld":"licht"}');
    }, wereld);
    await pagina.goto(url);
    const knop = await pagina.waitForFunction(() => {
      const t = document.querySelector('#go').textContent.trim();
      return (window.sim && !document.querySelector('#go').disabled) || /mislukt|geen|kon/i.test(t) ? t : false;
    }, null, { timeout: WACHT, polling: 250 }).then(h => h.jsonValue());
    if (knop !== 'Begin') fouten.push(`startknop meldt: ${knop}`);
    else {
      const gekozen = await pagina.locator('#wer [aria-checked=true]').getAttribute('data-w');
      if (gekozen !== wereld) fouten.push(`wereld ${gekozen} geopend in plaats van ${wereld}`);
      if (daarna) await daarna(pagina);
      /* dieren, ruiter en geluid laden na de start nog door */
      await pagina.waitForTimeout(2000);
    }
  } catch (e) {
    fouten.push(`niet klaar: ${e.message.split('\n')[0]}`);
  } finally {
    await context.close();
  }
  return fouten;
}

export async function laadRuimteEnMaan(pagina) {
  /* eerst het tekenen stoppen, anders duurt het laden zonder videokaart veel langer */
  await pagina.evaluate(() => { sim.hold(); return sim.laadRuimte(); });
  await pagina.waitForFunction(() => sim.rm.aan && sim.rm.mk, null, { timeout: WACHT, polling: 250 });
}
