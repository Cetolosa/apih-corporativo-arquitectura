#!/usr/bin/env node
// Falla si el código fuente contiene términos vetados (integraciones o servicios de generación automática, asistentes, chat).
// Requisito de TI: la aplicación no incluye ni nombra esas integraciones. Uso: node tools/lint-terminos.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARCHIVOS = ['web', 'api/src', 'api/test', 'db', 'infra', 'tools', 'docs', 'tests', 'README.md', '.github'];
const EXCLUIR = [/sin-externos\.js$/, /lint-terminos\.mjs$/, /node_modules/, /package-lock/, /[\\/]vendor[\\/]/, /[\\/]dist[\\/]/, /\.terraform/, /openapi\.json$/, /iniciativas-sinteticas\.json$/];
const PATRON = [/\bIA\b/, /[a-z]IA(?![A-Za-z])/, /[a-z]IA_/, /\bIAP?_/, /\bia[A-Z_]/, /\biap[A-Z]/, /proyia/, /'ia'|"ia"/, /\b[Aa]gentes?\b/, /\bAGENTS\b/, /[Ii]nteligencia/, /[Aa]sistente/, /\bchat[a-zA-Z-]*/i, /(?<![A-Za-z])bot(?![A-Za-zñáéíóúü])/, /simulad[oa]s?/, /\b(GPT|LLM|OpenAI|Anthropic|Claude|Copilot)\b/];
function* recorrer(p) { const st = fs.statSync(p); if (st.isDirectory()) { for (const f of fs.readdirSync(p)) yield* recorrer(path.join(p, f)); } else yield p; }
let fallas = 0;
for (const a of ARCHIVOS) {
  const full = path.join(RAIZ, a); if (!fs.existsSync(full)) continue;
  for (const f of recorrer(full)) {
    if (EXCLUIR.some(r => r.test(f)) || !/\.(html|js|mjs|ts|mts|css|md|sql|json|tf|tfvars|example|yml|yaml)$/.test(f)) continue;
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (l.length > 2000 && /[A-Za-z0-9+/]{200}/.test(l)) l = l.replace(/[A-Za-z0-9+/=]{60,}/g, '');
      for (const r of PATRON) { const m = l.match(r); if (m) { fallas++; console.log(path.relative(RAIZ, f) + ':' + (i + 1) + '  [' + m[0] + ']  ' + l.trim().slice(0, 110)); break; } }
    });
  }
}
console.log(fallas ? '\n' + fallas + ' coincidencias' : 'OK: sin términos vetados');
process.exit(fallas ? 1 : 0);
