import type { Audit, Backend, Cambio, Meta, Perfil, Row, SesionComo } from './types.js';

export interface Clock { now(): Date }
export const relojReal: Clock = { now: () => new Date() };

let ultimo = 0;
/** Marca de tiempo estrictamente creciente (clock_timestamp()): es la versión de cada fila */
export function marcaTiempo(c: Clock): string {
  let t = c.now().getTime();
  if (t <= ultimo) t = ultimo + 1;
  ultimo = t;
  return new Date(t).toISOString();
}

/** Unidad de trabajo: una transacción de aplicación. Lee del almacén bajo demanda, acumula los cambios y los confirma juntos (o ninguno). */
export class UnitOfWork {
  private listas = new Map<string, Map<string, Row>>();
  private todoCargado = false;
  private _perfiles: Map<string, Perfil> | null = null;
  private _meta: Meta | null = null;
  private sesiones = new Map<string, SesionComo | null>();
  private cambios: Cambio[] = [];
  private auditPend: Audit[] = [];
  private undo: (() => void)[] = [];
  constructor(readonly backend: Backend, readonly clock: Clock) {}

  ts(): string { return marcaTiempo(this.clock); }
  now(): Date { return this.clock.now(); }

  /* ---- registros ---- */
  private async lista(l: string): Promise<Map<string, Row>> {
    let m = this.listas.get(l);
    if (!m) { m = new Map((await this.backend.loadList(l)).map(r => [r.id, r])); this.listas.set(l, m); }
    return m;
  }
  async row(l: string, id: string): Promise<Row | null> {
    const m = this.listas.get(l);
    if (m) return m.get(id) ?? null;
    if (this.todoCargado) return null;
    const r = await this.backend.loadRow(l, id);
    return r;
  }
  /** Filas de una lista ordenadas por id */
  async rows(l: string): Promise<Row[]> {
    const m = await this.lista(l);
    return [...m.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  async rowsDe(ls: string[]): Promise<Row[]> {
    const out: Row[] = [];
    for (const l of ls) out.push(...(await this.rows(l)));
    return out;
  }
  async todas(): Promise<Row[]> {
    if (!this.todoCargado) {
      const todas = await this.backend.loadAll();
      for (const r of todas) { let m = this.listas.get(r.lista); if (!m) { m = new Map(); this.listas.set(r.lista, m); } if (!m.has(r.id)) m.set(r.id, r); }
      this.todoCargado = true;
    }
    return [...this.listas.values()].flatMap(m => [...m.values()]);
  }
  async put(row: Row, nuevo: boolean): Promise<void> {
    const m = await this.lista(row.lista);
    const prev = m.get(row.id);
    this.undo.push(() => { if (prev) m.set(row.id, prev); else m.delete(row.id); });
    m.set(row.id, row);
    this.cambios.push({ t: 'put', row, nuevo });
  }
  async del(l: string, id: string): Promise<void> {
    const m = await this.lista(l);
    const prev = m.get(id);
    this.undo.push(() => { if (prev) m.set(id, prev); });
    m.delete(id);
    this.cambios.push({ t: 'del', lista: l, id });
  }

  /* ---- perfiles ---- */
  private async perf(): Promise<Map<string, Perfil>> {
    if (!this._perfiles) this._perfiles = new Map((await this.backend.loadPerfiles()).map(p => [p.email, p]));
    return this._perfiles;
  }
  async perfil(email: string): Promise<Perfil | null> { return (await this.perf()).get(email) ?? null; }
  async perfiles(): Promise<Perfil[]> { return [...(await this.perf()).values()]; }
  async putPerfil(p: Perfil): Promise<void> { (await this.perf()).set(p.email, p); this.cambios.push({ t: 'perfil', perfil: p }); }

  /* ---- sesión «Ver como» ---- */
  async sesion(admin: string): Promise<SesionComo | null> {
    if (!this.sesiones.has(admin)) this.sesiones.set(admin, await this.backend.loadSesion(admin));
    return this.sesiones.get(admin) ?? null;
  }
  setSesion(admin: string, como: string | null, hasta?: string): void {
    this.sesiones.set(admin, como ? { admin, como, hasta: hasta! } : null);
    this.cambios.push({ t: 'sesion', admin, como, hasta });
  }

  /* ---- metadatos ---- */
  async meta(): Promise<Meta> { return (this._meta ??= await this.backend.loadMeta()); }
  setClaves(claves: string[]): void { this._meta = { ...(this._meta!), claves_monto: claves }; this.cambios.push({ t: 'meta_claves', claves }); }
  setDominios(dominios: string[]): void { this._meta = { ...(this._meta!), dominios }; this.cambios.push({ t: 'meta_dominios', dominios }); }

  /* ---- operaciones ya aplicadas: se anotan junto con los cambios ---- */
  operacion(email: string, op: string): void { this.cambios.push({ t: 'operacion', email, op }); }

  /* ---- auditoría ---- */
  audit(e: Omit<Audit, 'ts' | 'campos' | 'toco_montos'> & { toco_montos?: boolean; campos?: string[] | null }): Audit {
    const a: Audit = { ts: this.ts(), campos: null, toco_montos: false, ...e } as Audit;
    this.auditPend.push(a);
    this.cambios.push({ t: 'audit', entry: a });
    return a;
  }
  /** apih_aud_campos: marca los campos cambiados en la última fila de auditoría `update` del registro */
  auditCampos(lista: string, id: string, campos: string[]): void {
    for (let i = this.auditPend.length - 1; i >= 0; i--) {
      const a = this.auditPend[i];
      if (a.lista === lista && a.id_registro === id && a.accion === 'update') { a.campos = campos; return; }
    }
    this.cambios.push({ t: 'audit_campos', lista, id, campos });
  }

  /** Punto de restauración: permite deshacer una operación fallida sin perder las anteriores de la misma solicitud (como un SAVEPOINT) */
  mark(): { u: number; c: number; a: number } { return { u: this.undo.length, c: this.cambios.length, a: this.auditPend.length }; }
  rollback(m: { u: number; c: number; a: number }): void {
    while (this.undo.length > m.u) this.undo.pop()!();
    this.cambios.length = m.c; this.auditPend.length = m.a;
  }

  async commit(): Promise<void> {
    if (!this.cambios.length) return;
    // el último cambio de cada fila es el que queda; el almacén recibe la secuencia completa por si necesita el orden de auditoría
    const c = this.cambios; this.cambios = [];
    await this.backend.commit(c);
  }
  get pendientes(): number { return this.cambios.length; }
}
