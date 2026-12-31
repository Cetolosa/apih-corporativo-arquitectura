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
  | { t: 'operacion'; email: string; op: string }
  | { t: 'resumen'; id: string; r: Resumen | null }
  | { t: 'tenedor'; id: string; r: Tenedor | null };

/** Tenedores de un proyecto (V031): los de la semana en curso y, en `h`, encendidos y apagados de las ocho semanas (antigua → actual) */
export interface Tenedor { on: number; off: number; lleno: boolean; h: number[] }
export interface ConsultaTenedores { alcance: ConsultaHitos['alcance']; area: string; hoy: string }
export interface CarteraTenedores { n: number; on: number; off: number; llenas: number; serie: [number, number][]; ayuda: { ids: string[]; total: number }; total: { on: number; off: number } }

/** Resumen guardado de una iniciativa (V019) */
export interface Resumen {
  lista: string; titulo_orden: string; lider: string; tini: string; fase: string; estado: string; rag: string; prioridad: string; fase_n: number; estado_n: number; rag_n: number; prio_n: number;
  es_prop: boolean; hecho: boolean; avance: number; afase: number; listos: number; total_hitos: number; hitos_r: number; prox_id: string | null; prox_nombre: string | null; prox_fecha: string | null;
  fc: string | null; sube: boolean; fin_plan: string | null; inicio: string; fin: string; presupuesto: number; gastado: number; moneda: string; texto: string;
  beneficio: number; cuenta_atraso: boolean; area: string; cap_ini: string | null; pun_base: number | null; prioritaria: boolean; atencion: string;
  base_pres: number; base_ini: string | null; base_fin: string | null; act: string | null; est_rev: string | null;
  deps: string; categoria: string; avance_reg: number; fin_real: string | null; desde: string | null; sin_sponsor: boolean; sin_bc: boolean;
}
/** Página de la tabla de Iniciativas; filas trae hasta limite + 1 */
export interface ConsultaPortafolio {
  inis: string[] | null;
  /** columna por la que se agrupa (o ninguna) */
  grupo: '' | 'area' | 'fase' | 'rag' | 'lider' | 'prioridad' | 'categoria' | 'estado';
  /** capacidad por líder, para ordenar por puntaje */
  cap: number;
  /** máximos propios por nombre de líder (cfg.capPers) */
  capPers?: Obj;
  alcance: ConsultaHitos['alcance']; veMontos: boolean; area: string; tipo: string; q: string; fase: string; estado: string; rag: string; tini: string; prio: string; resp: string; hideDone: boolean;
  orden: string; dir: 1 | -1; hoy: string; cursor: [string | number, string, string?] | null; limite: number;
  tolerancia: Tolerancia;
}
/** Días de desviación tolerados: el de la organización y, por nombre de líder en minúsculas, el propio */
export interface Tolerancia { org: number; lideres: Record<string, number> }
export interface PaginaPortafolio {
  filas: { id: string; datos: string; avance: number; afase: number; desv: number; listos: number; total_hitos: number; prox_id: string | null; prox_nombre: string | null; prox_fecha: string | null; v: string | number; grupo?: string }[];
  grupos?: GrupoPortafolio[];
  total: number; universo: { proyectos: number; propuestas: number; responsables: string[] }; totales: TotalesPortafolio;
}

/** Cabecera de un grupo de la tabla: cuántas, presupuesto por moneda y avance registrado promedio */
export interface GrupoPortafolio { g: string; n: number; presupuesto: Record<string, number>; avance: number }

/** Pie de la tabla: montos por moneda, avance promedio de proyectos y cuántos están atrasados */
export interface TotalesPortafolio { presupuesto: Record<string, number>; gastado: Record<string, number>; beneficio: Record<string, number>; avance: number; atrasados: number; fin: Obj }

/** Tablero por fase: `limites` son las tarjetas pedidas por fase, en el orden del catálogo */
export interface ConsultaTablero { inis: string[] | null; alcance: ConsultaHitos['alcance']; area: string; tipo: string; q: string; resp: string; hideDone: boolean; limites: number[] }
export interface GrupoTablero { fase_n: number; total: number; propuestas: number; afase: number }
export interface PaginaTablero { grupos: GrupoTablero[]; filas: { id: string; datos: string }[] }

