// Portafolio: puntaje y días en fase, densidad y «Agrupar» no cargan las listas y se ven igual que con ellas; agrupada y con más de 100, «Cargar más».
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  const reposo = async () => { await p.waitForTimeout(900); await p.evaluate(async () => { await DataService.resto; }); await p.waitForFunction(() => !/Cargando|Calculando/.test(document.getElementById('main').innerText), null, { timeout: 30000 }).catch(() => { }); await p.waitForTimeout(300); };
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK columnas-sin-listas (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    const g = (c, a) => cmdServidor(c, a), base = { area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 60), presupuesto: 1000000, lider: miUsuario() };
    await g('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { ...base, titulo: 'Columnas proyecto' } });
    await g('apih_guardar_iniciativa', { p_tipo: 'Propuesta', p_datos: { ...base, titulo: 'Columnas propuesta', score: { valor: 4, estrategia: 3, esfuerzo: 2, riesgo: 2 } } });
  });
  await p.evaluate(async () => { const i = St.ini.find(x => x.titulo === 'Columnas proyecto'); for (const [n, d] of [['Hito exportado uno', 10], ['Hito exportado dos', 20]]) await cmdServidor('apih_guardar_hito', { p_id: null, p_datos: { ini: i.id, nombre: n, fase: i.fase, fecha: addD(hoy(), d) } }); });
  const t = {}, r = {};
  for (const completo of [false, true]) {
    await p.goto(URL); await p.reload(); await p.waitForFunction(() => window.DataService && DataService.svc && DataService.svc.paginas, null, { timeout: 30000 }); await p.waitForTimeout(800);
    if (completo) await p.evaluate(() => DataService.pedirListas()); pedidas.length = 0;
    await p.evaluate(() => go('portfolio')); await reposo();
    const sx = await p.$('#main [data-act="sxtoggle"]'); if (sx && /Ver todo/.test(await sx.innerText())) { await sx.click(); await reposo(); }
    for (const k of ['score', 'dfase']) { await p.evaluate(k => { const c = document.querySelector('[data-chg="pcol"][data-k="' + k + '"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }, k); await reposo(); }
    await p.evaluate(() => document.querySelector('#main [data-act="pdens"]').click()); await reposo();
    t[completo] = await p.evaluate(() => document.getElementById('main').innerText.replace(/\s+/g, ' '));
    for (const k of ['score', 'score', 'dfase', 'dfase']) {   // cada columna, ascendente y descendente
      const th = await p.$('#main th [data-k="' + k + '"], #main th[data-k="' + k + '"]');
      if (!th) { errs.push('sin encabezado ' + k); break; }
      await th.click(); await reposo(); t[completo] += ' || ' + await p.evaluate(() => [...document.querySelectorAll('#main tbody tr[data-id]')].map(x => x.dataset.id).join(','));
    }
    const agrupar = async g => { await p.evaluate(g => { const s = document.querySelector('#main [data-chg="flt"][data-f="group"]'); s.value = g; s.dispatchEvent(new Event('change', { bubbles: true })); }, g); await reposo(); };
    const tabla = () => p.evaluate(() => [...document.querySelectorAll('#main tbody tr')].map(x => x.dataset.id || x.innerText.replace(/\s+/g, ' ')).join(','));
    for (const g of ['area', 'fase', 'rag', 'lider', 'prioridad', 'categoria', 'estado']) { await agrupar(g); t[completo] += ' || ' + await tabla(); }
    await p.click('#main tr.grp'); await reposo(); t[completo] += ' || ' + await tabla();   // plegar un grupo
    await p.click('#main tr.grp'); await reposo(); await agrupar('');
    // exportar: CSV, JSON y Excel con los hitos, en el orden de la tabla y también tras ordenar por hitos
    await p.evaluate(() => ['hitosn', 'hito', 'afase', 'desv', 'score'].forEach(k => { const c = document.querySelector('[data-chg="pcol"][data-k="' + k + '"]'); if (c && !c.checked) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); } })); await reposo();
    for (const orden of ['', 'hitosn']) {
      if (orden) { await p.click('#main th [data-k="' + orden + '"], #main th[data-k="' + orden + '"]'); await reposo(); }
      for (const a of ['pcsv', 'pjson', 'pxlsx']) {
        const [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.evaluate(a => document.querySelector('#main [data-act="' + a + '"]').click(), a)]);
        const bytes = require('fs').readFileSync(await d.path());
        t[completo] += ' || ' + a + ' ' + (a === 'pxlsx' ? bytes.length : bytes.toString('utf8'));
        r[a] = bytes.length > 50;
      }
    }
    if (!completo) r.sinListas = !pedidas.length && await p.evaluate(() => DataService.sinListas);
  }
  // más de una página: 100 filas, las cabeceras cuentan todas y «Cargar más» trae el resto
  await p.evaluate(async () => { for (let i = 0; i < 110; i++) await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Volumen ' + i, area: i % 2 ? 'BISE' : 'TI', motivoAlta: 'prueba', lider: miUsuario(), presupuesto: 1000 } }); });
  await p.goto(URL); await p.reload(); await p.waitForFunction(() => window.DataService && DataService.svc && DataService.svc.paginas, null, { timeout: 30000 }); await p.waitForTimeout(800);
  pedidas.length = 0; await p.evaluate(() => go('portfolio')); await reposo();
  await p.evaluate(() => { const s = document.querySelector('#main [data-chg="flt"][data-f="group"]'); s.value = 'area'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await reposo();
  const cuentas = () => p.evaluate(() => ({ filas: document.querySelectorAll('#main tbody tr[data-id]').length, enCabeceras: [...document.querySelectorAll('#main tr.grp small')].reduce((s, x) => s + parseInt(x.innerText, 10), 0), grupos: document.querySelectorAll('#main tr.grp').length, total: parseInt((document.querySelector('#main tfoot').innerText.match(/Total \((\d+)\)/) || [])[1], 10) }));
  const antes = await cuentas();
  await p.click('#main [data-act="pagmas"]'); await reposo();
  const despues = await cuentas();
  r.primera = antes.filas === 100 && antes.total > 100 && antes.enCabeceras <= antes.total;
  r.cargarMas = despues.filas === despues.total && despues.enCabeceras === despues.total && despues.grupos >= antes.grupos;
  r.sinListasVolumen = !pedidas.length;
  if (!r.primera || !r.cargarMas) errs.push(JSON.stringify([antes, despues]));
  r.columnas = /Puntaje/i.test(t.false) && /Días en fase/i.test(t.false) && t.false.includes('Columnas propuesta');
  r.igual = t.false === t.true;
  if (!r.igual) { let j = 0; while (t.false[j] === t.true[j]) j++; errs.push('«' + t.false.slice(j - 60, j + 120) + '» «' + t.true.slice(j - 60, j + 120) + '»'); }
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK columnas-sin-listas' : 'FALLA columnas-sin-listas ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA columnas-sin-listas ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
