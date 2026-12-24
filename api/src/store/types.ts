import type { Obj } from '../lib/j.js';

/** Fila de `registros`: `datos` = 'p1.' + JSON (formato del prototipo, sin cambios) */
export interface Row {
  lista: string;
  id: string;
  datos: string;
  actualizado: string;           // ISO UTC con milisegundos; es la «versión» para el control de concurrencia
  modificado_por: string | null;
  area: string | null;
  propietario: string | null;
}
export interface Perfil {
  email: string;
  nombre: string | null;
  rol: 'admin' | 'editor' | 'lector';
  app_rol: 'Administra' | 'Responsable' | 'Colaborador' | 'Invitado';
  areas: string[];
  ve_todo: boolean;
  ve_montos: boolean;
  gobierna: boolean;
  activo: boolean;
  cargo: string;
  capacidad: number | null;
  proyectos: string[];
  pendiente: boolean;
  solicitado: string | null;
}
export interface Audit {
  n?: number;
  ts: string;
  email: string | null;
  accion: string;
  lista: string | null;
  id_registro: string | null;
  area: string | null;
  toco_montos: boolean;
  campos: string[] | null;
}
export interface SesionComo { admin: string; como: string; hasta: string }
export interface Meta {
  claves_monto: string[];
  campos: Record<string, string[]>;   // lista -> campos permitidos (vacío = sin catálogo)
  dominios: string[];
}

export type Cambio =
  | { t: 'put'; row: Row; nuevo: boolean }
  | { t: 'del'; lista: string; id: string }
  | { t: 'perfil'; perfil: Perfil }
  | { t: 'sesion'; admin: string; como: string | null; hasta?: string }
  | { t: 'audit'; entry: Audit }
  | { t: 'audit_campos'; lista: string; id: string; campos: string[] }
  | { t: 'meta_claves'; claves: string[] }
  | { t: 'meta_dominios'; dominios: string[] }
  | { t: 'operacion'; email: string; op: string };

/** Contrato que implementan los almacenes (memoria para pruebas, Azure SQL en producción). */
export interface Backend {
  loadList(lista: string): Promise<Row[]>;
  loadRow(lista: string, id: string): Promise<Row | null>;
  loadAll(): Promise<Row[]>;
  loadPerfiles(): Promise<Perfil[]>;
  loadSesion(admin: string): Promise<SesionComo | null>;
  loadMeta(): Promise<Meta>;
  loadAuditoria(limit: number): Promise<Audit[]>;
  /** Aplica los cambios de una unidad de trabajo de forma atómica */
  commit(cambios: Cambio[]): Promise<void>;
  /** Serializa las escrituras (bloqueo de aplicación en Azure SQL; cola en memoria) */
  exclusivo<T>(fn: () => Promise<T>): Promise<T>;
  ping(): Promise<boolean>;
  /** ¿esta persona ya aplicó esta operación? */
  yaAplicada(email: string, op: string): Promise<boolean>;
}

export type { Obj };