/** Cronograma (Gantt y Fases): iniciativas con fechas, por grupo e inicio; filas trae hasta limite + 1 */
export interface ConsultaCronograma { enFases: string[] | null; inis: string[] | null; alcance: ConsultaHitos['alcance']; area: string; tipo: string; q: string; fases: string; grupo: string; cursor: [string | number, string, string] | null; limite: number }
export interface PaginaCronograma { filas: { id: string; datos: string; grupo: string | number; inicio: string }[]; total: number }

/** Roadmap: entregas (fin proyectado) dentro de cuatro trimestres, por carril; cortes = inicio de cada trimestre y del siguiente a la ventana */
export interface ConsultaRoadmap { inis: string[] | null; alcance: ConsultaHitos['alcance']; area: string; tipo: string; q: string; hideDone: boolean; carril: string; cortes: string[]; hoy: string; veMontos: boolean; cursor: [string, string, string] | null; limite: number }
export interface Carril { carril: string; n: number; presupuesto: Record<string, number> }
export interface PaginaRoadmap { filas: { id: string; datos: string; carril: string; fin: string }[]; total: number; carriles: Carril[]; entregas: number[]; antes: number; despues: number }

/** Calendario: eventos entre dos fechas. o = origen (0 hito, 1 entrega, 2 decisión, 3 riesgo, 4 punto de comité) */
export interface ConsultaCalendario { entregan: string[]; persona: string; inis: string[] | null; alcance: ConsultaHitos['alcance']; hoy: string; desde: string; hasta: string; listaDesde: string; listaHasta: string; tipos: string[]; area: string; ini: string; cursor: [string, number, string, string] | null; limite: number; tope: number }
export interface FilaCalendario { f: string; o: number; id: string; ini: string; reg: string; col: string; pos: number; datos: string; titulo: string | null }
export interface PaginaCalendario { dias: { f: string; n: number }[]; top: FilaCalendario[]; filas: FilaCalendario[]; total: number; universo: number; filtrados: number }

/** Buscador de iniciativas de los filtros; filas trae hasta limite + 1 */
export interface ConsultaIniciativas { alcance: ConsultaHitos['alcance']; area: string; tipo: string; persona: string; q: string; cursor: string; limite: number; sb?: boolean }
export interface PaginaIniciativas { filas: { id: string; titulo: string | null; prop: boolean }[]; total: number }
/** Lectura indexada de la lista de hitos: alcance de la persona y filtros ya validados */
export interface ConsultaHitos {
  alcance: { todo: boolean; proyectos: string[] | null; areas: string[] };
  area: string; tipo: string; persona: string; q: string; cat: string; sinCat: boolean; est: string; ini: string; resp: string;
  cursor: string; limite: number; hoy: string;
}
export interface PaginaHitos {
  filas: { id: string; ini: string; iniTitulo: string | null; nombre: string; cat: string; fase: string; fecha: string; fechaReal: string; resp: string; completado: boolean; clave: string }[];
  total: number; totales: { over: number; soon: number; ok: number; done: number }; semanas: number[];
}

export type ClaseTramite = 'dec' | 'cam' | 'acu';
export interface ConsultaTramites {
  clase: ClaseTramite; alcance: ConsultaHitos['alcance']; area: string; persona: string; q: string; ini: string; tipo: string; estado: string; vista: string; yo: string; hoy: string; cursor: string; limite: number;
}
export interface GrupoTramites { tipo: string; estado: string; abierto: boolean; fecha: string; n: number }
export interface PaginaTramites {
  filas: { origen: string; reg: string; k: string; pos: number; id: string; datos: string; iniTitulo: string | null; clave: string }[];
  grupos: GrupoTramites[]; debo: GrupoTramites[]; deben: GrupoTramites[]; total: number | null;
}

export interface ConsultaRiesgos {
  alcance: ConsultaHitos['alcance']; area: string; tipo: string; persona: string; q: string; ini: string; estado: string; cat: string; dueno: string; nivel: string; prob: number; imp: number; abiertos: boolean;
  umbral: number; propios: { lider: string; u: number }[]; cursor: string; limite: number;
}
/** riesgos del universo agrupados por lo que se cuenta; u = umbral crítico que les aplica */
export interface GrupoRiesgos { estado: string; cat: string; prob: number; imp: number; u: number; n: number }
export interface PaginaRiesgos {
  filas: { id: string; ini: string; iniTitulo: string | null; desc: string; cat: string; prob: number; imp: number; u: number; mit: string; dueno: string; estado: string; clave: string }[];
  grupos: GrupoRiesgos[]; total: number | null; porIni: { ini: string; titulo: string | null; v: number }[]; duenos: string[];
}

