/* Guarda estática: el front no contiene lógica de negocio. Falla si la SPA vuelve a (a) escribir listas de dominio por la vía genérica,
   (b) mutar colecciones de dominio en memoria, (c) fijar umbrales/reglas por defecto en el navegador, (d) conservar funciones retiradas. */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'js');
const COL = 'ini|hitos|riesgos|decisiones|comites|bitacora|compromisos|cambios|notas|documentos|usuarios';
const UMB = 'umbralCritico|tolDesv|diasSinUpdate|decMaxDias|decEscalaDias|propDiasAmb|propDiasRojo|capacidadMax|cieloMeta';
const REGLAS = [
  [new RegExp(`\\bSt\\.(${COL})\\.(push|unshift|splice|pop|shift)\\(`), 'mutación de colección de dominio en el navegador (usar un comando del servidor)', f => true],
  [new RegExp(`\\bSt\\.(${COL})\\s*=[^=]`), 'reasignación de colección de dominio en el navegador', f => f !== '01-nucleo.js' && f !== '02-datos.js'],
  [/registros\/(lote|borrar)/, 'escritura genérica fuera de la capa de datos', f => f !== '02-datos.js' && f !== '01t-transporte.js'],
  [new RegExp(`\\b(${UMB})\\b[^;\\n]*(\\|\\||\\?\\?)\\s*\\d`), 'umbral o regla por defecto fijado en el front (viene de apih_defaults)', f => true],
  [new RegExp(`[{,]\\s*(${UMB})\\s*:\\s*-?\\d`), 'valor por defecto de un parámetro de negocio escrito en el front (viene de apih_defaults)', f => true],
  [/\b(migrateV5|seedRemote|seedState\s*\(\)\s*=>\s*\(\{\s*v:\s*3,\s*cfg:\s*defaultCfg\(\),\s*ini:\s*\[\s*\{)/, 'función o semilla retirada', f => true],
  [/\b(senalesIni\s*=\s*i\s*=>\s*\{|importancia\s*base\s*=)/, 'cálculo de negocio retirado del front', f => true],
];
let n = 0;
for (const f of fs.readdirSync(WEB).filter(x => x.endsWith('.js'))) {
  fs.readFileSync(path.join(WEB, f), 'utf8').split('\n').forEach((l, i) => {
    if (/^\s*\/\//.test(l) || /lint-front:ok/.test(l)) return;
    for (const [re, msg, aplica] of REGLAS) if (aplica(f) && re.test(l)) { console.log(`FALLA ${f}:${i + 1} ${msg}\n   ${l.trim().slice(0, 160)}`); n++; }
  });
}
if (n) { console.log(`\nlint-front: ${n} infracción(es)`); process.exit(1); }
console.log('OK    lint-front (sin lógica de negocio en la SPA)');
