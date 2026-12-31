// Entrega 4.1: las importaciones muestran antes lo que el servidor hará (vista previa = guardado)
const { chromium, launchOpts } = require('./_pw');
const URL = process.env.APIH_URL || 'http://localhost:8765/demo/index.html';
(async () => {
  const b = await chromium.launch(launchOpts), p = await b.newPage(); const f = [], errs = [], ok = (c, m) => { if (!c) f.push(m); console.log((c ? 'ok   ' : 'FALLA') + ' ' + m); };
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('apih_tour22', '1'));
  await p.goto(URL); await p.waitForTimeout(1800);
  const r = await p.evaluate(async () => {
    celebrar = () => {}; const espera = ms => new Promise(r => setTimeout(r, ms)), o = {}, me = miUsuario(), H = hoy();
    const boton = t => [...document.querySelectorAll('button')].find(x => x.textContent.trim() === t);
    // 1) iniciativas: la confirmación lista lo que no entra, y nada se guarda antes de aceptar
    const x = { tipo: 'Proyecto', titulo: 'Imp e2e', area: 'BISE', lider: me, sponsor: "O'Higgins <x>", hitos: [{ nombre: 'Acta', fase: 'Ejecución', fecha: addD(H, 20) }, { nombre: 'ACTA', fase: 'Ejecución', fecha: addD(H, 20) }] };
    const n0 = St.ini.length;
    Chg.impinifile({ files: [new File([JSON.stringify({ iniciativas: [x, x] })], 'x.json')], value: '' });
    for (let k = 0; k < 40 && !boton('Importar'); k++) await espera(100);
    o.aviso = document.body.innerText; o.antes = St.ini.length - n0;
    boton('Importar').click(); for (let k = 0; k < 40 && St.ini.length === n0; k++) await espera(100);
    const i = St.ini.find(y => y.titulo === 'Imp e2e'); await espera(800); o.creadas = St.ini.length - n0; o.hitos = hitosDe(i.id).length; 
    // 2) Excel: la vista previa es la del servidor
    Modal.close && Modal.close(); Acts.cargaxl(); await espera(200);
    const hoja = xlsxBlob([{ name: 'Hitos', rows: [['ID Iniciativa', 'Hito', 'Fase', 'Fecha plan'], [i.id, 'acta ', 'Ejecución', addD(H, 25)], [i.id, 'Piloto', 'Ejecución', addD(H, 30)]] }]);
    await Chg.cxfile({ files: [new File([hoja], 'h.xlsx')] });
    await espera(800); o.prev = document.querySelector('#cxprev').innerText; o.sinGuardar = hitosDe(i.id).length;
    Acts.cxapply(); await espera(200); const c = boton('Aplicar válidas'); c && c.click();
    for (let k = 0; k < 60 && hitosDe(i.id).length < 2; k++) await espera(100);
    await espera(500);
    o.despues = hitosDe(i.id).length;
    return o;
  });
  ok(r.antes === 0 && /repetido en Ejecución/.test(r.aviso) && /«sponsor» con un valor no válido/.test(r.aviso) && /Ya existe/.test(r.aviso), 'la confirmación informa repetidos y descartes sin guardar');
  ok(r.creadas === 1 && r.hitos === 1, 'se importa una iniciativa con un hito');
  ok(r.sinGuardar === 1 && r.despues === 2, 'Excel: la vista previa no guarda; aplicar crea solo el hito nuevo');
  ok(/1 fila\(s\) se aplicarán|2 fila\(s\) se aplicarán/.test(r.prev), 'Excel: la vista previa dice cuántas filas aplicará el servidor');
  ok(!errs.length, 'sin errores de página ' + errs.join('|'));
  if (f.length) console.log(JSON.stringify({ c: r.creadas, h: r.hitos, s: r.sinGuardar, d: r.despues, a: r.antes }));
  await b.close(); console.log(f.length ? 'FALLA importaciones' : 'OK importaciones'); process.exit(f.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
