// Cada ficha se crea y se edita desde su formulario real (botones de la pantalla) contra el servidor; editar el título no toca el avance.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts); const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1')); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(1500);
  const r = {}, motivos = [];
  const abrir = async (acto, d) => { await p.evaluate(([a, d]) => Acts[a](d), [acto, d]); await p.waitForSelector('#mform'); };
  const poner = (k, v) => p.evaluate(([k, v]) => { const e = document.querySelector('#f_' + k); if (e.tagName === 'SELECT' && v === '@1') e.selectedIndex = 1; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [k, v]);
  const guardar = async n => {
    await p.click('#modal [data-act="msave"]');
    const ok = await p.waitForSelector('#mform', { state: 'detached', timeout: 6000 }).then(() => true, () => false);
    if (!ok) { motivos.push(n + ': ' + await p.evaluate(() => [...document.querySelectorAll('.toast, #toasts > *')].map(e => e.textContent).join(' | '))); await p.click('#modal [data-act="mclose"]'); }
    await p.waitForTimeout(300); return ok;
  };
  // la lista se vuelve a leer del servidor después de cerrar el formulario: se espera el registro creado, no un tiempo fijo
  const ult = async (lista, campo, valor) => (await p.waitForFunction(([l, k, v]) => St[l].find(x => x[k] === v), [lista, campo, valor], { timeout: 10000 })).jsonValue();
  // Proyecto: crear, marcar un avance manual, y editar solo el título
  await abrir('new', { t: 'ini' }); await poner('titulo', 'Desde el formulario'); await poner('lider', 'Christian Tolosa'); await poner('motivoAlta', 'prueba'); r.creaProyecto = await guardar('crea proyecto');
  const id = await p.evaluate(() => (St.ini.find(x => x.titulo === 'Desde el formulario') || {}).id);
  await abrir('edit', { t: 'ini', id }); await poner('titulo', 'Título cambiado'); r.editaProyecto = await guardar('edita proyecto');
  r.sinAjuste = await p.evaluate(i => { const x = St.ini.find(y => y.id === i); return x.titulo === 'Título cambiado' && x.avanceManual == null; }, id);
  await abrir('edit', { t: 'ini', id }); await poner('avanceManual', '42'); r.ponAvance = await guardar('pon avance');
  await abrir('edit', { t: 'ini', id }); await poner('avanceManual', ''); r.quitaAvance = await guardar('quita avance');
  r.vuelveACalculado = await p.evaluate(i => St.ini.find(y => y.id === i).avanceManual == null, id);
  // Propuesta
  await abrir('new', { t: 'prop' }); await poner('titulo', 'Propuesta desde el formulario'); await poner('lider', 'Christian Tolosa'); r.creaPropuesta = await guardar('crea propuesta');
  const pid = await p.evaluate(() => (St.ini.find(x => x.titulo === 'Propuesta desde el formulario') || {}).id);
  await abrir('edit', { t: 'ini', id: pid }); await poner('titulo', 'Propuesta cambiada'); r.editaPropuesta = await guardar('edita propuesta');
  // Riesgo, hito y decisión
  await abrir('new', { t: 'risk', ini: id }); await poner('desc', 'Riesgo desde el formulario'); r.creaRiesgo = await guardar('crea riesgo');
  await abrir('edit', { t: 'risk', id: (await ult('riesgos', 'desc', 'Riesgo desde el formulario')).id }); await poner('desc', 'Riesgo cambiado'); r.editaRiesgo = await guardar('edita riesgo');
  await abrir('new', { t: 'hito', ini: id }); await poner('nombre', 'Hito desde el formulario'); r.creaHito = await guardar('crea hito');
  await abrir('edit', { t: 'hito', id: (await ult('hitos', 'nombre', 'Hito desde el formulario')).id }); await poner('nombre', 'Hito cambiado'); r.editaHito = await guardar('edita hito');
  await abrir('new', { t: 'dec', ini: id }); await poner('tipo', 'Mantener'); await poner('titulo', 'Decisión desde el formulario'); r.creaDecision = await guardar('crea decisión');
  await abrir('edit', { t: 'dec', id: (await ult('decisiones', 'titulo', 'Decisión desde el formulario')).id }); await poner('titulo', 'Decisión cambiada'); r.editaDecision = await guardar('edita decisión');
  const malos = Object.entries(r).filter(([, v]) => !v).map(([k]) => k);
  console.log(JSON.stringify(r), motivos.join(' · '), errs.join(' · '));
  console.log(malos.length || errs.length ? 'FALLA form1: ' + malos.join(', ') : 'OK form1'); await b.close(); process.exit(malos.length || errs.length ? 1 : 0);
})();
