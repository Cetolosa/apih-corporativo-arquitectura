/* 08f3-generador-hoja-ruta — lámina «Iniciativas prioritarias»: Proyecto · Foco TI · Estatus · línea de tiempo de 7 meses.
   Medidas, letras y colores calcan la lámina original (960 × 540) llevada al lienzo de 720 × 405. Sus elementos van «fijos»:
   el tema de presentaciones no los recolorea. */
import { ENLACES } from './00-registro.js';
import { _nrm, hoy, miUsuario } from './01-nucleo.js';
import { HR_ETAPAS, atencionDe, atenciones, hrLista, hrMeses, hrMesTx, rutaDe } from './02b-hoja-ruta-datos.js';
import { PRES_MIO } from './07-gobierno.js';
import { ppt_nuevaSlide_ } from './08a-generador-motor.js';
import { ppt_fondo_, ppt_rect_, ppt_texto_ } from './08b-generador-primitivas.js';

const NAVY = '#003E6B', TINTA = '#333F48', TENUE = '#8A96A0', LINEA = '#D5DBE1', BLANCO = '#FFFFFF';
const X0 = 25.5, W1 = 116.25, W2 = 124.5, W3 = 192, WM = 33.75, ANCHO = W1 + W2 + W3 + 7 * WM, XT = X0 + W1 + W2 + W3;
const Y0 = 45.75, CAB = 24, FILA = 43.5, POR_LAMINA = 7, Y_LEYENDA = 381;

const rect = (s, x, y, w, h, color, radio) => { const el = ppt_rect_(s, x, y, w, h, color, !!radio)._el; el.fijo = true; if (radio) el.radio = radio; };
/* caja de texto; «rich» = párrafos de tramos {t, b, i, c, s}; «pad» = margen interior [izq, arriba, der, abajo] */
function caja(s, x, y, w, h, rich, { tam = 7, alinear, medio = true, pad = [0, 0, 0, 0] } = {}) {
  const plano = rich.map(p => p.map(r => r.t).join('')).join('\n');
  const el = ppt_texto_(s, plano, x, y, w, h, { tam, color: TINTA, alinear, medio, altoFijo: true })._el;
  Object.assign(el, { rich, pad, fijo: true });
}
const lineas = (t, ancho, tam, factor = 0.47) => String(t).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length * tam * factor / ancho)), 0);
/* el mayor tamaño (desde «max», sin bajar de «min») con el que los textos caben en el alto */
function ajustar(textos, ancho, alto, max, min) {
  let t = max;
  while (t > min && textos.reduce((n, x) => n + lineas(x, ancho, t), 0) * t * 1.16 > alto) t -= 0.25;
  return t;
}
const corta = (t, max) => (t.length > max ? t.slice(0, Math.max(3, max - 1)) + '…' : t);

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

function cabecera(s, meses, titulo) {
  caja(s, X0, 5, 480, 30, [[{ t: titulo, b: true, c: NAVY, s: 19.5 }]], { tam: 19.5 });
  rect(s, X0, Y0, ANCHO, CAB, NAVY);
  const th = (t, x, w, s2, al) => caja(s, x, Y0, w, CAB, [[{ t, b: true, c: BLANCO }]], { tam: s2, alinear: al, pad: al ? [0, 0, 0, 0] : [7, 0, 2, 0] });
  th('Proyecto', X0, W1, 9); th('Foco TI', X0 + W1, W2, 9); th('Estatus', X0 + W1 + W2, W3, 9);
  meses.forEach((m, k) => th(hrMesTx(m), XT + k * WM, WM, 7.5, 'ctr'));
}

function leyenda(s) {
  let x = X0;
  atenciones().forEach(a => {
    const w = 14 + a.n.length * 4.6;
    rect(s, x, Y_LEYENDA + 2, 10.5, 9, a.c);
    caja(s, x + 15, Y_LEYENDA, w, 13.5, [[{ t: a.n, c: TINTA }]], { tam: 8.25 });
    x += Math.max(120, w + 40);
  });
}

/* abajo a la derecha: la fecha en que se armó (y se descargó) la lámina */
function sello(s) {
  const f = hoy().split('-').reverse().join('-');
  caja(s, X0 + ANCHO - 260, 392, 260, 11, [[{ t: 'Información actualizada y descargada ' + f, c: TENUE }]], { tam: 7, alinear: 'r' });
}

