/* Autenticación: token de acceso de Microsoft Entra ID → identidad. El rol sale de la pertenencia a grupos de Entra; no existen contraseñas en la aplicación. */
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import type { Config } from './config.js';
import type { Perfil } from '../store/types.js';
import type { Servicio } from '../servicio.js';

export interface Identidad { email: string; nombre: string | null; grupos: string[] }
export interface Verificador { verificar(token: string): Promise<Identidad> }
export class ErrorAuth extends Error { constructor(m: string, public status = 401) { super(m); } }

export class VerificadorEntra implements Verificador {
  private jwks: ReturnType<typeof createRemoteJWKSet>;
  private emisores: string[];
  /** El token v2 trae el client id como `aud`; el v1 trae el URI `api://<client id>`. Se aceptan ambos. */
  private audiencias: string[];
  constructor(private cfg: Config['entra']) {
    this.audiencias = cfg.audiencia.startsWith('api://') ? [cfg.audiencia, cfg.audiencia.slice(6)] : [cfg.audiencia, 'api://' + cfg.audiencia];
    this.jwks = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${cfg.tenantId}/discovery/v2.0/keys`));
    this.emisores = cfg.emisor ? [cfg.emisor] : [`https://login.microsoftonline.com/${cfg.tenantId}/v2.0`, `https://sts.windows.net/${cfg.tenantId}/`];
  }
  async verificar(token: string): Promise<Identidad> {
    let p: JWTPayload;
    try { ({ payload: p } = await jwtVerify(token, this.jwks, { audience: this.audiencias, issuer: this.emisores, algorithms: ['RS256'], clockTolerance: 30 })); }
    catch (e: any) { throw new ErrorAuth('Token inválido: ' + (e?.code ?? e?.message ?? 'error')); }
    if (p.tid !== undefined && p.tid !== this.cfg.tenantId) throw new ErrorAuth('Token de otro directorio');
    const email = String(p.preferred_username ?? p.upn ?? p.email ?? '').trim().toLowerCase();
    if (!email) throw new ErrorAuth('El token no trae correo');
    // si el usuario pertenece a demasiados grupos Entra no los incluye (_claim_names): hay que consultarlos con Graph; mientras tanto se rechaza para no dar acceso por omisión
    if ((p as any)._claim_names?.groups) throw new ErrorAuth('Exceso de grupos en el token: configura «groupMembershipClaims: ApplicationGroup» en el registro de la API', 403);
    return { email, nombre: typeof p.name === 'string' ? p.name : null, grupos: Array.isArray(p.groups) ? p.groups.map(String) : [] };
  }
}
/** Solo para pruebas locales: «Bearer dev:correo:grupo1,grupo2» */
export class VerificadorDev implements Verificador {
  async verificar(token: string): Promise<Identidad> {
    const m = /^dev:([^:]+)(?::(.*))?$/.exec(token);
    if (!m) throw new ErrorAuth('Token de desarrollo inválido');
    return { email: m[1].toLowerCase(), nombre: null, grupos: (m[2] ?? '').split(',').filter(Boolean) };
  }
}

export type Rol = Perfil['rol'];
/** El rol más alto de los grupos a los que pertenece; null = sin acceso */
export function rolDesdeGrupos(grupos: string[], g: Config['grupos']): Rol | null {
  const tiene = (id: string) => id !== '' && grupos.includes(id);
  if (tiene(g.admin)) return 'admin';
  if (tiene(g.editor)) return 'editor';
  if (tiene(g.lector)) return 'lector';
  return null;
}

/** Mantiene `perfiles` alineado con los grupos de Entra: el rol lo manda el grupo; el resto (áreas, cargo, montos) lo administra la aplicación. */
export class SincronizadorPerfiles {
  private visto = new Map<string, { rol: Rol; hasta: number }>();
  constructor(private servicio: Servicio, private grupos: Config['grupos'], private ttlMs = 5 * 60_000) {}
  /** Olvida lo aprendido (pruebas y reinicios) */
  olvidar(): void { this.visto.clear(); }
  async asegurar(id: Identidad): Promise<Rol> {
    const rol = rolDesdeGrupos(id.grupos, this.grupos);
    if (rol === null) throw new ErrorAuth('Tu cuenta no pertenece a ningún grupo con acceso a APIH', 403);
    const v = this.visto.get(id.email);
    if (v && v.rol === rol && v.hasta > Date.now()) return rol;
    await this.servicio.ejecutar({ email: null, service: true }, true, async ctx => {
      const uow = ctx.uow, p = await uow.perfil(id.email);
      if (!p) {
        await uow.putPerfil({ email: id.email, nombre: id.nombre, rol, app_rol: rol === 'admin' ? 'Administra' : rol === 'lector' ? 'Invitado' : 'Colaborador', areas: [], ve_todo: false, ve_montos: false, gobierna: false, activo: true, cargo: '', capacidad: null, proyectos: [], pendiente: false, solicitado: null });
      } else if (p.rol !== rol) {
        // el grupo manda el rol; una desactivación hecha por Administra se respeta (se revierte solo desde «Usuarios»)
        const app_rol = rol === 'admin' ? 'Administra' : rol === 'lector' ? 'Invitado' : p.app_rol === 'Responsable' ? 'Responsable' : 'Colaborador';
        await uow.putPerfil({ ...p, rol, app_rol });
      }
    });
    this.visto.set(id.email, { rol, hasta: Date.now() + this.ttlMs });
    return rol;
  }
}
