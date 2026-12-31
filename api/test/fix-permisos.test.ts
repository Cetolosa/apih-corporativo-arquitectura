/* Regresiones de permisos (revisión adversarial): cada caso es un ataque que antes prosperaba. */
import { describe, it, expect, beforeEach } from 'vitest';
import { Mundo, ADMIN, ED_TI, ED_OP, LECTOR, perfil } from './helpers.js';
import { COMANDOS } from '../src/commands/index.js';
import { avisos } from '../src/commands/avisos.js';
import { calculosBase } from '../src/commands/calculos.js';

const PMO = 'pmo@aramark.cl', FUERA = 'fuera@aramark.cl';
let m: Mundo;
const cmd = (email: string, n: string, a: any = {}): Promise<any> => m.como(email, ctx => COMANDOS[n].run(ctx, a));
const foto = () => JSON.stringify([[...m.backend.rows].map(([k, v]) => [k, v.datos]), m.backend.auditoria]);
const alta = async (area = 'TI', extra: any = {}): Promise<string> =>
  (await cmd(ADMIN, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Secreto ' + area, lider: 'Eva TI', area, motivoAlta: 'x', ...extra } })).id;
const congelar = (v: boolean) => cmd(ADMIN, 'apih_guardar_ajuste', { p_clave: 'cfg', p_valor: v ? { readOnly: true } : {}, p_version: m.backend.rows.get('APIH_Config\u0001cfg')?.actualizado ?? '' });

beforeEach(() => {
  m = new Mundo();
  m.backend.perfiles.set(PMO, perfil({ email: PMO, areas: ['Operaciones'], gobierna: true }));
  m.backend.perfiles.set(FUERA, perfil({ email: FUERA, activo: false }));
});

describe('permisos', () => {
  it('4: aplicar reglas de presentación no escribe nada sin permiso', async () => {
    const id = await alta(), args = { p_reglas: { soloEnCurso: false }, p_items: [{ k: 'prj', id }] };
    let antes = foto();
    for (const e of [LECTOR, FUERA]) await expect(cmd(e, 'apih_pres_aplicar_reglas', args)).rejects.toThrow(/solo lectura/);
    await cmd(ED_OP, 'apih_pres_aplicar_reglas', args);   // editor sin permiso sobre la iniciativa
    expect(foto()).toBe(antes);
    await cmd(ADMIN, 'apih_ver_como', { p_email: ED_TI });
    antes = foto();
    await expect(cmd(ADMIN, 'apih_pres_aplicar_reglas', args)).rejects.toThrow(/solo lectura/);
    expect(foto()).toBe(antes);
    await cmd(ADMIN, 'apih_ver_como', { p_email: '' });
    await congelar(true); antes = foto();
    await expect(cmd(ADMIN, 'apih_pres_aplicar_reglas', args)).rejects.toThrow(/solo lectura/);
    expect(foto()).toBe(antes);
  });

  it('5: solo lectura y «Ver como» bloquean toda escritura, salvo descongelar y gestionar usuarios', async () => {
    const id = await alta();
    const nota = (await cmd(ADMIN, 'apih_nota_guardar', { p_datos: { ini: id, texto: 'interna', tipo: 'interna' } })).id;
    const ataques: [string, any][] = [['apih_nota_estado', { p_id: nota, p_estado: 'Abordado' }], ['apih_nota_visto', { p_ids: [nota], p_visto: true }], ['apih_nota_eliminar', { p_id: nota }], ['apih_eliminar_iniciativa', { p_id: id }]];
    const bloqueado = async () => { const antes = foto(); for (const [n, a] of ataques) await expect(cmd(ADMIN, n, a), n).rejects.toMatchObject({ code: '42501' }); expect(foto()).toBe(antes); };
    await cmd(ADMIN, 'apih_ver_como', { p_email: PMO });
    await bloqueado();
    await cmd(ADMIN, 'apih_ver_como', { p_email: '' });
    await congelar(true);
    await bloqueado();
    await cmd(ADMIN, 'apih_guardar_usuario', { p_email: ED_OP, p_datos: { cargo: 'Jefatura' } });
    await cmd(ADMIN, 'apih_desactivar_usuario', { p_email: ED_OP });
    await congelar(false);
    await cmd(ADMIN, 'apih_nota_eliminar', { p_id: nota });
    expect(m.fila('APIH_Notas', nota)).toBeUndefined();
  });

  it('6: solo se comenta en iniciativas que la persona ve', async () => {
    const id = await alta(), antes = foto();
    await expect(cmd(ED_OP, 'apih_nota_guardar', { p_datos: { ini: id, texto: 'ajeno' } })).rejects.toThrow(/no existe/);
    await expect(cmd(PMO, 'apih_nota_guardar', { p_datos: { ini: id, texto: 'ajeno', tipo: 'interna' } })).rejects.toThrow(/no existe/);
    await expect(cmd(ED_OP, 'apih_comentar', { p_ini: id, p_texto: 'ajeno' })).rejects.toThrow(/sin permiso/);
    expect(foto()).toBe(antes);
    const com = (await cmd(PMO, 'apih_guardar_comite', { p_datos: { nombre: 'C', fecha: '2026-11-05' } })).id;
    await expect(cmd(PMO, 'apih_comite_agregar', { p_id: com, p_col: 'temas', p_item: { t: 'x', ini: id } })).rejects.toThrow(/no existe/);
    await cmd(ED_TI, 'apih_nota_guardar', { p_datos: { ini: id, texto: 'propio' } });
  });

  it('11: congelar la línea base no devuelve montos a quien no los ve', async () => {
    const id = await alta('TI', { presupuesto: 987654, inicioPlan: '2026-10-01', finPlan: '2026-12-20' });
    const r = await cmd(ED_TI, 'apih_congelar_base', { p_id: id });
    expect(r).not.toHaveProperty('pres');
    expect(JSON.stringify(r)).not.toContain('987654');
    expect(m.fila('APIH_Proyectos', id).base.pres).toBe(987654);
    expect((await cmd(ADMIN, 'apih_congelar_base', { p_id: id, p_rebase: true })).pres).toBe(987654);
  });

  it('D3: eliminar o pasar a Transversal exige gobierno', async () => {
    const id = await alta();
    await expect(cmd(ED_TI, 'apih_eliminar_iniciativa', { p_id: id })).rejects.toThrow(/PMO/);
    await expect(cmd(ED_TI, 'apih_guardar_iniciativa', { p_id: id, p_datos: { area: 'Transversal' } })).rejects.toThrow(/PMO/);
    await expect(cmd(ED_TI, 'apih_guardar_iniciativa', { p_id: id, p_datos: { areaArr: ['TI', 'Transversal'] } })).rejects.toThrow(/PMO/);
    await cmd(ADMIN, 'apih_guardar_iniciativa', { p_id: id, p_datos: { area: 'Transversal' } });
    await cmd(ED_TI, 'apih_guardar_iniciativa', { p_id: id, p_datos: { area: 'Transversal', titulo: 'ya era transversal' } });
    await cmd(PMO, 'apih_eliminar_iniciativa', { p_id: id });
    expect(m.fila('APIH_Proyectos', id)).toBeUndefined();
  });

  it('H41: no se elimina una iniciativa con acciones o compromisos de comité abiertos', async () => {
    const id = await alta();
    const com = (await cmd(ADMIN, 'apih_guardar_comite', { p_datos: { nombre: 'Comité PMO', fecha: '2026-11-05' } })).id;
    for (const col of ['acciones', 'compromisos']) {
      const ref = (await cmd(ADMIN, 'apih_comite_agregar', { p_id: com, p_col: col, p_item: { texto: 't', ini: id } })).id;
      await expect(cmd(ADMIN, 'apih_eliminar_iniciativa', { p_id: id })).rejects.toThrow(/Comité PMO/);
      await cmd(ADMIN, 'apih_comite_marcar', { p_id: com, p_col: col, p_ref: ref, p_valor: true });
    }
    await cmd(ADMIN, 'apih_eliminar_iniciativa', { p_id: id });
  });

  it('H47: «pasa a Rojo» avisa al editar la ficha, en la actualización semanal y por reglas, una vez por iniciativa', async () => {
    const id = await alta('TI');
    const rojos = () => m.como(ED_TI, async ctx => (await avisos(ctx, await calculosBase(ctx))).avisos.filter((a: any) => a.tipo === 'ev_rag'));
    const ficha = (rag: string) => cmd(ADMIN, 'apih_guardar_iniciativa', { p_id: id, p_datos: { rag } });
    await ficha('Rojo');
    let a = await rojos();
    expect(a).toHaveLength(1);
    expect(a[0].texto).toContain('RAG Verde → Rojo');
    await ficha('Verde');
    await cmd(ADMIN, 'apih_actualizacion_semanal', { p_id: id, p_datos: { avance: 10, rag: 'Rojo' } });
    a = await rojos();
    expect(a).toHaveLength(1);
    const otra = await alta('TI');
    await m.sembrar([{ lista: 'APIH_Bitacora', id: 'BIT-auto', j: { ini: otra, tipo: 'Cambio', ts: '2026-10-28T10:00', autor: 'Ada Admin', texto: 'RAG Verde → Rojo (sugerido por reglas automáticas)' } }]);
    expect(await rojos()).toHaveLength(2);
  });
});
