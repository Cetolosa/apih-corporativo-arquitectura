/* Regresiones de la tercera revisión adversarial: vía genérica, contadores de ids, rol de Entra, /listo, auditoría y entradas mal formadas. */
process.env.LOG_LEVEL = 'silent';
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import { crearApp } from '../src/http/app.js';
import { SincronizadorPerfiles, VerificadorDev } from '../src/http/auth.js';
import { Servicio } from '../src/servicio.js';
import { ESQUEMA_MINIMO } from '../src/store/azuresql.js';
import { listar } from '../src/domain/registros.js';
import type { Config } from '../src/http/config.js';
import { Mundo, ADMIN, ED_TI } from './helpers.js';

const config: Config = { puerto: 0, entorno: 'dev', auth: 'dev', entra: { tenantId: '', audiencia: '' }, grupos: { admin: 'A', editor: 'E', lector: 'L' }, origenes: [], frontDoorId: '', almacen: 'memoria' };
let w: Mundo, app: Awaited<ReturnType<typeof crearApp>>, sinc: SincronizadorPerfiles;
const hd = (e: string) => ({ authorization: `Bearer dev:${e}:${e === ADMIN ? 'A' : 'E'}` });
const post = (e: string, url: string, payload: any) => app.inject({ method: 'POST', url: '/api/v1/' + url, headers: hd(e), payload });
const cmd = (e: string, n: string, p: any = {}) => post(e, 'comandos/' + n, p);
const alta = async (titulo: string) => (await cmd(ADMIN, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo, lider: 'x', area: 'TI', motivoAlta: 'x' } }));

beforeEach(async () => {
  w = new Mundo();
  const s = new Servicio(w.backend, w.clock);
  sinc = new SincronizadorPerfiles(s, config.grupos);
  app = await crearApp({ servicio: s, verificador: new VerificadorDev(), config, sincronizador: sinc });
});

describe('1 · la escritura genérica es un catálogo cerrado', () => {
  it('variantes de mayúsculas o espacios no escriben ni borran listas de dominio', async () => {
    const id = (await alta('Alfa')).json().id, antes = w.fila('APIH_Proyectos', id);
    for (const lista of ['APIH_Proyectos', 'APIH_proyectos', 'APIH_Proyectos ', 'APIH_config', 'APIH_bitacora', 'APIH_Claves', 'APIH_Otra']) {
      expect((await post(ADMIN, 'registros/lote', { items: [{ lista, id, datos: 'p1.{"titulo":"Falso"}' }] })).statusCode, lista).toBe(403);
      expect((await post(ADMIN, 'registros/borrar', { lista, ids: [id] })).statusCode, lista).toBe(403);
    }
    expect(w.fila('APIH_Proyectos', id)).toEqual(antes);
  });
  it('ids: sin espacios al borde ni colisión por mayúsculas', async () => {
    const poner = (id: string) => post(ADMIN, 'registros/lote', { items: [{ lista: 'APIH_Roles', id, datos: 'p1.{}' }] });
    expect((await poner('Ana')).json()[0].ok).toBe(true);
    expect((await poner('Ana ')).statusCode).toBe(400);
    expect((await poner('ANA')).json()[0]).toMatchObject({ ok: false, status: 409 });
    await post(ADMIN, 'registros/borrar', { lista: 'APIH_Roles', ids: ['ana'] });
    expect(w.fila('APIH_Roles', 'Ana')).toBeDefined();
  });
});

describe('2 · los contadores de ids no se pueden romper', () => {
  it('un editor no escribe seq; Administra solo con enteros seguros', async () => {
    const a = (await alta('Uno')).json().id;
    const seq = w.fila('APIH_Config', 'seq');
    expect((await cmd(ED_TI, 'apih_guardar_ajuste', { p_clave: 'seq', p_valor: { PRJ: 1e308 } })).statusCode).toBe(200);   // se ignora
    expect(w.fila('APIH_Config', 'seq')).toEqual(seq);
    for (const PRJ of [1e308, 1.5, -1, 'x', null]) expect((await cmd(ADMIN, 'apih_guardar_ajuste', { p_clave: 'seq', p_valor: { PRJ } })).statusCode, String(PRJ)).toBe(400);
    expect((await alta('Dos')).json().id).not.toBe(a);
  });
  it('un contador basura ya guardado se ignora y se corrige; un alta no pisa una fila', async () => {
    await w.sembrar([{ lista: 'APIH_Config', id: 'seq', j: { PRJ: 1e308 } }, { lista: 'APIH_Proyectos', id: 'PRJ-005', j: { titulo: 'Cinco', area: 'TI' } }]);
    const r = await alta('Nuevo');
    expect(r.json().id).toBe('PRJ-006');
    await w.como(null, async ctx => {
      const { siguiente } = await import('../src/domain/pipeline.js');
      expect(await siguiente(ctx, 'PRJ', 'APIH_Proyectos')).toBe('PRJ-007');
    }, { service: true });
    expect(w.fila('APIH_Config', 'seq').PRJ).toBe(7);
    expect(w.fila('APIH_Proyectos', 'PRJ-005').titulo).toBe('Cinco');
  });
  it('el almacén rechaza un alta sobre un id existente', async () => {
    await w.sembrar([{ lista: 'APIH_Proyectos', id: 'PRJ-001', j: { titulo: 'Uno' } }]);
    const row = (await w.backend.loadRow('APIH_Proyectos', 'PRJ-001'))!;
    await expect(w.backend.commit([{ t: 'put', row: { ...row, datos: 'p1.{}' }, nuevo: true }])).rejects.toMatchObject({ code: '23505' });
    expect(w.fila('APIH_Proyectos', 'PRJ-001').titulo).toBe('Uno');
  });
});

