// H49: el ROI del tablero usa la moneda de la cartera; con solo USD no puede salir 0 % y con varias monedas sale «—».
// El servidor manda los montos por moneda: se alteran en la respuesta, sin tocar los datos de prueba.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts); const errs = []; let cambiados = 0;
  const roi = async montos => {
    const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
    await p.addInitScript(() => localStorage.setItem('apih_tour22', '1')); p.on('pageerror', e => errs.push(e.message));
    await p.route(u => u.href.includes('apih_pantalla_resumen') || u.href.includes('/rpc'), async route => {
      const r = await route.fetch(); let txt = await r.text();
      try { const j = JSON.parse(txt), poner = o => { if (!o || typeof o !== 'object') return; if (o.montos && o.montos.pres) { Object.assign(o.montos, montos); cambiados++; } Object.values(o).forEach(poner); }; poner(j); txt = JSON.stringify(j); } catch (e) { }
      await route.fulfill({ response: r, body: txt });
    });
    await p.goto(URL); await p.waitForFunction(() => /ROI de proyectos/.test(document.body.textContent), null, { timeout: 15000 }).catch(() => { });
    const v = await p.evaluate(() => (document.body.textContent.match(/ROI de proyectos\s*([^\s]+)/) || [])[1] || ''); await p.close(); return v;
  };
  const usd = await roi({ pres: { CLP: 0, USD: 100 }, beneficio: { USD: 150 } }), varias = await roi({ pres: { CLP: 100, USD: 100 }, beneficio: { CLP: 150 } });
  const mal = !/^\+?50/.test(usd) || !varias.startsWith('—') || !cambiados || errs.length;
  console.log(JSON.stringify({ usd, varias, cambiados }), errs.join(' · '));
  console.log(mal ? 'FALLA roi-moneda' : 'OK roi-moneda'); await b.close(); process.exit(mal ? 1 : 0);
})();
