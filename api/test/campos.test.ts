/* V2 · los comandos rechazan campos fuera del catálogo (antes solo lo hacía la vía genérica) */
process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeAll } from 'vitest';
import { crearApp } from '../src/http/app.js';
import { VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/servicio.js';
import { MemoriaBackend } from '../src/store/memoria.js';
import type { Config } from '../src/http/config.js';
import fs from 'node:fs';

const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'G-ADM', editor: 'G-ED', lector: 'G-LEC' }, origenes: [], frontDoorId: '', almacen: 'memoria' };
const ADM = ['ana@aramark.cl', 'G-ADM'], ED = ['eva@aramark.cl', 'G-ED'];
let app: Awaited<ReturnType<typeof crearApp>>;
let ini: string;
const cmd = (u: string[], nombre: string, payload: any) => app.inject({ method: 'POST', url: '/api/v1/comandos/' + nombre, headers: { authorization: `Bearer dev:${u[0]}:${u[1]}` }, payload });
const lista = async (l: string) => (await app.inject({ url: '/api/v1/registros?lista=' + l, headers: { authorization: `Bearer dev:${ADM[0]}:${ADM[1]}` } })).json();

beforeAll(async () => {
  const backend = new MemoriaBackend();   // mismo catálogo que siembra la migración V002 (y que carga el servidor local de e2e)
  backend.meta.campos = JSON.parse(fs.readFileSync(new URL('./contrato/campos_permitidos.json', import.meta.url), 'utf8'));
  app = await crearApp({ servicio: new Servicio(backend), verificador: new VerificadorDev(), config });
  for (const u of [ADM, ED]) await cmd(u, 'apih_contexto', {});
  await cmd(ADM, 'apih_guardar_usuario', { p_email: ED[0], p_datos: { appRol: 'Colaborador', areas: ['TI'] } });
  const r = await cmd(ADM, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Proyecto TI', lider: 'Eva', area: 'TI', presupuesto: 1000, motivoAlta: 'prueba', inicioPlan: '2026-10-01', finPlan: '2027-03-31' } });
  ini = r.json().id;
});

const RARO = { campo_inventado: 'x' };
const casos: [string, string, (d: any) => any][] = [
  ['iniciativa (proyecto)', 'apih_guardar_iniciativa', d => ({ p_tipo: 'Proyecto', p_datos: { titulo: 'Otro', lider: 'Eva', area: 'TI', motivoAlta: 'p', ...d } })],
  ['iniciativa (propuesta)', 'apih_guardar_iniciativa', d => ({ p_tipo: 'Propuesta', p_datos: { titulo: 'Otra', lider: 'Eva', area: 'TI', motivoAlta: 'p', ...d } })],
  ['hito', 'apih_guardar_hito', d => ({ p_datos: { ini, nombre: 'H', fecha: '2026-11-05', ...d } })],
  ['riesgo', 'apih_guardar_riesgo', d => ({ p_datos: { ini, desc: 'R', prob: 3, imp: 3, ...d } })],
  ['decisión', 'apih_guardar_decision', d => ({ p_datos: { ini, titulo: 'D', ...d } })],
  ['compromiso', 'apih_guardar_compromiso', d => ({ p_datos: { ini, texto: 'C', ...d } })],
  ['comité', 'apih_guardar_comite', d => ({ p_datos: { nombre: 'Comité', ...d } })],
  ['documento', 'apih_guardar_documento', d => ({ p_ini: ini, p_datos: { nombre: 'Doc', url: 'https://ejemplo.invalid/doc', ...d } })],
  ['nota', 'apih_nota_guardar', d => ({ p_datos: { ini, texto: 'hola', ...d } })],
];

describe('V2 · campos desconocidos en comandos', () => {
  for (const [nombre, comando, payload] of casos) {
    it(`${nombre}: un campo inventado responde 400 y señala el campo`, async () => {
      const r = await cmd(ADM, comando, payload(RARO));
      expect(r.statusCode, r.body).toBe(400);
      expect(r.json().hint).toBe('campo_inventado');
      expect(r.json().message).toMatch(/campo desconocido/);
    });
  }
  it('lo rechazado no se guarda y un hito válido sigue funcionando', async () => {
    const antes = (await lista('APIH_Hitos')).length;
    await cmd(ADM, 'apih_guardar_hito', { p_datos: { ini, nombre: 'Malo', fecha: '2026-11-05', ...RARO } });
    expect((await lista('APIH_Hitos')).length).toBe(antes);
    const ok = await cmd(ED, 'apih_guardar_hito', { p_datos: { ini, nombre: 'Bueno', fecha: '2026-11-05' } });
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await lista('APIH_Hitos')).length).toBe(antes + 1);
  });
  it('editar una iniciativa con un campo inventado también se rechaza y no altera la fila', async () => {
    const r = await cmd(ED, 'apih_guardar_iniciativa', { p_id: ini, p_datos: { titulo: 'Cambio', ...RARO } });
    expect(r.statusCode, r.body).toBe(400);
    const fila = (await lista('APIH_Proyectos')).find((x: any) => x.id === ini);
    expect(JSON.parse(fila.datos.slice(3))).not.toHaveProperty('campo_inventado');
    expect(JSON.parse(fila.datos.slice(3)).titulo).toBe('Proyecto TI');
  });
});
