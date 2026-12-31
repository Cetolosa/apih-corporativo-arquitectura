import type { Audit, Backend, Cambio, Meta, Perfil, Row, SesionComo, ClaveFila } from './types.js';

export interface Clock { now(): Date }
export const relojReal: Clock = { now: () => new Date() };

const porId = (a: ClaveFila, b: ClaveFila): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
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
  private deBase = new Map<string, Row[] | null>();   // hijas ya pedidas en esta solicitud
  private porIni = new Map<string, Map<string, Row[]>>();   // lista cargada → sus filas por iniciativa (se descarta al escribir en la lista)
  /** cambios sin confirmar por lista (null = borrada): permite escribir una fila sin cargar la lista */
  private parches = new Map<string, Map<string, Row | null>>();
  private _perfiles: Map<string, Perfil> | null = null;
  private _meta: Meta | null = null;
  private sesiones = new Map<string, SesionComo | null>();
  private cambios: Cambio[] = [];
  private auditPend: Audit[] = [];
  private undo: (() => void)[] = [];
  /** datos derivados que se recalculan en la misma transacción del guardado (lo registra domain/resumen.ts) */
  static derivar: ((backend: Backend) => Promise<unknown>) | null = null;
  static derivarTenedores: ((backend: Backend) => Promise<unknown>) | null = null;
  constructor(readonly backend: Backend, readonly clock: Clock) {}

  ts(): string { return marcaTiempo(this.clock); }
  now(): Date { return this.clock.now(); }

  /* ---- registros ---- */
  private aplicar(l: string, m: Map<string, Row>): Map<string, Row> {
    for (const [id, r] of this.parches.get(l) ?? []) { if (r) m.set(id, r); else m.delete(id); }
    return m;
  }
  private async lista(l: string): Promise<Map<string, Row>> {
    let m = this.listas.get(l);
    if (!m) { m = this.aplicar(l, new Map((await this.backend.loadList(l)).map(r => [r.id, r]))); this.listas.set(l, m); }
    return m;
  }
  async row(l: string, id: string): Promise<Row | null> {
    const m = this.listas.get(l);
    if (m) return m.get(id) ?? null;
    const p = this.parches.get(l);
    if (p?.has(id)) return p.get(id)!;
    if (this.todoCargado) return null;
    return this.backend.loadRow(l, id);
  }
  /** Las filas pedidas por código que existan, con una sola consulta y sin cargar la lista */
  async porIds(l: string, ids: string[]): Promise<Row[]> {
    if (!this.listas.has(l) && !this.todoCargado && this.backend.porIds) {
      const p = this.parches.get(l), base = await this.backend.porIds(l, ids.filter(id => !p?.has(id)));
      return [...base, ...ids.map(id => p?.get(id)).filter((r): r is Row => !!r)];
    }
    const out: Row[] = [];
    for (const id of ids) { const r = await this.row(l, id); if (r) out.push(r); }
    return out;
  }
  /** Las filas de una lista sin sus datos, en el mismo orden que `rows`; no carga la lista si el almacén lo permite */
  async claves(l: string): Promise<ClaveFila[]> {
    if (this.listas.has(l) || this.todoCargado || this.parches.has(l) || !this.backend.claves) return this.rows(l);
    return (await this.backend.claves(l)).sort(porId);
  }
  /** Filas de una lista ordenadas por id */
  async rows(l: string): Promise<Row[]> {
    const m = await this.lista(l);
    return [...m.values()].sort(porId);
  }
  /** Trae de una vez lo que cuelga de varias iniciativas, para que `rowsDe1` no consulte una por una */
  async precargarHijas(l: string, inis: string[]): Promise<void> {
    if (this.listas.has(l) || this.todoCargado || !this.backend.hijasVarias) return;
    const faltan = [...new Set(inis)].filter(i => !this.deBase.has(l + '|' + i));
    if (!faltan.length) return;
    const filas = await this.backend.hijasVarias(l, faltan);
    if (!filas) return;
    const de = new Map<unknown, Row[]>(faltan.map(i => [i, []]));
    for (const r of filas) { try { de.get(JSON.parse(r.datos.slice(3))?.ini)?.push(r); } catch { /* sin iniciativa legible: rowsDe1 tampoco la contaría */ } }
    for (const i of faltan) this.deBase.set(l + '|' + i, de.get(i)!);
  }
  /** Filas de una lista que cuelgan de una iniciativa, por índice si el almacén lo tiene */
  async rowsDe1(l: string, ini: string): Promise<Row[]> {
    const deIni = (r: Row): boolean => { try { return JSON.parse(r.datos.slice(3))?.ini === ini; } catch { return false; } };
    if (!this.listas.has(l) && !this.todoCargado) {
      const k = l + '|' + ini;
      if (!this.deBase.has(k)) this.deBase.set(k, (await this.backend.hijas?.(l, ini)) ?? null);
      const base = this.deBase.get(k);
      if (base) {
        const p = this.parches.get(l);
        return [...base.filter(r => !p?.has(r.id)), ...[...(p?.values() ?? [])].filter((r): r is Row => !!r)].filter(deIni).sort(porId);
      }
    }
    // Lista ya en memoria: se indexa una vez; recorrerla en cada llamada crecía con iniciativas × filas.
    let idx = this.porIni.get(l);
    if (!idx) {
      idx = new Map();
      for (const r of await this.rows(l)) {
        let k: unknown;
        try { k = JSON.parse(r.datos.slice(3))?.ini; } catch { continue; }
        if (typeof k !== 'string') continue;
        const g = idx.get(k);
        if (g) g.push(r); else idx.set(k, [r]);
      }
      this.porIni.set(l, idx);
    }
    return [...(idx.get(ini) ?? [])];
  }
  /** Mayor número de los ids «PRE-n» de una lista */
  async maxNum(l: string, pre: string): Promise<number> {
    const de = (id: string): number => (id.startsWith(pre + '-') ? Number(id.split('-')[1]?.replace(/\D/g, '') || 0) : 0);
    if (!this.listas.has(l) && !this.todoCargado) {
      const base = await this.backend.maxNum?.(l, pre);
      if (base != null) return [...(this.parches.get(l)?.keys() ?? [])].reduce((n, id) => Math.max(n, de(id)), base);
    }
    return (await this.rows(l)).reduce((n, r) => Math.max(n, de(r.id)), 0);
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
      for (const l of this.parches.keys()) { let m = this.listas.get(l); if (!m) { m = new Map(); this.listas.set(l, m); } this.aplicar(l, m); }
      this.porIni.clear();
      this.todoCargado = true;
    }
    return [...this.listas.values()].flatMap(m => [...m.values()]);
  }
  private parchar(l: string, id: string, row: Row | null): void {
    let p = this.parches.get(l);
    if (!p) { p = new Map(); this.parches.set(l, p); }
    const habia = p.has(id), antes = p.get(id), prev = this.listas.get(l)?.get(id);
    const cargada = this.listas.has(l);
    this.porIni.delete(l);
    this.undo.push(() => {
      this.porIni.delete(l);
      if (habia) p.set(id, antes!); else p.delete(id);
      const m = this.listas.get(l);
      if (!m) return;
      // si la lista se cargó después del cambio no se conoce el valor anterior: se descarta y se vuelve a leer
      if (!cargada && !habia) { this.listas.delete(l); this.todoCargado = false; }
      else { const v = cargada ? prev : antes; if (v) m.set(id, v); else m.delete(id); }
    });
    p.set(id, row);
    const m = this.listas.get(l);
    if (m) { if (row) m.set(id, row); else m.delete(id); }
  }
  async put(row: Row, nuevo: boolean): Promise<void> {
    this.parchar(row.lista, row.id, row);
    this.cambios.push({ t: 'put', row, nuevo });
  }
  async del(l: string, id: string): Promise<void> {
    this.parchar(l, id, null);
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
    const deriva = c.some(x => { const l = x.t === 'put' ? x.row.lista : x.t === 'del' ? x.lista : ''; return l === 'APIH_Proyectos' || l === 'APIH_Propuestas' || l === 'APIH_Hitos' || l === 'APIH_Config'; });
    if (deriva) await UnitOfWork.derivar?.(this.backend);
    const tenedor = ['APIH_Proyectos', 'APIH_Hitos', 'APIH_Riesgos', 'APIH_Compromisos', 'APIH_Cambios', 'APIH_Bitacora'];
    if (c.some(x => tenedor.includes(x.t === 'put' ? x.row.lista : x.t === 'del' ? x.lista : ''))) await UnitOfWork.derivarTenedores?.(this.backend);
  }
  get pendientes(): number { return this.cambios.length; }
  /** Registros escritos y aún sin confirmar, para que la pantalla relea solo esos. null = hay demasiados o cambió algo que no es un registro. */
  escritos(max = 20): [string, string][] | null {
    const m = new Map<string, [string, string]>();
    for (const c of this.cambios) {
      if (c.t === 'put' && c.row.lista === 'APIH_Config' && c.row.id === 'seq') continue;   // contador de ids: la pantalla no lo usa
      if (c.t === 'put') m.set(c.row.lista + '|' + c.row.id, [c.row.lista, c.row.id]);
      else if (c.t === 'del') m.set(c.lista + '|' + c.id, [c.lista, c.id]);
      else if (c.t !== 'audit' && c.t !== 'audit_campos' && c.t !== 'operacion') return null;
    }
    return m.size > max ? null : [...m.values()];
  }
}