export interface ConsultaBitacora {
  inis: string[] | null;
  alcance: ConsultaHitos['alcance']; veMontos: boolean; tipos: string[]; ini: string; tema: string; q: string; area: string; cursor: string; limite: number;
}
export interface PaginaBitacora {
  filas: { id: string; ini: string; tipo: string; tema: string; autor: string; ts: string; texto: string; meta: string | null; inPres: boolean; clave: string }[];
  total: number; temas: string[];
}

/** Lo que decide el orden y la visibilidad de una fila, sin sus datos */
export type ClaveFila = Pick<Row, 'lista' | 'id' | 'area' | 'propietario'>;

/** Contrato que implementan los almacenes (memoria para pruebas, Azure SQL en producción). */
export interface Backend {
  loadList(lista: string): Promise<Row[]>;
  loadRow(lista: string, id: string): Promise<Row | null>;
  loadAll(): Promise<Row[]>;
  /** todas las filas de una lista sin `datos`, para paginar */
  claves?(lista: string): Promise<ClaveFila[]>;
  loadPerfiles(): Promise<Perfil[]>;
  loadSesion(admin: string): Promise<SesionComo | null>;
  loadMeta(): Promise<Meta>;
  loadAuditoria(limit: number): Promise<Audit[]>;
  /** número de la última entrada de auditoría: la marca de cambios */
  marca(): Promise<number>;
  /** cuántas escrituras se hicieron fuera de la API; si cambia, la pantalla relee todo */
  externos?(): Promise<number>;
  /** hasta `max` entradas posteriores a `desde`, en orden */
  auditoriaDesde(desde: number, max: number): Promise<Pick<Audit, 'accion' | 'lista' | 'id_registro' | 'area' | 'campos'>[]>;
  /** Aplica los cambios de una unidad de trabajo de forma atómica */
  commit(cambios: Cambio[]): Promise<void>;
  /** Serializa las escrituras (bloqueo de aplicación en Azure SQL; cola en memoria) */
  exclusivo<T>(fn: () => Promise<T>): Promise<T>;
  /** dentro de una transacción las consultas van de una en una (SQL Server no admite dos a la vez) */
  enTransaccion?(): boolean;
  ping(): Promise<boolean>;
  /** false si a la base le faltan migraciones; un almacén sin esquema no la define */
  esquemaAlDia?(): Promise<boolean>;
  /** consulta resuelta en la base; un almacén sin índices no la define y el comando calcula sobre las filas */
  /** iniciativas sin resumen al día (marca todas si cambiaron las fases de la metodología) */
  resumenPendiente?(n: number, fases: string): Promise<string[]>;
  /** Proyectos cuyos tenedores faltan por recalcular */
  tenedoresPendientes?(n: number): Promise<string[]>;
  /** Marca toda la cartera como pendiente y fija el día del resumen */
  tenedoresNuevoDia?(hoy: string): Promise<void>;
  /** La tarea del día terminó: hasta la de mañana, sus cifras valen como «las de ayer» */
  tenedoresListo?(hoy: string): Promise<void>;
  /** null si el resumen no vale para ese día o está incompleto */
  tenedoresCartera?(c: ConsultaTenedores): Promise<CarteraTenedores | null>;
  /** null = quedan resúmenes pendientes: usar el cálculo completo */
  /** códigos de las filas que «Mi trabajo» de `persona` puede mostrar (basta con no omitir ninguno); null si no puede asegurarlo */
  candidatosTrabajo?(persona: string): Promise<{ inis: string[]; riesgos: string[]; decisiones: string[]; compromisos: string[] } | null>;
  /** Lo que hay que leer para apih_cielo acotado: iniciativas pedidas y las de esas personas; cambios, compromisos y actualizaciones de `yo` */
  candidatosCielo?(yo: string, personas: string[], inis: string[]): Promise<{ inis: string[]; cambios: string[]; compromisos: string[]; bitacora: string[] } | null>;
  portafolioPagina?(c: ConsultaPortafolio): Promise<PaginaPortafolio | null>;
  cronogramaPagina?(c: ConsultaCronograma): Promise<PaginaCronograma | null>;
  roadmapPagina?(c: ConsultaRoadmap): Promise<PaginaRoadmap | null>;
  calendarioPagina?(c: ConsultaCalendario): Promise<PaginaCalendario | null>;
  tableroPagina?(c: ConsultaTablero): Promise<PaginaTablero | null>;
  inicio?(q: ConsultaInicio): Promise<Record<string, unknown> | null>;
  hallazgosPmo?(q: ConsultaHallazgosPmo): Promise<HallazgosPmo>;
  hallazgosRoadmap?(q: ConsultaHallazgosRoadmap): Promise<{ porSev: Record<string, number>; porSevDep: Record<string, number>; filas: HallazgoRoadmap[] } | null>;
  hallazgosProyectos?(q: ConsultaHallazgosProyectos): Promise<{ porSev: Record<string, number>; filas: HallazgoProyecto[] } | null>;
  hallazgosRiesgos?(q: ConsultaHallazgosRiesgos): Promise<{ porSev: Record<string, number>; filas: HallazgoRiesgo[] }>;
  hojaRuta?(q: ConsultaHojaRuta): Promise<{ ids: string[]; total: number } | null>;
  capacidad?(q: ConsultaCapacidad): Promise<DatosCapacidad | null>;
  contadores?(q: ConsultaContadores): Promise<Contadores>;
  responsables?(q: Pick<ConsultaContadores, 'alcance'>): Promise<string[]>;
  iniciativasDe?(q: Pick<ConsultaContadores, 'alcance'>, persona: string): Promise<string[]>;
  hitosPagina?(q: ConsultaHitos): Promise<PaginaHitos>;
  iniciativasPagina?(q: ConsultaIniciativas): Promise<PaginaIniciativas>;
  tramitesPagina?(c: ConsultaTramites): Promise<PaginaTramites>;
  riesgosPagina?(c: ConsultaRiesgos): Promise<PaginaRiesgos>;
  bitacoraPagina?(q: ConsultaBitacora): Promise<PaginaBitacora>;
  /** filas que cuelgan de una iniciativa; null si esa lista no tiene índice */
  hijas?(lista: string, ini: string): Promise<Row[] | null>;
  /** Lo mismo que `hijas` para muchas iniciativas en una sola consulta; null si la lista no tiene índice por iniciativa */
  hijasVarias?(lista: string, inis: string[]): Promise<Row[] | null>;
  /** filas de una lista con esos ids, en una sola consulta */
  porIds?(lista: string, ids: string[]): Promise<Row[]>;
  /** mayor n de los ids «PRE-n»; null si esa lista no tiene índice */
  maxNum?(lista: string, pre: string): Promise<number | null>;
  /** ¿esta persona ya aplicó esta operación? */
  yaAplicada(email: string, op: string): Promise<boolean>;
}

