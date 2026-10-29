/* V16 · Robustez de todos los comandos y recorrido de negocio sobre la API (cuenta en la cobertura; el e2e no).
   1) Ningún comando registrado responde 500 con datos vacíos, inválidos o con un rol sin permiso: la validación vive en el servidor.
   2) Recorrido de un proyecto por los comandos de negocio (hitos, riesgos, decisiones, compromisos, comités, notas, seguimiento). */
process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeAll } from 'vitest';
import { crearApp } from '../src/http/app.js';
import { VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/servicio.js';
import { MemoriaBackend } from '../src/store/memoria.js';
import { COMANDOS } from '../src/commands/index.js';
import type { Config } from '../src/http/config.js';
import fs from 'node:fs';

const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'G-ADM', editor: 'G-ED', lector: 'G-LEC' }, origenes: [], frontDoorId: '', almacen: 'memoria' } as any;
const ADM = ['ana@aramark.cl', 'G-ADM'], ED = ['eva@aramark.cl', 'G-ED'], LEC = ['lia@aramark.cl', 'G-LEC'];
type App = Awaited<ReturnType<typeof crearApp>>;

async function nuevaApp(): Promise<{ app: App; cmd: (u: string[], n: string, p: any) => ReturnType<App['inject']> }> {
  const backend = new MemoriaBackend();
  backend.meta.campos = JSON.parse(fs.readFileSync(new URL('./contrato/campos_permitidos.json', import.meta.url), 'utf8'));
  const app = await crearApp({ servicio: new Servicio(backend), verificador: new VerificadorDev(), config });
  const cmd = (u: string[], n: string, p: any) => app.inject({ method: 'POST', url: '/api/v1/comandos/' + n, headers: { authorization: `Bearer dev:${u[0]}:${u[1]}` }, payload: p });
  for (const u of [ADM, ED, LEC]) await cmd(u, 'apih_contexto', {});
  return { app, cmd };
}
const PROYECTO = { titulo: 'Proyecto robustez', lider: 'Ana', area: 'TI', presupuesto: 1000, motivoAlta: 'prueba', inicioPlan: '2026-10-01', finPlan: '2027-03-31' };

describe('V16 · ningún comando responde 500 ante datos vacíos, inválidos o sin permiso', () => {
  let cmd: Awaited<ReturnType<typeof nuevaApp>>['cmd'];
  let ini: string;
  beforeAll(async () => {
    ({ cmd } = await nuevaApp());
    ini = (await cmd(ADM, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: PROYECTO })).json().id;
  });
  const nombres = Object.keys(COMANDOS).sort();
  const basura = (ini: string) => ({ p_id: 'NO-EXISTE', p_ini: 'NO-EXISTE', p_datos: 'texto', p_tipo: 'Nada', p_estado: 'Raro', p_col: 'x', p_ref: 'x', p_k: '', p_aj: 'x', p_valor: { a: 1 }, p_clave: 'x', p_items: 'x', p_archivo: '{no es json', p_ids: 'x', p_tarea: 3, p_fase: 'Inexistente', p_ff: 'x', p_otro: ini });
  const sinPermiso = (ini: string) => ({ p_id: ini, p_ini: ini, p_datos: { ini, nombre: 'x', fecha: '2026-11-05' }, p_tipo: 'Proyecto' });

  it('hay comandos registrados', () => { expect(nombres.length).toBeGreaterThan(40); });
  it.each(nombres)('%s', async (n) => {
    const casos: [string[], any][] = [[ADM, {}], [ADM, basura(ini)], [ED, {}], [LEC, sinPermiso(ini)]];
    for (const [u, p] of casos) {
      const r = await cmd(u, n, p);
      expect(r.statusCode, `${n} como ${u[1]} con ${JSON.stringify(p).slice(0, 80)} → ${r.body.slice(0, 200)}`).toBeLessThan(500);
    }
  });
});

describe('V16 · recorrido de un proyecto por los comandos de negocio', () => {
  let cmd: Awaited<ReturnType<typeof nuevaApp>>['cmd'];
  let ini: string, hito: string;
  const ok = async (n: string, p: any, u = ADM) => { const r = await cmd(u, n, p); expect(r.statusCode, `${n} → ${r.body.slice(0, 300)}`).toBe(200); return r.json(); };
  const sinFalla = async (n: string, p: any, u = ADM) => { const r = await cmd(u, n, p); expect(r.statusCode, `${n} → ${r.body.slice(0, 300)}`).toBeLessThan(500); return r; };
  beforeAll(async () => {
    ({ cmd } = await nuevaApp());
    ini = (await ok('apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: PROYECTO })).id;
    hito = (await ok('apih_guardar_hito', { p_datos: { ini, nombre: 'Plan aprobado', fecha: '2026-11-05' } })).id;
  });

  it('hitos: completar y reabrir; validación de nombre vacío', async () => {
    await ok('apih_hito_estado', { p_id: hito, p_completado: true });
    await ok('apih_hito_estado', { p_id: hito, p_completado: false });
    expect((await cmd(ADM, 'apih_guardar_hito', { p_datos: { ini, nombre: '', fecha: '2026-11-05' } })).statusCode).toBeGreaterThanOrEqual(400);
  });
  it('riesgos, decisiones y compromisos', async () => {
    await sinFalla('apih_guardar_riesgo', { p_datos: { ini, desc: 'Proveedor atrasa', prob: 2, imp: 2, mit: 'Seguimiento semanal', estado: 'Abierto' } });
    await sinFalla('apih_guardar_decision', { p_datos: { ini, titulo: 'Elegir proveedor', fecha: '2026-11-01' } });
    await sinFalla('apih_guardar_compromiso', { p_datos: { ini, desc: 'Enviar acta', resp: 'Ana', fecha: '2026-11-03' } });
  });
  it('seguimiento: etapas, RAG, avance y actualización semanal', async () => {
    await sinFalla('apih_etapas', { p_id: ini });
    await sinFalla('apih_aplicar_rag', { p_id: ini });
    await sinFalla('apih_avance_auto', { p_id: ini });
    await sinFalla('apih_actualizacion_semanal', { p_id: ini, p_datos: { logros: 'Plan listo', proximos: 'Ejecutar', rag: 'Verde', avance: 10 } });
    await sinFalla('apih_congelar_base', { p_id: ini });
    await sinFalla('apih_plan_cambio_fase', { p_id: ini, p_fase: 'Ejecución' });
  });
  it('comités y notas', async () => {
    const c = await sinFalla('apih_guardar_comite', { p_datos: { nombre: 'Comité semanal', fecha: '2026-11-10' } });
    const cid = c.statusCode === 200 ? c.json().id : 'NO';
    await sinFalla('apih_comite_armar', { p_id: cid, p_tipo: 'semanal' });
    await sinFalla('apih_comite_agregar', { p_id: cid, p_col: 'temas', p_item: { ini, t: 'Revisar plan' } });
    await sinFalla('apih_comite_cerrar', { p_id: cid });
    const n = await sinFalla('apih_nota_guardar', { p_datos: { ini, texto: 'Recordar la minuta' } });
    if (n.statusCode === 200 && n.json().id) await sinFalla('apih_nota_estado', { p_id: n.json().id, p_estado: 'Hecha' });
  });
  it('vistas calculadas y presentación', async () => {
    await sinFalla('apih_cielo', {});
    await sinFalla('apih_trabajo', {});
    await sinFalla('apih_pres_evaluar', {});
    await sinFalla('apih_cielo', {}, ED);
  });
});