describe('3 · manda el grupo de Entra', () => {
  it('rechaza un rol incompatible; Responsable y Colaborador son elegibles y sobreviven a la caché', async () => {
    await cmd(ED_TI, 'apih_contexto');
    for (const appRol of ['Invitado', 'Administra']) expect((await cmd(ADMIN, 'apih_guardar_usuario', { p_email: ED_TI, p_datos: { appRol } })).statusCode, appRol).toBe(400);
    for (const appRol of ['Responsable', 'Colaborador', 'Responsable']) expect((await cmd(ADMIN, 'apih_guardar_usuario', { p_email: ED_TI, p_datos: { appRol } })).statusCode).toBe(200);
    sinc.olvidar();
    expect((await cmd(ED_TI, 'apih_contexto')).json()).toMatchObject({ rol: 'editor', appRol: 'Responsable' });
  });
  it('al pasar al grupo lector no conserva el perfil de Responsable', async () => {
    w.backend.perfiles.get(ED_TI)!.app_rol = 'Responsable';
    await app.inject({ method: 'POST', url: '/api/v1/comandos/apih_contexto', headers: { authorization: `Bearer dev:${ED_TI}:L` }, payload: {} });
    expect(w.backend.perfiles.get(ED_TI)).toMatchObject({ rol: 'lector', app_rol: 'Invitado' });
  });
});

describe('9 y 12 · esquema de la base', () => {
  it('/listo falla si faltan migraciones', async () => {
    let alDia = false;
    Object.assign(w.backend, { esquemaAlDia: async () => alDia });
    expect((await app.inject('/listo')).statusCode).toBe(503);
    alDia = true;
    expect((await app.inject('/listo')).statusCode).toBe(200);
  });
  it('la migración mínima existe y la columna de auditoría admite las etiquetas largas', () => {
    const dir = new URL('../../db/azure-sql/migraciones/', import.meta.url);
    const f = fs.readdirSync(dir).find(x => x.startsWith(`V0${ESQUEMA_MINIMO}__`))!;
    expect(f).toBeTruthy();
    const v035 = fs.readdirSync(dir).find(x => x.startsWith('V035'))!;
    expect(fs.readFileSync(new URL(v035, dir), 'utf8')).toMatch(/ALTER COLUMN accion nvarchar\(80\)/);
  });
});

describe('13 · entradas mal formadas', () => {
  it('nombres heredados de Object dan 404 y un lote mal formado 400', async () => {
    for (const n of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) expect((await cmd(ADMIN, n)).statusCode, n).toBe(404);
    for (const it of [null, 7, { lista: 'APIH_Roles' }, { lista: 'APIH_Roles', id: 'a', datos: 5 }]) expect((await post(ADMIN, 'registros/lote', { items: [it] })).statusCode, JSON.stringify(it)).toBe(400);
  });
  it('hora, booleanos y nulos obligatorios', async () => {
    for (const hora of ['99:99', '24:00']) expect((await cmd(ADMIN, 'apih_guardar_comite', { p_datos: { nombre: 'C', fecha: '2026-11-05', hora } })).statusCode, hora).toBe(400);
    expect((await cmd(ADMIN, 'apih_guardar_comite', { p_datos: { nombre: 'C', fecha: '2026-11-05', hora: '23:59' } })).statusCode).toBe(200);
    expect((await cmd(ADMIN, 'apih_nota_visto', { p_ids: [], p_visto: 'quizá' })).statusCode).toBe(400);
    expect((await cmd(ADMIN, 'apih_guardar_usuario', { p_email: ED_TI, p_datos: null })).statusCode).toBe(400);
  });
});

describe('17 · paginar no cambia resultados', () => {
  it('las páginas reconstruyen la lista completa', async () => {
    await w.sembrar(Array.from({ length: 7 }, (_, i) => ({ lista: 'APIH_Proyectos', id: `PRJ-00${i + 1}`, j: { titulo: 'P' + i, area: i % 2 ? 'TI' : 'Operaciones' } })));
    await w.como(ED_TI, async ctx => {
      const todo = await listar(ctx, 'APIH_Proyectos');
      expect(todo.length).toBe(3);
      expect([...await listar(ctx, 'APIH_Proyectos', 0, 2), ...await listar(ctx, 'APIH_Proyectos', 2, 2)]).toEqual(todo);
    });
  });
});
