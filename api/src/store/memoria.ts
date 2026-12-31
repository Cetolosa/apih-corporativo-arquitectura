import { ApihError } from '../lib/j.js';
import type { Audit, Backend, Cambio, Meta, Perfil, Row, SesionComo, ClaveFila } from './types.js';

export const CLAVES_MONTO = ['presupuesto', 'gastado', 'beneficio', 'ahorroReal', 'monto', 'costo', 'pNue', 'pAnt'];

/** Almacén en memoria: se usa en las pruebas y en el modo demo local (sin base de datos). */
export class MemoriaBackend implements Backend {
  rows = new Map<string, Row>();
  perfiles = new Map<string, Perfil>();
  sesiones = new Map<string, SesionComo>();
  auditoria: Audit[] = [];
  meta: Meta = { claves_monto: [...CLAVES_MONTO], campos: {}, dominios: [] };
  private cola: Promise<unknown> = Promise.resolve();
  private nAud = 0;
  private operaciones = new Set<string>();
  private k = (l: string, i: string) => l + '\u0001' + i;

  async loadList(lista: string): Promise<Row[]> { return [...this.rows.values()].filter(r => r.lista === lista).map(r => ({ ...r })); }
  async claves(lista: string): Promise<ClaveFila[]> { return [...this.rows.values()].filter(r => r.lista === lista).map(({ id, area, propietario }) => ({ lista, id, area, propietario })); }
  async loadRow(lista: string, id: string): Promise<Row | null> { const r = this.rows.get(this.k(lista, id)); return r ? { ...r } : null; }
  async loadAll(): Promise<Row[]> { return [...this.rows.values()].map(r => ({ ...r })); }
  async loadPerfiles(): Promise<Perfil[]> { return [...this.perfiles.values()].map(p => ({ ...p, areas: [...p.areas], proyectos: [...p.proyectos] })); }
  async loadSesion(admin: string): Promise<SesionComo | null> { return this.sesiones.get(admin) ?? null; }
  async loadMeta(): Promise<Meta> { return JSON.parse(JSON.stringify(this.meta)); }
  async loadAuditoria(limit: number): Promise<Audit[]> { return this.auditoria.slice(-limit).reverse().map(a => ({ ...a })); }
  async marca(): Promise<number> { return this.auditoria.reduce((m, a) => Math.max(m, a.n ?? 0), 0); }
  async auditoriaDesde(desde: number, max: number): Promise<Audit[]> { return this.auditoria.filter(a => (a.n ?? 0) > desde).slice(0, max).map(a => ({ ...a })); }
  async ping(): Promise<boolean> { return true; }
  async yaAplicada(email: string, op: string): Promise<boolean> { return this.operaciones.has(this.k(email, op)); }

  async commit(cs: Cambio[]): Promise<void> {
    // como la clave primaria de la base: un alta nunca sobrescribe (se revisa antes de aplicar nada)
    const hay = new Map<string, boolean>();
    for (const c of cs) {
      if (c.t === 'del') hay.set(this.k(c.lista, c.id), false);
      if (c.t !== 'put') continue;
      const k = this.k(c.row.lista, c.row.id);
      if (c.nuevo && (hay.get(k) ?? this.rows.has(k))) throw new ApihError(`el id «${c.row.id}» ya existe`, '23505');
      hay.set(k, true);
    }
    for (const c of cs) {
      switch (c.t) {
        case 'put': this.rows.set(this.k(c.row.lista, c.row.id), { ...c.row }); break;
        case 'del': this.rows.delete(this.k(c.lista, c.id)); break;
        case 'perfil': this.perfiles.set(c.perfil.email, { ...c.perfil, areas: [...c.perfil.areas], proyectos: [...c.perfil.proyectos] }); break;
        case 'sesion': if (c.como) this.sesiones.set(c.admin, { admin: c.admin, como: c.como, hasta: c.hasta! }); else this.sesiones.delete(c.admin); break;
        case 'audit': this.auditoria.push({ ...c.entry, n: ++this.nAud }); break;
        case 'audit_campos': {
          for (let i = this.auditoria.length - 1; i >= 0; i--) {
            const a = this.auditoria[i];
            if (a.lista === c.lista && a.id_registro === c.id && a.accion === 'update') { a.campos = c.campos; break; }
          }
          break;
        }
        case 'meta_claves': this.meta.claves_monto = [...c.claves]; break;
        case 'meta_dominios': this.meta.dominios = [...c.dominios]; break;
        case 'operacion': this.operaciones.add(this.k(c.email, c.op)); break;
      }
    }
  }
  exclusivo<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.cola.then(fn, fn);
    this.cola = p.catch(() => undefined);
    return p;
  }
}