export type { Obj };

export interface ConsultaContadores { alcance: ConsultaHitos['alcance']; area: string; yo: string; hoy: string; umbral: number; propios: { lider: string; u: number }[];
  /** filtro por persona: las iniciativas en las que participa; null = sin filtro */
  inis?: string[] | null }
export interface Contadores { propuestas: number; riesgos: number; hitos: number; compromisos: number; cambios: number; decisiones: number }
export interface ConsultaInicio { alcance: ConsultaHitos['alcance']; area: string; hoy: string; veMontos: boolean; umbral: number; propios: { lider: string; u: number }[]; tolerancia: Tolerancia; resumen?: { hitosDias: number; cierreDias: number; proximosDias: number };
  /** filtro por persona: las iniciativas en las que participa; null = sin filtro */
  inis?: string[] | null }
/** listas cortas del resumen ejecutivo; `doc` es el registro tal como se guardó (JSON) */
export interface DatosResumen {
  cerrados: { n: number; titulos: string[] }; hitos: { n: number; nombres: string[] }; proximos: { fecha: string; nombre: string; proyecto: string }[];
  foco: { doc: string; desv: number; hv: number; rc: number }[]; riesgos: { desc: string; proyecto: string | null; expo: number }[]; decisiones: { n: number; docs: string[] };
}
export interface ConsultaCapacidad {
  /** filtro por persona: las iniciativas en las que participa; null = sin filtro */
  inis?: string[] | null;
  /** filtro por persona: en Capacidad solo se muestra su fila */
  persona?: string;
  alcance: ConsultaHitos['alcance']; area: string; abierta: string; hoy: string; meses: { s: string; e: string }[]; cap: number; capPers?: Obj; veMontos: boolean; topeProyectos: number }
