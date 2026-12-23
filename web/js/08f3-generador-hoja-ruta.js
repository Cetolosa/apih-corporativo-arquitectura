/* 08f3-generador-hoja-ruta — lámina «Iniciativas prioritarias»: Proyecto · Foco TI · Estatus · línea de tiempo de 7 meses. */
import { ENLACES } from './00-registro.js';
import { _nrm, hoy, miUsuario } from './01-nucleo.js';
import { HR_ETAPAS, atencionDe, atenciones, hrLista, hrMeses, hrMesTx, rutaDe } from './02b-hoja-ruta-datos.js';
import { PRES_MIO } from './07-gobierno.js';
import { ppt_nuevaSlide_ } from './08a-generador-motor.js';
import { ppt_fondo_, ppt_rect_, ppt_texto_ } from './08b-generador-primitivas.js';

const NAVY = '#003B6B', TINTA = '#16161A', GRIS = '#666A72', LINEA = '#D9DADD';
const X0 = 16, ANCHO = 688, W1 = 128, W2 = 118, W3 = 170, WT = ANCHO - W1 - W2 - W3, XT = X0 + W1 + W2 + W3, Y0 = 58, ALTO_CAB = 20, POR_LAMINA = 7;

/* tramos que caen en la ventana, repartidos en carriles para que no se monten */
function carriles(barras, meses) {
  const L = [];
  (barras || []).forEach(b => {
    if (b.a < meses[0] || b.de > meses[meses.length - 1]) return;
    const i = Math.max(0, meses.indexOf(b.de)), f = meses.indexOf(b.a), j = f < 0 ? meses.length - 1 : f;
    let c = L.find(x => x.every(o => j < o.i || i > o.j)); if (!c) L.push(c = []);
    c.push({ i, j, b });
  });
  return L.slice(0, 4);
}

export function construirSlidesHojaRuta_(areaObjetivo) {
  const todas = hrLista().filter(i => (!areaObjetivo || String(i.area || '').split(',').map(x => x.trim()).includes(areaObjetivo))
    && (!PRES_MIO || _nrm(i.lider) === _nrm(miUsuario())) && (typeof ENLACES.areaVisible !== 'function' || (0, ENLACES.areaVisible)(i.area)));
  const meses = hrMeses(hoy()), paginas = Math.ceil(todas.length / POR_LAMINA), wm = WT / meses.length;
  for (let p = 0; p < paginas; p++) {
    const s = ppt_nuevaSlide_(), filas = todas.slice(p * POR_LAMINA, (p + 1) * POR_LAMINA);
    ppt_fondo_(s, '#FFFFFF');
    ppt_texto_(s, 'Iniciativas prioritarias' + (paginas > 1 ? ' (' + (p + 1) + '/' + paginas + ')' : ''), X0 - 6, 14, 360, 28, { tam: 18, negrita: true, color: NAVY });
    let lx = X0 + ANCHO;
    atenciones().slice().reverse().forEach(a => {
      const w = 22 + a.n.length * 4.2; lx -= w + 6;
      ppt_rect_(s, lx, 25, 8, 8, a.c);
      ppt_texto_(s, a.n, lx + 8, 21, w, 16, { tam: 7, color: GRIS });
    });
    ppt_rect_(s, X0, Y0, ANCHO, ALTO_CAB, NAVY);
    [['Proyecto', X0, W1], ['Foco TI', X0 + W1, W2], ['Estatus', X0 + W1 + W2, W3]].forEach(([t, x, w]) => ppt_texto_(s, t, x, Y0 + 2, w, 16, { tam: 8, negrita: true, color: '#FFFFFF' }));
    meses.forEach((m, k) => ppt_texto_(s, hrMesTx(m), XT + k * wm, Y0 + 2, wm, 16, { tam: 7, negrita: true, color: '#FFFFFF', alinear: 'ctr' }));
    const alto = Math.min(46, (405 - 8 - Y0 - ALTO_CAB) / filas.length);
    filas.forEach((ini, n) => {
      const y = Y0 + ALTO_CAB + n * alto, f = rutaDe(ini).fin, at = atencionDe(ini);
      if (at) ppt_rect_(s, X0, y, W1 + W2 + W3, alto - 1, at.c);
      ppt_rect_(s, X0, y + alto - 1, ANCHO, 0.75, LINEA);
      ppt_texto_(s, f.nombre || ini.titulo, X0, y + 1, W1, 14, { tam: 7.5, negrita: true, color: TINTA, altoFijo: true });
      ppt_texto_(s, f.desc || ' ', X0, y + 11, W1, alto - 13, { tam: 6, color: GRIS, altoFijo: true });
      ppt_texto_(s, f.foco || '[Por definir]', X0 + W1, y + 1, W2, alto - 3, { tam: 6.5, color: TINTA, altoFijo: true });
      ppt_texto_(s, ['Avance: ' + (f.avance || '[Por completar]'), 'Próximo hito: ' + (f.hito || '[Por completar]'), 'Riesgo: ' + (f.riesgo || '[Por completar]')].join('\n'), X0 + W1 + W2, y + 1, W3, alto - 3, { tam: 6.5, color: TINTA, altoFijo: true });
      meses.forEach((m, k) => ppt_rect_(s, XT + k * wm, y, 0.5, alto - 1, LINEA));
      const L = carriles(f.barras, meses), h = L.length ? Math.min(13, (alto - 5) / L.length) : 0, top = y + (alto - 1 - h * L.length) / 2;
      L.forEach((c, k) => c.forEach(({ i, j, b }) => {
        const [, , color, texto] = HR_ETAPAS.find(e => e[0] === b.e) || HR_ETAPAS[0], bx = XT + i * wm + 1, bw = (j - i + 1) * wm - 2;
        ppt_rect_(s, bx, top + k * h + 0.5, bw, h - 1, color, true);
        ppt_texto_(s, b.t.length > bw / 3 ? b.t.slice(0, Math.max(3, Math.floor(bw / 3) - 1)) + '…' : b.t, bx - 4, top + k * h, bw + 8, h, { tam: Math.min(6, h - 3), color: texto, alinear: 'ctr', medio: true, altoFijo: true });
      }));
    });
  }
}
