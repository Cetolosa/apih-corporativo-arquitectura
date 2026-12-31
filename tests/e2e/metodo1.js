// Metodología y catálogos: renombrar un tipo arrastra las iniciativas, quitar un área en uso se rechaza y un pegado que no cabe no se recorta.
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), errs = [];
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1')); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(3000);
  const r = await p.evaluate(async () => {
    const espera = ms => new Promise(ok => setTimeout(ok, ms)), hasta = async f => { for (let k = 0; k < 60 && !f(); k++) await espera(250); return f(); }, out = {};
    Acts.atab({ tab: 'met' }); Acts.mtsub({ k: 'tipos' }); await espera(500);
    const t = St.cfg.metodo.tipos[0];
    await DataService.svc.rpc('apih_guardar_iniciativa', { p_id: null, p_datos: { titulo: 'Con tipo', lider: 'Ana', area: 'BISE', tipoIni: t.nombre, motivoAlta: 'prueba', fase: 'Planificación', inicioPlan: hoy(), finPlan: addD(hoy(), 90) }, p_tipo: 'Proyecto' });
    await DataService.refresh(true, true); const i = await hasta(() => St.ini.find(x => x.titulo === 'Con tipo'));
    Acts.tiposel({ id: t.id }); await espera(300);
    await Chg.tipoedit({ value: t.nombre + ' X', dataset: { k: 'nombre' } });
    out.tipo = await hasta(() => byId(i.id).tipoIni === t.nombre + ' X' || St.cfg.metodo.tipos[0].nombre.endsWith(' X') && byId(i.id).tipoIni.endsWith(' X'));
    const area = byId(i.id).area; if (!St.cfg.areas.includes(area)) { St.cfg.areas.push(area); save(); await espera(3000); }
    Acts.catdel({ k: 'areas', n: St.cfg.areas.indexOf(area) });
    out.area = await hasta(() => St.cfg.areas.includes(area) && /la usan/.test(document.body.textContent));
    const el = document.createElement('input'); el.maxLength = 5; document.body.append(el);
    const d = new DataTransfer(); d.setData('text', '123456'); el.focus();
    out.pegado = !el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    return out;
  });
  const mal = !r.tipo || !r.area || !r.pegado || errs.length;
  console.log(JSON.stringify(r), errs.join(' · '));
  console.log(mal ? 'FALLA metodo1' : 'OK metodo1'); await b.close(); process.exit(mal ? 1 : 0);
})();
