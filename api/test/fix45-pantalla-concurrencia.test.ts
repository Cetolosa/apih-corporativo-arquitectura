/* Edición concurrente, segunda parte: ajustes por versión, usuarios, hoja de ruta, consumo, fechas de fases y carga; y el transporte de la pantalla.
   El riesgo que más se prueba es el conflicto falso: guardar seguido, repetir un envío o guardar lo que ya está no puede bloquear. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Mundo, ADMIN, ED_TI, ED_OP } from './helpers.js';
import { COMANDOS } from '../src/commands/index.js';

vi.mock('../../web/js/01-nucleo.js', () => ({ APIH_CONFIG: {}, St: {}, _nrm: (x: unknown) => String(x ?? '').toLowerCase(), esAdminReal: () => false }));   // el transporte solo necesita esto; el núcleo real pide un navegador

let m: Mundo, id: string;
const cmd = (email: string, n: string, a: any = {}): Promise<any> => m.como(email, ctx => COMANDOS[n].run(ctx, a));
const prj = (): any => m.fila('APIH_Proyectos', id);
const conflicto = { code: '40001' };

beforeEach(async () => {
  m = new Mundo();
  id = (await cmd(ADMIN, 'apih_guardar_iniciativa', { p_tipo: 'Proyecto', p_datos: { titulo: 'Base', lider: 'Eva TI', area: 'TI', motivoAlta: 'x', inicioPlan: '2026-10-01', finPlan: '2027-03-31' } })).id;
});

describe('ajustes compartidos por versión de la fila', () => {
  const guardar = (q: string, k: string, v: any, ver?: string) => cmd(q, 'apih_guardar_ajuste', { p_clave: k, p_valor: v, ...(ver === undefined ? {} : { p_version: ver }) });
  it.each([['cfg', { umbralCritico: 9 }, { umbralCritico: 10 }, { umbralCritico: 11 }], ['eventos', [1], [2], [3]], ['pres', [1], [2], [3]], ['ptpl', [1], [2], [3]], ['ptema', { a: 1 }, { a: 2 }, { a: 3 }]])('%s: guardados encadenados pasan y el atrasado de otra persona da conflicto', async (k, a, b, c) => {
    const v1 = (await guardar(ADMIN, k, a, '')).version;
    const v2 = (await guardar(ADMIN, k, b, v1)).version;
    expect(v2).not.toBe(v1);
    m.backend.perfiles.get(ED_TI)!.gobierna = true;
    await expect(guardar(ED_TI, k, c, v1)).rejects.toMatchObject(conflicto);
    await expect(guardar(ED_TI, k, c, '')).rejects.toMatchObject(conflicto);   // creyó que no existía
    expect(await guardar(ED_TI, k, b, v1)).toEqual({ clave: k, version: v2 });   // lo que ya está (p. ej. un reintento) no es conflicto
    await guardar(ED_TI, k, c, v2);
  });
  it('sin versión no se reemplaza lo que ya existe (regla 5: la segunda no sobrescribe)', async () => {
    await guardar(ADMIN, 'eventos', [1]);
    await expect(guardar(ADMIN, 'eventos', [2])).rejects.toMatchObject(conflicto);
    await guardar(ADMIN, 'eventos', [1]);   // lo mismo que hay no es un cambio
  });
  it('lo que reescribe el servidor (renombrar fase) cambia la versión: la pantalla atrasada no lo deshace', async () => {
    const metodo = { fasesProp: ['Recepción', 'Aprobación'], fasesPrj: ['Planificación', 'Piloto', 'Cierre'], tipos: [] };
    const v1 = (await guardar(ADMIN, 'cfg', { metodo }, '')).version;
    await cmd(ADMIN, 'apih_fase_cascada', { p_accion: 'renombrar', p_de: 'Piloto', p_a: 'Marcha' });
    await expect(guardar(ADMIN, 'cfg', { metodo, tolDesv: 3 }, v1)).rejects.toMatchObject(conflicto);
  });
});

describe('usuarios', () => {
  const lista = async (email: string) => (await cmd(ADMIN, 'apih_usuarios')).find((u: any) => u.email === email);
  const antesDe = (u: any) => ({ nombre: u.nombre, cargo: u.cargo, appRol: u.appRol, areas: u.areas, proyectos: u.proyectos, veTodo: u.veTodo, veMontos: u.veMontos, gobierna: u.gobierna, activo: u.activo, pendiente: u.pendiente });
  const guardar = (email: string, o: any, antes: any) => cmd(ADMIN, 'apih_guardar_usuario', { p_email: email, p_datos: { ...antes, ...o, activo: true }, p_antes: antes });
  it('el segundo guardado no sobrescribe; repetirlo o seguir desde la lista nueva sí pasa', async () => {
    const a = antesDe(await lista(ED_OP));
    await guardar(ED_OP, { cargo: 'Jefa' }, a);
    await guardar(ED_OP, { cargo: 'Jefa' }, a);   // mismo resultado
    await expect(guardar(ED_OP, { cargo: 'Otra' }, a)).rejects.toMatchObject(conflicto);
    await expect(guardar(ED_OP, { veMontos: true }, a)).rejects.toMatchObject(conflicto);   // el formulario manda todo: pisaría el cargo
    await guardar(ED_OP, { veMontos: true }, antesDe(await lista(ED_OP)));
    expect(m.backend.perfiles.get(ED_OP)!).toMatchObject({ cargo: 'Jefa', ve_montos: true });
  });
  it('una solicitud rechazada por otra persona no se activa encima', async () => {
    await cmd('nuevo@apih.cl', 'apih_solicitar_acceso', { p_nombre: 'Nuevo' });
    const a = antesDe(await lista('nuevo@apih.cl'));
    await cmd(ADMIN, 'apih_desactivar_usuario', { p_email: 'nuevo@apih.cl' });
    await expect(guardar('nuevo@apih.cl', { appRol: 'Invitado' }, a)).rejects.toMatchObject(conflicto);
  });
});

describe('hoja de ruta, consumo, fechas de fases y carga', () => {
  it('hoja de ruta: texto y marca', async () => {
    const hr = (q: string, p_datos: any, p_antes: any) => cmd(q, 'apih_hoja_ruta_guardar', { p_id: id, p_datos, p_antes });
    await hr(ADMIN, { final: { foco: 'uno' } }, { final: { foco: '' } });
    await hr(ADMIN, { final: { foco: 'dos' } }, { final: { foco: 'uno' } });
    await expect(hr(ED_TI, { final: { foco: 'tres' } }, { final: { foco: '' } })).rejects.toMatchObject(conflicto);
    await hr(ED_TI, { final: { foco: ' dos ', avance: '1' } }, { final: { foco: '', avance: '' } });   // ya está igual
    const barras = [{ t: 'P', de: '2026-12', a: '2027-01', e: 'actual' }];
    await hr(ADMIN, { final: { barras } }, { final: { barras: [] } });
    await hr(ADMIN, { final: { barras: [] } }, { final: { barras: barras.map(b => ({ e: b.e, a: b.a, de: b.de, t: b.t })) } });   // otro orden de claves
    await hr(ADMIN, { generado: { foco: 'gen' } }, undefined);
    await expect(hr(ADMIN, { usar: ['foco'] }, { final: { foco: 'viejo' } })).rejects.toMatchObject(conflicto);
    await hr(ADMIN, { usar: ['foco'] }, { final: { foco: 'dos' } });
    await hr(ADMIN, { prioritaria: true }, { prioritaria: false });
    await hr(ADMIN, { atencion: 'Urgencia actual' }, { atencion: '' });
    await expect(hr(ADMIN, { atencion: 'En seguimiento prioritario' }, { atencion: '' })).rejects.toMatchObject(conflicto);
    expect(prj()).toMatchObject({ prioritaria: true, atencion: 'Urgencia actual' });
  });
  it('consumo', async () => {
    const g = (p_gastado: number, antes: number) => cmd(ADMIN, 'apih_registrar_consumo', { p_id: id, p_gastado, p_antes: { gastado: antes } });
    await g(10, 0); await g(20, 10); await g(20, 10);
    await expect(g(30, 10)).rejects.toMatchObject(conflicto);
    expect(prj().gastado).toBe(20);
  });
  it('fechas de las fases', async () => {
    const ver = () => ({ fasesFechas: prj().fasesFechas ?? null, inicioPlan: prj().inicioPlan, finPlan: prj().finPlan });
    const a0 = ver();
    await cmd(ADMIN, 'apih_fases_fechas', { p_id: id, p_ff: null });
    const a1 = ver(), ff = (fin: string) => ({ ...a1.fasesFechas, Cierre: { ...a1.fasesFechas.Cierre, fin } });
    const g = (fin: string, p_antes: any) => cmd(ADMIN, 'apih_fases_fechas', { p_id: id, p_ff: ff(fin), p_antes });
    await g('2027-04-10', a1);
    await g('2027-04-10', a1);   // reintento
    await expect(g('2027-04-20', a1)).rejects.toMatchObject(conflicto);
    await expect(g('2027-04-20', a0)).rejects.toMatchObject(conflicto);
    await g('2027-04-20', ver());
  });
  it('carga: la fila que otra persona cambió se omite e informa; las demás entran', async () => {
    const h = async (nombre: string) => (await cmd(ADMIN, 'apih_guardar_hito', { p_datos: { ini: id, nombre, fecha: '2026-11-01' } })).id;
    const [a, b] = [await h('A'), await h('B')];
    await cmd(ADMIN, 'apih_guardar_hito', { p_id: a, p_datos: { fecha: '2026-11-05' } });
    const fila = (x: string) => ({ k: 'hito', id: x, datos: { fecha: '2026-12-01' }, antes: { fecha: '2026-11-01' } });
    const r = await cmd(ADMIN, 'apih_cargar_lote', { p_items: [fila(a), fila(b)] });
    expect(r.ok).toBe(1);
    expect(r.errores[0]).toMatch(/otra persona cambió «fecha»/);
    expect([m.fila('APIH_Hitos', a).fecha, m.fila('APIH_Hitos', b).fecha]).toEqual(['2026-11-05', '2026-12-01']);
  });
});

/* El transporte de la pantalla (web/js/01t-transporte.js) contra los comandos reales */
describe('pantalla: la versión viaja con los datos leídos', () => {
  let perder = false;
  async function pantalla(email: string) {
    const ruta = '../../web/js/', datos = await import(/* @vite-ignore */ ruta + '01t-transporte.js');
    datos.usarDatos({ ESQUEMA: {}, DATOS_COL: { n: 'DatosJSON' } });
    const s = new datos.ApiService({ settingsList: 'APIH_Config' });
    s.listItems = async () => [...m.backend.rows.values()].filter(r => r.lista === 'APIH_Config').map(r => { (s.ver ??= {})['settings:' + r.id] = r.actualizado; return { spid: r.id, f: { Title: r.id, DatosJSON: r.datos.slice(3) } }; });
    s.rpc = async (n: string, a: any) => {
      let r: any;
      try { r = await cmd(email, n, a); } catch (e: any) { throw Object.assign(new Error(e.message), { status: e.status }); }
      if (perder) { perder = false; throw Object.assign(new Error('corte'), { incierto: true }); }
      return r;
    };
    return s;
  }
  it('dos personas: guardados seguidos, corte sin respuesta y conflicto', async () => {
    const ada = await pantalla(ADMIN);
    const va = (await ada.getSettings())._ver;
    await ada.saveSetting('eventos', [1], va);
    await ada.saveSetting('eventos', [2], va);
    perder = true;
    await expect(ada.saveSetting('eventos', [3], va)).rejects.toThrow('corte');
    await ada.saveSetting('eventos', [3, 4], va);   // el anterior sí entró: no es conflicto
    const eva = await pantalla(ED_TI), ve = (await eva.getSettings())._ver;
    await ada.saveSetting('eventos', [5], va);
    await expect(eva.saveSetting('eventos', [6], ve)).rejects.toMatchObject({ status: 409 });
    await eva.saveSetting('eventos', [6], (await eva.getSettings())._ver);
    expect(m.fila('APIH_Config', 'eventos')).toEqual([6]);
  });
  it('corte y otra persona escribe entremedio: sigue siendo conflicto', async () => {
    const ada = await pantalla(ADMIN), va = (await ada.getSettings())._ver;
    perder = true;
    await expect(ada.saveSetting('pres', [1], va)).rejects.toThrow('corte');
    await cmd(ED_TI, 'apih_guardar_ajuste', { p_clave: 'pres', p_valor: ['de Eva'], p_version: (await (await pantalla(ED_TI)).getSettings())._ver.pres });
    await expect(ada.saveSetting('pres', [2], va)).rejects.toMatchObject({ status: 409 });
  });
});
