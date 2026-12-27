// El filtro «Responsable» toma del servidor los nombres de hitos, riesgos y decisiones: misma lista que con los datos completos, aun sin las listas.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage({ viewport: { width: 1440, height: 1000 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForTimeout(1500);
  if (!await p.evaluate(() => !!(DataService.svc && DataService.svc.paginas))) { console.log('OK responsables-srv (no aplica: sin lectura por página)'); await b.close(); return; }
  await p.evaluate(async () => {
    const r = await cmdServidor('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Responsables', lider: miUsuario(), area: 'BISE', motivoAlta: 'prueba', inicioPlan: addD(hoy(), -5), finPlan: addD(hoy(), 60) } });
    const ini = r.id || St.ini.find(i => i.titulo === 'Responsables').id;
    await cmdServidor('apih_guardar_hito', { p_datos: { ini, nombre: 'De otra persona', fecha: addD(hoy(), 5), resp: 'Zoe Solo En Hitos' } });
    await DataService.resto;
  });
  await p.waitForTimeout(800);
  const opciones = () => p.evaluate(() => [...document.querySelector('select[data-chg="respG"]').options].map(o => o.textContent));
  const esperadas = await p.evaluate(() => {
    const s = new Set(St.usuarios.map(u => u.n)), add = n => n && s.add(n);
    St.ini.forEach(i => [i.lider, i.sponsor, i.negocio, i.propuestoPor, i.solicita].forEach(n => String(n || '').split(/\s+-\s+|,/).forEach(x => add(x.trim()))));
    const sb = new Set(St.ini.filter(i => i.estado === 'Stand By').map(i => i.id));
    St.hitos.forEach(h => h.ini && add(h.resp)); St.riesgos.forEach(r => r.ini && add(r.dueno)); St.decisiones.forEach(d => d.ini && !sb.has(d.ini) && add(d.solicita));
    St.comites.forEach(c => [...(c.acciones || []), ...(c.compromisos || [])].forEach(a => a.ini && add(a.resp)));
    return [...s].sort();
  });
  const conListas = await opciones();
  await p.evaluate(() => { St.hitos = []; St.riesgos = []; St.decisiones = []; go('proposito'); });
  await p.waitForTimeout(800);
  const sinListas = await opciones();
  const igual = a => JSON.stringify(a.slice(1)) === JSON.stringify(esperadas);
  const ok = !errs.length && esperadas.includes('Zoe Solo En Hitos') && igual(conListas) && igual(sinListas);
  console.log(ok ? 'OK responsables-srv' : 'FALLA responsables-srv ' + JSON.stringify({ esperadas, conListas, sinListas, errs }).slice(0, 900)); await b.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FALLA responsables-srv ' + e.message.replace(/\n/g, ' | ').slice(0, 600)); process.exit(1); });
