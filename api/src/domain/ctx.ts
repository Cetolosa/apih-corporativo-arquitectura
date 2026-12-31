import { ApihError, T, isArr, isObj, jtype, num, type Obj, deny, err, txt } from '../lib/j.js';
import { dia, hoyChile, ISO, iso } from '../lib/fecha.js';
import type { Perfil, Row, ClaveFila } from '../store/types.js';
import type { UnitOfWork } from '../store/uow.js';

export interface Principal {
  /** correo del token (lowercase); null/'' = sin sesión */
  email: string | null;
  /** llamada interna del servidor (migraciones, tareas): equivale a service_role */
  service?: boolean;
  nombre?: string | null;
}

const cacheJ = new WeakMap<Row, any>();
/** Contenido de una fila: objeto JSON o null si la fila no es un objeto (configuración puede ser lista o texto) */
export function jd(r: Row | null | undefined): Obj | null {
  if (!r) return null;
  if (cacheJ.has(r)) return cacheJ.get(r);
  let v: any = null;
  if (r.datos.startsWith('p1.') && r.datos.charAt(3) === '{') { try { v = JSON.parse(r.datos.slice(3)); } catch { v = null; } }
  cacheJ.set(r, v);
  return v;
}
/** Contenido de la fila sin importar si es objeto, lista o valor; undefined si no se puede leer */
export function jraw(r: Row | null | undefined): any {
  if (!r) return undefined;
  try { return JSON.parse(r.datos.slice(3)); } catch { return undefined; }
}
/** alcance de lo que apunta a una iniciativa inexistente: solo Administra, Responsable y «ve todo» */
export const HUERFANO = '@__huerfano';
export const areas = (a: string | null | undefined): string[] => (a ?? '').split(',').map(x => x.trim()).filter(x => x !== '');
export const tok = (p: string[]): string[] => p.map(x => '@' + x);
export const areaVis = (a: string | null | undefined): string | null => { const r = areas(a).filter(x => !x.startsWith('@')).join(','); return r === '' ? null : r; };
const inter = (a: string[], b: string[]): boolean => a.some(x => b.includes(x));
export const restringido = (p: Perfil): boolean => p.rol !== 'admin' && p.proyectos.length > 0;

/** Contexto de una solicitud: identidad, permisos y configuración, siempre sobre la misma unidad de trabajo. */
export class Ctx {
  /** equivale a set_config('apih.interno','on'): las escrituras las valida el comando, no la política de filas */
  interno = false;
  derivado = false;
  /** alcance que conserva la anotación de una iniciativa que se está eliminando */
  areaFija: string | null = null;
  private _acting: string | undefined;
  private _perfil: Perfil | null | undefined;
  private _cfg: { gen: number; v: Obj } | undefined;
  private gen = 0;
  constructor(readonly uow: UnitOfWork, readonly principal: Principal) {}

  get real(): string { return (this.principal.email ?? '').trim().toLowerCase(); }
  /** `auth.jwt() is null` o rol de servicio */
  get servicio(): boolean { return !!this.principal.service || !this.principal.email; }
  get hoyReal(): string { return hoyChile(this.uow.now()); }

  /** apih_email(): el correo efectivo (con «Ver como» vigente si la persona es admin) */
  async email(): Promise<string> {
    if (this._acting !== undefined) return this._acting;
    let e = this.real;
    if (e) {
      const s = await this.uow.sesion(e), a = await this.uow.perfil(e);
      if (s && a && a.rol === 'admin' && a.activo && new Date(s.hasta).getTime() > this.uow.now().getTime()) e = s.como;
    }
    return (this._acting = e);
  }
  resetIdentidad(): void { this._acting = undefined; this._perfil = undefined; }
  async impersonando(): Promise<boolean> { return (await this.email()) !== this.real; }
  /** perfil activo de la persona efectiva */
  async perfil(): Promise<Perfil | null> {
    if (this._perfil !== undefined) return this._perfil;
    const p = await this.uow.perfil(await this.email());
    return (this._perfil = p && p.activo ? p : null);
  }
  async rol(): Promise<string | null> { return (await this.perfil())?.rol ?? null; }
  async gobierna(): Promise<boolean> { const p = await this.perfil(); return !!p && (p.rol === 'admin' || p.app_rol === 'Responsable' || p.gobierna); }
  async veMontos(): Promise<boolean> { const p = await this.perfil(); return !!p && (p.rol === 'admin' || p.ve_montos); }
  async congelado(): Promise<boolean> { return T(await this.cfg(), 'readOnly') === 'true'; }
  /** Modo solo lectura («Ver como» o congelado): no se escribe ninguna fila. Única excepción: Administra guarda la configuración (para descongelar). Los usuarios se gestionan en perfiles, no en filas. */
  async exigirEscritura(lista: string, id: string): Promise<void> {
    if (this.servicio) return;
    if (await this.impersonando()) deny('en «Ver como» no se guardan cambios');
    if ((await this.congelado()) && !(lista === 'APIH_Config' && (id === 'cfg' || id.startsWith('cfg#')) && (await this.rol()) === 'admin')) deny('el modo solo lectura no permite cambios');
  }
  async soloLectura(): Promise<boolean> {
    if ((await this.impersonando()) || (await this.congelado())) return true;
    const p = await this.perfil();
    return p ? p.rol === 'lector' : true;
  }