export interface DatosCapacidad {
  gente: { n: string; np: number; ns: number[] }[];
  proyectos: { id: string; s: string; e: string | null; titulo: string; fase: string; rag: string }[];
  candidatas: { id: string; titulo: string; fase: string; lider: string; puntaje: number }[];
}
export interface ConsultaHojaRuta {
  /** filtro por persona: las iniciativas en las que participa; null = sin filtro */
  inis?: string[] | null;
  alcance: ConsultaHitos['alcance']; area: string; atenciones: string[]; tope: number }
export interface ConsultaHallazgosRiesgos {
  /** filtro por persona: las iniciativas en las que participa; null = sin filtro */
  inis?: string[] | null;
  alcance: ConsultaHitos['alcance']; area: string; umbral: number; propios: { lider: string; u: number }[]; tope: number }
/** riesgo abierto que dispara al menos una regla; `enM`: quien llama ve su iniciativa; `u`: umbral crítico que le aplica */
export interface HallazgoRiesgo { id: string; ini: string; desc: string; mit: string; estado: string; dueno: string; prob: number; imp: number; enM: boolean; u: number }
export interface ConsultaHallazgosPmo {
  /** filtro por persona: las iniciativas en las que participa; null = sin filtro */
  inis?: string[] | null;
  alcance: ConsultaHitos['alcance']; area: string; hoy: string; escala: number; tope: number }
export interface ConsultaHallazgosProyectos {
  /** filtro por persona: las iniciativas en las que participa; null = sin filtro */
  inis?: string[] | null;
  alcance: ConsultaHitos['alcance']; veMontos: boolean; area: string; hoy: string; tope: number; tolerancia: Tolerancia; sinUpdate: Tolerancia; umbral: number; propios: { lider: string; u: number }[] }
/** orden: 0 atrasado, 1 línea base, 2 sin actualización, 3 revisión de «Pausado» vencida (el orden de las reglas dentro de una iniciativa) */
export interface HallazgoProyecto {
  ini: string; orden: number; sev: number; doc: string; fc: string | null; desv: number; avance: number; du: number; spi: number | null; cpi: number | null; dfin: number | null; hv: number; rc: number;
}
export interface ConsultaHallazgosRoadmap {
  /** filtro por persona: las iniciativas en las que participa; null = sin filtro */
  inis?: string[] | null;
 
  alcance: ConsultaHitos['alcance']; veMontos: boolean; area: string; hoy: string; iniciales: string[]; tope: number; cap: number; capPers?: Obj; dependencias: boolean; roadmap: boolean;
  tolerancia: Tolerancia; amb: Tolerancia; rojo: Tolerancia; umbral: number; propios: { lider: string; u: number }[];
}
/** bloque: 0 dependencia crítica, 1 líder sobrecargado, 2 secuencia y desfase, 3 candidata, 4 propuesta, 5 pausar (el orden de las reglas de referencia).
 *  sub: posición de la predecesora (999999 = desfase) o regla de la propuesta (0 estancada, 1 revisión vencida, 2 incompleta). */
export interface HallazgoRoadmap {
  bloque: number; clave: string; sub: number; sev: number; doc: string | null; dep: string | null; depTitulo: string | null; fc: string | null; finPlan: string | null; inicio: string | null;
  rojo: boolean; atrasada: boolean; desv: number; rc: number; pt: number; nl: number; dias: number; inis: string[]; titulos: (string | null)[];
}
/** documentos tal como se guardaron (JSON), para redactar con las mismas reglas que el cálculo de referencia */
export interface HallazgosPmo {
  hitos: { porSev: Record<string, number>; filas: { ini: string; titulo: string | null; n: number; docs: string[] }[] };
  decisiones: { vencidas: number; escaladas: number; filasVencidas: { id: string; doc: string }[]; filasEscaladas: { id: string; doc: string }[] };
}
