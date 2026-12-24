/* Configuración por variables de entorno (12-factor). Nada secreto vive en el repositorio. */
export interface Config {
  puerto: number;
  entorno: 'dev' | 'qa' | 'prod';
  /** entra: valida tokens de Microsoft Entra ID · dev: solo para pruebas locales (prohibido en prod) */
  auth: 'entra' | 'dev';
  entra: { tenantId: string; audiencia: string; emisor?: string };
  /** object id de cada grupo de Entra → rol de la aplicación */
  grupos: { admin: string; editor: string; lector: string };
  origenes: string[];
  /** si se define, solo se atienden solicitudes que llegan por ese Azure Front Door (cabecera X-Azure-FDID) */
  frontDoorId: string;
  almacen: 'memoria' | 'azuresql';
  sql?: { servidor: string; base: string; usuario?: string; clave?: string; /** true = identidad administrada (Entra, sin contraseña) */ identidadAdministrada: boolean };
}
/* Un valor mal escrito detiene el arranque: nunca cae en una opción más permisiva */
function opcion<T extends string>(env: NodeJS.ProcessEnv, k: string, validas: readonly T[], porDefecto: T): T {
  const v = (env[k] ?? porDefecto) as T;
  if (!validas.includes(v)) throw new Error(`${k}=«${v}» no es válido (usa: ${validas.join(', ')})`);
  return v;
}
export function cargarConfig(env = process.env): Config {
  const req = (k: string): string => { const v = env[k]; if (!v) throw new Error(`Falta la variable ${k}`); return v; };
  const entorno = opcion(env, 'APIH_ENTORNO', ['dev', 'qa', 'prod'] as const, 'dev');
  const auth = opcion(env, 'APIH_AUTH', ['entra', 'dev'] as const, 'entra');
  if (auth === 'dev' && entorno === 'prod') throw new Error('APIH_AUTH=dev está prohibido en producción');
  const almacen = opcion(env, 'APIH_ALMACEN', ['azuresql', 'memoria'] as const, 'azuresql');
  if (almacen === 'memoria' && entorno === 'prod') throw new Error('APIH_ALMACEN=memoria está prohibido en producción');
  return {
    puerto: Number(env.PORT ?? 8080), entorno, auth,
    entra: auth === 'entra' ? { tenantId: req('ENTRA_TENANT_ID'), audiencia: req('ENTRA_API_AUDIENCIA'), emisor: env.ENTRA_EMISOR } : { tenantId: '', audiencia: '' },
    grupos: { admin: env.ENTRA_GRUPO_ADMIN ?? '', editor: env.ENTRA_GRUPO_EDITOR ?? '', lector: env.ENTRA_GRUPO_LECTOR ?? '' },
    frontDoorId: env.APIH_FRONTDOOR_ID ?? '',
    origenes: (env.APIH_CORS_ORIGENES ?? '').split(',').map(s => s.trim()).filter(Boolean),
    almacen,
    sql: almacen === 'azuresql' ? { servidor: req('SQL_SERVIDOR'), base: req('SQL_BASE'), usuario: env.SQL_USUARIO, clave: env.SQL_CLAVE, identidadAdministrada: (env.SQL_IDENTIDAD_ADMINISTRADA ?? 'true') !== 'false' } : undefined,
  };
}
