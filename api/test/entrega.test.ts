/* Paso 4 · antes de entregar a TI: configuración estricta, sin secretos en artefactos, catálogo de campos al día y sin duplicados entre réplicas */
process.env.LOG_LEVEL = 'silent';
import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { cargarConfig } from '../src/http/config.js';
import { Servicio } from '../src/servicio.js';
import { Mundo, ADMIN } from './helpers.js';

const leer = (r: string) => fs.readFileSync(new URL('../../' + r, import.meta.url), 'utf8');
const base = { ENTRA_TENANT_ID: 't', ENTRA_API_AUDIENCIA: 'a', SQL_SERVIDOR: 's', SQL_BASE: 'b' };

describe('configuración', () => {
  it('un modo mal escrito detiene el arranque', () => {
    for (const malo of [{ APIH_AUTH: 'Entra' }, { APIH_AUTH: 'desarrollo' }, { APIH_ALMACEN: 'azure' }, { APIH_ENTORNO: 'produccion' }])
      expect(() => cargarConfig({ ...base, APIH_ENTORNO: 'prod', ...malo }), JSON.stringify(malo)).toThrow(/no es válido/);
    expect(cargarConfig({ ...base, APIH_ENTORNO: 'prod' })).toMatchObject({ auth: 'entra', almacen: 'azuresql' });
  });
});
describe('artefactos del despliegue', () => {
  it('las salidas publicadas no llevan secretos', () => {
    expect(leer('infra/terraform/outputs.tf')).not.toMatch(/sensitive\s*=\s*true/);
    const p = leer('pipelines/desplegar.yml');
    expect(p).toContain('select(.value.sensitive | not)');
    expect(p).not.toContain('spa_deploy_token');
  });
});
describe('catálogo de campos', () => {
  it('el de las pruebas es el mismo que siembran las migraciones', () => {
    const dir = new URL('../../db/azure-sql/migraciones/', import.meta.url), sqlCat = new Set<string>();
    for (const f of fs.readdirSync(dir)) for (const trozo of fs.readFileSync(new URL(f, dir), 'utf8').split(/INSERT INTO apih\.campos_permitidos\(lista,campo\)/).slice(1))
      for (const m of trozo.split(/\bGO\b/)[0].matchAll(/\(N'(APIH_\w+)',\s*N'(\w+)'\)/g)) sqlCat.add(m[1] + '.' + m[2]);
    const json = JSON.parse(leer('api/test/contrato/campos_permitidos.json')) as Record<string, string[]>;
    const enJson = new Set(Object.entries(json).flatMap(([l, cs]) => cs.map(c => l + '.' + c)));
    expect([...enJson].filter(x => !sqlCat.has(x)), 'faltan en las migraciones').toEqual([]);
    expect([...sqlCat].filter(x => !enJson.has(x)), 'faltan en el JSON').toEqual([]);
  });
});
describe('operaciones aplicadas', () => {
  it('otra réplica (u otro proceso) no vuelve a aplicar la misma operación', async () => {
    const m = new Mundo(), a = new Servicio(m.backend, m.clock), b = new Servicio(m.backend, m.clock);
    let n = 0;
    const crear = (s: Servicio, op?: string) => s.ejecutar({ email: ADMIN }, true, async () => { n++; }, op);
    await crear(a, 'op-1');
    await expect(crear(b, 'op-1')).rejects.toThrow(/ya se había guardado/);
    await crear(b, 'op-2');
    expect(n).toBe(2);
  });
  it('si el comando falla, la operación se puede repetir', async () => {
    const m = new Mundo(), s = new Servicio(m.backend, m.clock);
    await expect(s.ejecutar({ email: ADMIN }, true, async () => { throw new Error('falla'); }, 'op-3')).rejects.toThrow('falla');
    await expect(s.ejecutar({ email: ADMIN }, true, async () => 'ok', 'op-3')).resolves.toBe('ok');
  });
});
