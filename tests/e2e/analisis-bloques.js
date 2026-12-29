// Análisis pide sus dos bloques a la vez y muestra cada uno apenas llega; el que falta dice «Cargando…». No trae las listas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
const PESADA = /lista=(?:eq\.)?APIH_(Hitos|Riesgos|Decisiones|Compromisos|Cambios)\b/i;
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  const pedidas = []; p.on('request', q => { const u = decodeURIComponent(q.url()); if (PESADA.test(u)) pedidas.push(u); });
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK analisis-bloques (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Bloques', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -60), finPlan: addD(hoy(), 90) } });
    await DataService.svc.rpc('apih_guardar_hito', { p_datos: { ini: St.ini.find(i => i.titulo === 'Bloques').id, nombre: 'Hito vencido de bloques', fecha: addD(hoy(), -9), resp: miUsuario() } });
  });
  const r = {}, texto = () => p.evaluate(() => document.getElementById('main').innerText);
  const llegan = () => p.waitForFunction(() => !/Cargando/.test(document.getElementById('main').innerText) && !!document.querySelector('#main .find'), null, { timeout: 20000 });
  for (const [cmd, otro] of [['apih_pantalla_analisis', 'resumen'], ['apih_pantalla_resumen', 'hallazgos']]) {
    let soltar; const retenido = new Promise(x => soltar = x), patron = u => decodeURIComponent(u.href).includes(cmd) || false;
    await p.route(patron, async q => { await retenido; await q.continue(); });
    await p.reload(); await p.waitForTimeout(2000); pedidas.length = 0;
    await p.evaluate(() => go('analisis')); await p.waitForTimeout(2000);
    const v = await p.evaluate(() => ({ hallazgos: !!document.querySelector('#main .find'), resumen: /Titular/i.test(document.querySelector('#main .exec').innerText), espera: /Cargando/.test(document.getElementById('main').innerText), copiar: document.querySelector('#main [data-act="execcopy"]').disabled }));
    r['primero_' + otro] = otro === 'resumen' ? v.resumen && !v.hallazgos && v.espera && !v.copiar : v.hallazgos && !v.resumen && v.espera && v.copiar;
    soltar(); await llegan(); await p.unroute(patron);
  }
  r.completa = /Hito vencido/.test(await texto()) && !await p.evaluate(() => document.querySelector('#main [data-act="execcopy"]').disabled);
  await p.click('#main [data-act="anagr"][data-a="PMO"]'); await llegan(); await p.click('#main [data-act="anatone"][data-t="det"]'); await p.waitForTimeout(800);
  r.sinListas = !pedidas.length && await p.evaluate(() => DataService.sinListas);
  if (pedidas.length) errs.push('pidió ' + pedidas[0]);
  const ok = !errs.length && Object.values(r).every(v => v === true);
  console.log(ok ? 'OK analisis-bloques' : 'FALLA analisis-bloques ' + Object.keys(r).filter(k => r[k] !== true).join(',') + ' ' + errs.join('|')); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA analisis-bloques ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
