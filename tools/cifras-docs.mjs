#!/usr/bin/env node
// Genera el bloque de cifras de docs/checklist-ti.md desde el código y desde los resultados de las pruebas que se hayan ejecutado.
// Uso: (cd api && npm run test:ci) && node tools/cifras-docs.mjs
// Lo que no tenga archivo de resultados se informa como «no ejecutado»: este script no supone nada.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = f => (fs.existsSync(path.join(RAIZ, f)) ? fs.readFileSync(path.join(RAIZ, f), 'utf8') : null);
const exigir = (v, que) => { if (v === null || v === undefined) throw new Error('No se pudo obtener: ' + que); return v; };

const comandos = exigir(leer('api/src/http/esquemas.ts').match(/COMANDO_ARGS[^=]*=\s*\{([\s\S]*?)\n\};/), 'COMANDO_ARGS')[1].match(/\bapih_\w+\s*:/g).length;
const migraciones = fs.readdirSync(path.join(RAIZ, 'db/azure-sql/migraciones')).filter(f => /^V\d+__.+\.sql$/.test(f)).sort();
const e2e = exigir(leer('tools/correr-e2e.mjs').match(/const PRUEBAS = \[([^\]]*)\]/), 'lista de pruebas e2e')[1].split(',').filter(s => s.trim()).length;

const junit = leer('test-results/api-junit.xml'), cob = leer('test-results/cobertura/cobertura-coverage.xml');
let pruebas = 'no ejecutadas', contrato = '', cobertura = 'no medida';
if (junit) {
  const num = (t, k) => Number((t.match(new RegExp(`\\b${k}="(\\d+)"`)) || [0, 0])[1]);
  const raiz = junit.match(/<testsuites [^>]*>/)[0], suites = junit.match(/<testsuite [^>]*>/g);
  const omitidas = suites.reduce((n, s) => n + num(s, 'skipped'), 0), fallas = num(raiz, 'failures') + num(raiz, 'errors');
  pruebas = `${num(raiz, 'tests') - omitidas - fallas} aprobadas, ${fallas} con falla, ${omitidas} omitidas (requieren SQL Server)`;
  const c = suites.find(s => s.includes('name="test/contrato.test.ts"'));
  if (c) contrato = ` De ellas, ${num(c, 'tests')} son de contrato.`;
}
if (cob) {
  const pct = k => (Number(cob.match(new RegExp(`${k}="([0-9.]+)"`))[1]) * 100).toFixed(1).replace('.', ',');
  cobertura = `${pct('line-rate')} % de líneas y ${pct('branch-rate')} % de ramas`;
}
let commit = 'desconocido';
try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: RAIZ }).toString().trim(); } catch { /* sin git */ }

const DOC = 'docs/checklist-ti.md';
let doc = leer(DOC);
const marca = (nombre, cuerpo) => {
  const re = new RegExp(`<!-- ${nombre}:inicio -->[\\s\\S]*?<!-- ${nombre}:fin -->`);
  if (!re.test(doc)) throw new Error(`Falta el bloque ${nombre} en ${DOC}`);
  doc = doc.replace(re, `<!-- ${nombre}:inicio -->\n${cuerpo}\n<!-- ${nombre}:fin -->`);
};
// estados: tercera columna en A y B (con severidad, cuarta) y C
const filas = doc.split('\n').filter(l => /^\| [JVP]\d+b? \|/.test(l)).map(l => l.split('|').map(s => s.trim()));
const estado = f => exigir(f.slice(2, 6).find(x => /^(✅|🟡|❌|⏳|➖)$/u.test(x)), 'estado de ' + f[1]);
const cuenta = e => filas.filter(f => estado(f) === e).length;
marca('resumen', `Resumen: de **${filas.length} ítems**, ✅ ${cuenta('✅')} · ⏳ ${cuenta('⏳')} · 🟡 ${cuenta('🟡')} · ❌ ${cuenta('❌')} · ➖ ${cuenta('➖')}.`);
marca('cifras', `| Cifra | Valor | Origen |
|---|---|---|
| Comandos \`apih_*\` de la API | ${comandos} | \`api/src/http/esquemas.ts\` |
| Migraciones | ${migraciones.length} (${migraciones[0].split('__')[0]}–${migraciones.at(-1).split('__')[0]}) | \`db/azure-sql/migraciones\` |
| Pruebas de la API | ${pruebas}.${contrato} | \`test-results/api-junit.xml\` |
| Cobertura de la API | ${cobertura} | \`test-results/cobertura\` |
| Pruebas e2e definidas | ${e2e} (cifra de la lista, no de una ejecución) | \`tools/correr-e2e.mjs\` |

Generado con \`node tools/cifras-docs.mjs\` sobre el commit \`${commit}\`. Volver a generar tras cualquier cambio de código.`);
fs.writeFileSync(path.join(RAIZ, DOC), doc);
console.log(`${DOC}: ${filas.length} ítems, ${comandos} comandos, pruebas ${pruebas}`);