function fila(s, ini, y, meses) {
  const f = rutaDe(ini).fin, at = atencionDe(ini), H = FILA - 0.75;
  if (at) rect(s, X0, y, ANCHO, H, at.c);
  rect(s, X0, y + H, ANCHO, 0.75, LINEA);
  const nombre = f.nombre || ini.titulo, desc = f.desc || '';
  let tn = 10.5; while (tn > 8.5 && lineas(nombre, W1 - 12, tn, 0.6) > 1) tn -= 0.25;
  const td = ajustar(desc ? [desc] : [], W1 - 14, H - 4 - lineas(nombre, W1 - 14, tn, 0.56) * tn * 1.16, 7.1, 5.5);
  caja(s, X0, y, W1, H, [[{ t: nombre, b: true, c: NAVY, s: tn }], ...(desc ? [[{ t: desc, c: TINTA, s: td }]] : [])], { tam: td, pad: [7, 1, 5, 1] });
  const foco = f.foco || '[Por definir]';
  caja(s, X0 + W1, y, W2, H, [[{ t: foco, c: TINTA }]], { tam: ajustar([foco], W2 - 11, H - 4, 7.1, 5.5), pad: [6, 1, 5, 1] });
  const campos = [['Avance', f.avance], ['Próximo hito', f.hito], ['Riesgo', f.riesgo]];
  caja(s, X0 + W1 + W2, y, W3, H, campos.map(([k, v]) => [{ t: k + ': ', b: true, c: NAVY }, v ? { t: v, c: TINTA } : { t: '[Por completar]', i: true, c: TENUE }]),
    { tam: ajustar(campos.map(([k, v]) => k + ': ' + (v || '[Por completar]')), W3 - 10, H - 3, 6.75, 5.25), pad: [6, 0, 4, 0] });
  const L = carriles(f.barras, meses), h = L.length ? Math.min(21.75, (H - 4) / L.length) : 0, top = y + (H - h * L.length) / 2;
  L.forEach((c, k) => c.forEach(({ i, j, b }) => {
    const [, , color, texto] = HR_ETAPAS.find(e => e[0] === b.e) || HR_ETAPAS[0];
    const bx = XT + i * WM + 0.75, bw = (j - i + 1) * WM - 2.25, bh = h - (L.length > 1 ? 1.5 : 0), centrado = bw < 50;
    const ancho = centrado ? bw - 1 : bw - 8, renglones = bh >= 15 && !centrado ? 2 : 1;
    let t = Math.min(6.75, bh - 2);
    while (t > 5 && lineas(b.t, ancho, t, 0.56) > renglones) t -= 0.25;
    rect(s, bx, top + k * h, bw, bh, color, 3);
    caja(s, bx, top + k * h, bw, bh, [[{ t: corta(b.t, Math.floor(ancho / (t * 0.55)) * renglones + 1), b: true, c: texto }]],
      { tam: t, alinear: centrado ? 'ctr' : undefined, pad: centrado ? [0, 0, 0, 0] : [6, 0, 2, 0] });
  }));
}

export function construirSlidesHojaRuta_(areaObjetivo) {
  const todas = hrLista().filter(i => (!areaObjetivo || String(i.area || '').split(',').map(x => x.trim()).includes(areaObjetivo))
    && (!PRES_MIO || _nrm(i.lider) === _nrm(miUsuario())) && (typeof ENLACES.areaVisible !== 'function' || (0, ENLACES.areaVisible)(i.area)));
  const meses = hrMeses(hoy()), paginas = Math.ceil(todas.length / POR_LAMINA);
  for (let p = 0; p < paginas; p++) {
    const s = ppt_nuevaSlide_();
    ppt_fondo_(s, BLANCO);
    cabecera(s, meses, 'Iniciativas prioritarias' + (paginas > 1 ? ' (' + (p + 1) + '/' + paginas + ')' : ''));
    todas.slice(p * POR_LAMINA, (p + 1) * POR_LAMINA).forEach((ini, n) => fila(s, ini, Y0 + CAB + n * FILA, meses));
    leyenda(s);
    sello(s);
  }
}
