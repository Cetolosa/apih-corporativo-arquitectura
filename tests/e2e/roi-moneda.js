// H49 / I06: indicadores por moneda calculados por el servidor (mismos datos reales en Prototipo y Corporativo, sin interceptar respuestas):
// Inicio, vista de propuestas, ficha y portafolio; con solo USD no sale 0 %, con varias monedas se separan y sin presupuesto es «no disponible».
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), errs = [], mal = [];
  process.on('unhandledRejection', e => { console.log('FALLA roi-moneda ' + String(e.message || e).replace(/\s+/g, ' ').slice(0, 300)); process.exit(1); });
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1')); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(1800);
  await p.evaluate(() => DataService.pedirListas && DataService.pedirListas());   // la prueba arma las listas completas a mano
  // montos: [presupuesto, gastado, beneficio, moneda]; las iniciativas son de la prueba (la base de ejemplo parte vacía)
  const sembrar = (prj, prop) => p.evaluate(async ([prj, prop]) => {
    const poner = (ent, pre, lista, extra) => {
      for (let k = 0; k < 3; k++) {
        const id = pre + (k + 1), [presupuesto, gastado, beneficio, moneda] = lista[k] || [0, 0, 0, 'CLP'];
        let i = St.ini.find(x => x.id === id);
        if (!i) { i = Object.assign(ESQUEMA[ent].tpl(), { id, titulo: id, area: 'BISE', inicioPlan: '2026-01-01', finPlan: '2026-12-31' }, extra); St.ini.push(i); }
        Object.assign(i, { presupuesto, gastado, beneficio, moneda });
      }
    };
    poner('projects', 'RM-', prj, { fase: FASES_PRJ[0], estado: 'En curso' });
    poner('proposals', 'RMP-', prop, {});
    await window.sembrarSt();
  }, [prj, prop]);
  const ver = async (vista, re, que) => {
    await p.evaluate(v => { go(v); render(); }, vista);
    const ok = await p.waitForFunction(r => new RegExp(r).test(document.querySelector('#view, main, body').textContent.replace(/\s+/g, ' ')), re.source, { timeout: 12000 }).then(() => true, () => false);
    if (!ok) mal.push(que + ': ' + await p.evaluate(() => (document.body.textContent.replace(/\s+/g, ' ').match(/(ROI|ejecución del presupuesto|del presupuesto).{0,60}/i) || [''])[0]));
  };
  await sembrar([[100, 50, 150, 'USD']], [[100, 0, 200, 'USD']]);
  await ver('dashboard', /50% del presupuesto.*ROI de proyectos 50%/, 'Inicio, solo USD');
  await ver('propuestas', /ROI potencial100%|ROI potencial 100%/, 'propuestas, solo USD');
  await ver('portfolio', /ejecución del presupuesto: (K USD )?50%/, 'portafolio, solo USD');
  await sembrar([[100, 50, 150, 'USD'], [200, 20, 100, 'CLP'], [0, 0, 999, 'UF']], []);
  await ver('dashboard', /MM CLP 10% · K USD 50% del presupuesto.*ROI de proyectos MM CLP -50% · K USD 50%/, 'Inicio, varias monedas');
  await sembrar([[0, 30, 500, 'CLP']], []);
  await ver('dashboard', /no disponible del presupuesto.*ROI de proyectos no disponible/, 'Inicio, sin presupuesto');
  const malo = mal.length || errs.length;
  console.log(mal.join(' | '), errs.join(' · '));
  console.log(malo ? 'FALLA roi-moneda' : 'OK roi-moneda'); await b.close(); process.exit(malo ? 1 : 0);
})();