  /* ---- configuración ---- */
  invalidarCfg(): void { this.gen++; }
  /** apih_cfg(): la configuración vigente (si está partida en trozos, se arma) */
  async cfg(): Promise<Obj> {
    if (this._cfg && this._cfg.gen === this.gen) return this._cfg.v;
    const r = await this.uow.row('APIH_Config', 'cfg');
    let v: Obj = {};
    if (r) {
      const j = jraw(r);
      if (j === undefined || j === null) v = {};
      else if (isObj(j) && Object.prototype.hasOwnProperty.call(j, '__chunks')) {
        const trozos = (await this.uow.rows('APIH_Config')).filter(x => /^cfg#[0-9]+$/.test(x.id)).sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4)));
        try { v = JSON.parse(trozos.map(x => x.datos.slice(3)).join('')) ?? {}; } catch { v = {}; }
      } else v = isObj(j) ? j : {};
    }
    this._cfg = { gen: this.gen, v };
    return v;
  }
  /** apih_hoy(): la fecha de trabajo (cfg.hoyFija permite fijarla en pruebas) */
  async hoy(): Promise<string> {
    const f = T(await this.cfg(), 'hoyFija');
    return f && ISO.test(f) ? f : this.hoyReal;
  }
  async cfgNum(k: string): Promise<number> {
    const c = await this.cfg(), v = c[k];
    if (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))) return num(c, k);
    return CFG_DEF[k] ?? 0;
  }
  /** apih_umbral: umbral de la organización o el de quien lidera la iniciativa (si no están fijados) */
  async umbral(ini: Obj, k: string): Promise<number> {
    const cfg = await this.cfg(), org = await this.cfgNum(k);
    const fijo = T(objOf(cfg.fijos), k) ?? '';
    if (!['', '0', 'false'].includes(fijo)) return org;
    const lider = T(ini, 'lider') ?? '';
    if (lider === '') return org;
    const per = (await this.uow.perfiles()).find(p => p.nombre != null && p.nombre.trim().toLowerCase() === lider.trim().toLowerCase());
    if (!per) return org;
    const rc = await this.uow.row('APIH_Config', 'cfgU:' + per.email), c = jd(rc);
    const v = c ? objOf(objOf(c.v).cfg)[k] : undefined;
    return typeof v === 'number' ? v : org;
  }
  async fases(prop: boolean): Promise<string[]> {
    const m = objOf((await this.cfg()).metodo);
    const v = prop ? m.fasesProp : m.fasesPrj;
    if (isArr(v)) return v.map(x => String(x));
    return prop ? ['Recepción', 'Evaluación', 'Caso de Negocio', 'Aprobación'] : ['Planificación', 'Ejecución', 'Transición', 'Cierre'];
  }

  /* ---- autorización por área (apih_ve_area / apih_edita_area / apih_escribe) ---- */
  async veArea(a: string | null): Promise<boolean> {
    const p = await this.perfil();
    if (!p) return false;
    if (p.rol === 'admin') return true;
    const ar = areas(a);
    if (restringido(p)) return inter(ar, tok(p.proyectos)) || !ar.some(x => x.startsWith('@'));
    if (ar.includes(HUERFANO)) return p.app_rol === 'Responsable' || p.ve_todo;
    return p.app_rol === 'Responsable' || p.ve_todo || areas(areaVis(a)).length === 0 || ar.includes('Transversal') || inter(ar, p.areas);
  }
  async editaArea(a: string | null): Promise<boolean> {
    const p = await this.perfil();
    if (!p) return false;
    if ((await this.impersonando()) || (await this.congelado())) return false;
    if (p.rol === 'admin') return true;
    if (p.rol === 'lector') return false;
    const ar = areas(a);
    if (ar.includes(HUERFANO)) return false;
    if (restringido(p)) return inter(ar, tok(p.proyectos));
    return areas(areaVis(a)).length === 0 || ar.includes('Transversal') || inter(ar, p.areas);
  }
  async escribe(lista: string, id: string, area: string | null): Promise<boolean> {
    const p = await this.perfil();
    if (!p) return false;
    if (await this.impersonando()) return false;
    if ((await this.congelado()) && !(p.rol === 'admin' && lista === 'APIH_Config' && id === 'cfg')) return false;
    if (p.rol === 'admin') return true;
    if (lista === 'APIH_Roles' || lista === 'APIH_Claves') return false;
    if (lista === 'APIH_Config' && id.startsWith('cfgU:')) return id === 'cfgU:' + p.email;
    if (lista === 'APIH_Config' && (id === 'cfg' || id === 'ptema' || id.startsWith('cfg#') || id.startsWith('ptema#'))) return p.rol === 'editor' && (await this.gobierna());
    if (lista === 'APIH_Config') return p.rol === 'editor';
    if (lista === 'APIH_Comites') return p.rol === 'editor' && (await this.gobierna());
    const ar = areas(area);
    if (ar.includes(HUERFANO)) return false;
    if (p.rol === 'editor' && restringido(p)) return inter(ar, tok(p.proyectos)) || !ar.some(x => x.startsWith('@'));
    if (p.rol === 'editor') return areas(areaVis(area)).length === 0 || ar.includes('Transversal') || inter(ar, p.areas);
    return false;
  }
  async esDueno(lista: string, id: string, prop: string | null): Promise<boolean> {
    if (!(lista === 'APIH_Config' && id.startsWith('psnap:'))) return true;
    return (await this.rol()) === 'admin' || prop === (await this.email());
  }
  async leeConfig(lista: string, id: string): Promise<boolean> {
    if (!(lista === 'APIH_Config' && id.startsWith('cfgU:'))) return true;
    return (await this.rol()) === 'admin' || id === 'cfgU:' + (await this.email());
  }
  /** Política reg_leer: la fila es visible para la persona */
  async ve(r: ClaveFila): Promise<boolean> {
    return (await this.rol()) !== null && (await this.veArea(r.area)) && r.lista !== 'APIH_Claves' && (await this.leeConfig(r.lista, r.id)) && (await this.esDueno(r.lista, r.id, r.propietario));
  }

  /** apih_area_de: el área (con ficha «@id» para las iniciativas) que gobierna la visibilidad de un registro */
  async areaDe(lista: string, j: Obj): Promise<string | null> {
    if (lista === 'APIH_Proyectos' || lista === 'APIH_Propuestas') {
      let a = areaVis(txtNull(j, 'area'));
      const id = txtNull(j, 'id');
      if (id) a = (a ? a + ',' : '') + '@' + id;
      return a;
    }
    if (['APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Compromisos', 'APIH_Cambios', 'APIH_Documentos', 'APIH_Notas', 'APIH_Bitacora'].includes(lista) && txtNull(j, 'ini')) {
      const ini = txtNull(j, 'ini')!;
      const r = (await this.uow.row('APIH_Proyectos', ini)) ?? (await this.uow.row('APIH_Propuestas', ini));
      // iniciativa inexistente: nunca es «común»
      return r ? r.area : this.areaFija || HUERFANO;
    }
    return null;
  }
  /** apih_ini: fila de proyecto o propuesta */
  async ini(id: string): Promise<Row | null> {
    return (await this.uow.row('APIH_Proyectos', id)) ?? (await this.uow.row('APIH_Propuestas', id));
  }
  /** apih_puede_ini */
  async puedeIni(id: string | null | undefined, campo = 'ini'): Promise<Row> {
    if ((await this.rol()) === null) deny('sin perfil');
    if (txt({ x: id }, 'x') === null) err('elige la iniciativa', campo);
    const ir = await this.ini(id!);
    if (!ir) err('la iniciativa ' + id + ' no existe', campo);
    if (!(await this.editaArea(ir!.area))) deny('sin permiso sobre el área de la iniciativa', campo);
    return ir!;
  }
}
const txtNull = (j: Obj, k: string): string | null => { const s = T(j, k); return s === null || s === '' ? null : s; };
export const objOf = (v: any): Obj => (isObj(v) ? v : {});
/** Valores por defecto de los parámetros de negocio: ÚNICA fuente (el servidor los usa y la SPA los lee con apih_defaults) */
export const CFG_DEF: Record<string, number> = { umbralCritico: 15, tolDesv: 7, diasSinUpdate: 14, decMaxDias: 30, decEscalaDias: 7, descMax: 500, propDiasAmb: 30, propDiasRojo: 60, capacidadMax: 5, cieloMeta: 80 };
export { jtype, ApihError, dia, iso };
