/* J1 · Ajustes, importancia y pendientes personales: los valida y calcula el servidor (apih_guardar_ajuste, apih_ajustar_paso, apih_guardar_tarea, apih_tarea_estado) */
process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeAll } from 'vitest';
import { crearApp } from '../src/http/app.js';
import { VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/servicio.js';
import { MemoriaBackend } from '../src/store/memoria.js';
import type { Config } from '../src/http/config.js';
import fs from 'node:fs';

const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'G-ADM', editor: 'G-ED', lector: 'G-LEC' }, origenes: [], frontDoorId: '', alm: undefined } as any;
const ADM = ['ana@aramark.cl', 'G-ADM'], ED = ['eva@aramark.cl', 'G-ED'], LEC = ['lia@aramark.cl', 'G-LEC'];
let app: Awaited<ReturnType<typeof crearApp>>;
const como = (u: string[], nombre: string, payload: any) => app.inject({ method: 'POST', url: '/api/v1/comandos/' + nombre, headers: { authorization: `Bearer dev:${u[0]}:${u[1]}` }, payload });
const cielo = async (u: string[]) => (await como(u, 'apih_cielo', {})).json();

beforeAll(async () => {
  const backend = new MemoriaBackend();
  backend.meta.campos = JSON.parse(fs.readFileSync(new URL('./contrato/campos_permitidos.json', import.meta.url), 'utf8'));
  app = await crearApp({ servicio: new Servicio(backend), verificador: new VerificadorDev(), config });
  for (const u of [ADM, ED, LEC]) await como(u, 'apih_contexto', {});
});

describe('J1 · ajustes y pendientes en el servidor', () => {
  it('rechaza claves y rangos inválidos de la configuración', async () => {
    expect((await como(ADM, 'apih_guardar_ajuste', { p_clave: 'otra', p_valor: {} })).statusCode).toBe(400);
    const r = await como(ADM, 'apih_guardar_ajuste', { p_clave: 'cfg', p_valor: { umbralCritico: 99 } });
    expect(r.statusCode).toBe(400); expect(r.json().message).toMatch(/entre 1 y 25/);
    expect((await como(ADM, 'apih_guardar_ajuste', { p_clave: 'cfg', p_valor: { umbralCritico: 12 } })).statusCode).toBe(200);
    expect((await como(ADM, 'apih_guardar_ajuste', { p_clave: 'eventos', p_valor: 5 })).statusCode).toBeGreaterThanOrEqual(400);
  });

  it('la escritura genérica de APIH_Config está cerrada', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/v1/registros/lote', headers: { authorization: `Bearer dev:${ADM[0]}:${ADM[1]}` }, payload: { items: [{ lista: 'APIH_Config', id: 'cfg', datos: 'p1.{}' }] } });
    expect(r.statusCode).toBe(403);
  });

  it('una persona solo guarda sus preferencias; Invitado no guarda ni ajusta', async () => {
    expect((await como(ED, 'apih_guardar_ajuste', { p_clave: 'cfgU:' + ADM[0], p_valor: { n: 'x', v: {} } })).statusCode).toBe(403);
    expect((await como(ED, 'apih_guardar_ajuste', { p_clave: 'cfg', p_valor: {} })).statusCode).toBe(403);
    expect((await como(LEC, 'apih_ajustar_paso', { p_k: 'PRJ-1:x', p_aj: 15 })).statusCode).toBe(403);
    expect((await como(LEC, 'apih_guardar_tarea', { p_tarea: { t: 'algo' } })).statusCode).toBe(403);
  });

  it('el ajuste de importancia lo valida el servidor y no admite valores libres', async () => {
    expect((await como(ED, 'apih_ajustar_paso', { p_k: 'PRJ-1:x', p_aj: 7 })).statusCode).toBe(400);
    expect((await como(ED, 'apih_ajustar_paso', { p_k: '', p_aj: 15 })).statusCode).toBe(400);
    expect((await como(ED, 'apih_ajustar_paso', { p_k: 'PRJ-1:x', p_aj: 30 })).statusCode).toBe(200);
  });

  it('pendientes personales: alta, base + ajuste acotado a 0–100, hecha y eliminar', async () => {
    expect((await como(ED, 'apih_guardar_tarea', { p_tarea: { t: 'x'.repeat(201) } })).statusCode).toBe(400);
    expect((await como(ED, 'apih_guardar_tarea', { p_tarea: { t: 'ok', f: '2026-02-31' } })).statusCode).toBe(400);
    const id = (await como(ED, 'apih_guardar_tarea', { p_tarea: { t: 'Preparar comité', cat: 'Trabajo', f: '2026-10-20' } })).json().id;
    expect(id).toMatch(/^T-\d+$/);
    let t = (await cielo(ED)).tareas.find((x: any) => x.d.id === id);
    expect(t.u).toBe(0); expect(t.aj).toBe(0); expect(t.pts).toBe(t.base);
    await como(ED, 'apih_ajustar_paso', { p_k: 'T:' + id, p_aj: 30 });
    t = (await cielo(ED)).tareas.find((x: any) => x.d.id === id);
    expect(t.aj).toBe(30); expect(t.pts).toBe(Math.min(100, t.base + 30));
    await como(ED, 'apih_ajustar_paso', { p_k: 'T:' + id, p_aj: 0 });
    expect((await cielo(ED)).tareas.find((x: any) => x.d.id === id).aj).toBe(0);
    expect((await como(ED, 'apih_tarea_estado', { p_id: id, p_accion: 'hecha' })).statusCode).toBe(200);
    expect((await cielo(ED)).tareas.find((x: any) => x.d.id === id)).toBeUndefined();
    expect((await como(ED, 'apih_tarea_estado', { p_id: id, p_accion: 'eliminar' })).statusCode).toBe(200);
    expect((await como(ED, 'apih_tarea_estado', { p_id: id, p_accion: 'eliminar' })).statusCode).toBe(400);
  });
});
