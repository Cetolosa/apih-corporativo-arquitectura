import { randomUUID } from 'node:crypto';
/* API HTTP (Fastify): todas las rutas exigen un token de Entra ID válido; la autorización por rol/área/monto la decide el dominio, no la ruta. */
import { validarArgs } from './esquemas.js';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { ApihError, isArr, isObj, type Obj } from '../lib/j.js';
import type { Servicio } from '../servicio.js';
import { COMANDOS } from '../commands/index.js';
import { listar, stamp, cambiosDesde, guardarLote, borrarLote, exigirGenerica, exigirId } from '../domain/registros.js';
import type { Principal } from '../domain/ctx.js';
import { ErrorAuth, SincronizadorPerfiles, type Verificador, type Identidad } from './auth.js';
import type { Config } from './config.js';
import { openapi } from './openapi.js';

declare module 'fastify' { interface FastifyRequest { principal?: Principal; identidad?: Identidad } }

export interface Deps { servicio: Servicio; verificador: Verificador; config: Config; sincronizador?: SincronizadorPerfiles }

/** Errores con el mismo contrato que usaba la SPA: { message, hint (campo), code } */
function responderError(rep: FastifyReply, e: any) {
  const id = rep.request.id;   // id de correlación: el mismo del encabezado X-Request-Id y de cada línea de log de la petición
  if (e instanceof ErrorAuth) return rep.code(e.status).send({ message: e.message, code: 'auth', id });
  if (e instanceof ApihError) return rep.code(e.status).send({ message: e.message, hint: e.campo || undefined, code: e.code, id });
  if (e?.status === 503) return rep.code(503).send({ message: e.message, code: 'ocupado', id });   // ocupado, o confirmación sin respuesta: el cliente no lo da por hecho ni por perdido
  const st = Number(e?.statusCode);   // errores de entrada de Fastify (JSON inválido, id mal codificado, cuerpo demasiado grande): son del cliente, no 500
  if (st >= 400 && st < 500) return rep.code(st).send({ message: 'Solicitud inválida', code: 'entrada', id });
  rep.log.error({ err: e }, 'error no controlado');
  return rep.code(500).send({ message: 'Error interno del servidor', code: 'interno', id });
}

export async function crearApp(d: Deps): Promise<FastifyInstance> {
  const app = Fastify({ requestIdHeader: false, genReqId: rq => { const h = String(rq.headers['x-request-id'] ?? ''); return /^[A-Za-z0-9._-]{8,64}$/.test(h) ? h : randomUUID(); }, logger: { level: process.env.LOG_LEVEL ?? 'info', redact: ['req.headers.authorization'] }, bodyLimit: 25 * 1024 * 1024, trustProxy: true });
  await app.register(cors, { origin: d.config.origenes.length ? d.config.origenes : false, methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['authorization', 'content-type', 'x-apih-op'], exposedHeaders: ['x-apih-cambios'], maxAge: 600 });
  const sinc = d.sincronizador ?? new SincronizadorPerfiles(d.servicio, d.config.grupos);

  app.addHook('onSend', async (_rq, rep) => {
    rep.header('X-Request-Id', _rq.id); rep.header('Cache-Control', 'no-store'); rep.header('X-Content-Type-Options', 'nosniff'); rep.header('Referrer-Policy', 'no-referrer');
    rep.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  });
  if (d.config.frontDoorId) {
    app.addHook('onRequest', async (rq, rep) => {
      if (rq.url === '/salud' || rq.url === '/listo') return;
      if (rq.headers['x-azure-fdid'] !== d.config.frontDoorId) return rep.code(403).send({ message: 'Acceso solo a través del WAF', code: 'origen' });
    });
  }
  app.setErrorHandler((e, _rq, rep) => responderError(rep, e));

  app.get('/salud', async () => ({ ok: true }));
  let esquemaOk = false;   // el esquema no retrocede: basta comprobarlo una vez
  app.get('/listo', async (_rq, rep) => {
    const b = d.servicio.backend;
    if (!(await b.ping())) return rep.code(503).send({ ok: false });
    if (!esquemaOk) esquemaOk = b.esquemaAlDia ? await b.esquemaAlDia().catch(e => { rep.log.error({ err: e }, 'no se pudo leer la versión del esquema'); return false; }) : true;
    return esquemaOk ? { ok: true } : rep.code(503).send({ ok: false, message: 'Faltan migraciones de la base' });
  });
  app.get('/api/v1/openapi.json', async () => openapi());

  // todo lo demás exige token
  app.register(async api => {
    api.addHook('preHandler', async (rq: FastifyRequest) => {
      const h = rq.headers.authorization ?? '';
      if (!/^Bearer /i.test(h)) throw new ErrorAuth('Falta el token de acceso');
      const id = await d.verificador.verificar(h.slice(7).trim());
      await sinc.asegurar(id);
      rq.identidad = id; rq.principal = { email: id.email, nombre: id.nombre };
    });

    api.get('/registros', async (rq) => {
      const q = rq.query as Obj, lista = String(q.lista ?? '');
      if (!/^APIH_[A-Za-z]+$/.test(lista)) throw new ApihError('lista inválida', '22023', 'lista');
      const off = Math.max(0, Number(q.offset ?? 0) | 0), lim = Math.min(1000, Math.max(1, Number(q.limit ?? 1000) | 0));
      return d.servicio.ejecutar(rq.principal!, false, ctx => listar(ctx, lista, off, lim));
    });
    api.get('/stamp', async (rq) => d.servicio.ejecutar(rq.principal!, false, ctx => stamp(ctx)));
    api.get('/cambios', async (rq) => d.servicio.ejecutar(rq.principal!, false, ctx => cambiosDesde(ctx, Number((rq.query as Obj).desde ?? NaN))));

    /** Alta/cambio en lote con control de versión; `simular=true` valida sin guardar (importación JSON). */
    api.post('/registros/lote', async (rq) => {
      const b = rq.body as Obj, q = rq.query as Obj;
      if (!isObj(b) || !isArr(b.items)) throw new ApihError('se esperaba { items: [...] }', '22023');
      if (b.items.length > 2000) throw new ApihError('el lote supera 2000 registros', '22023');
      b.items.forEach((x: any) => {
        const texto = (v: any) => typeof v === 'string';
        if (!isObj(x) || !texto(x.lista) || !texto(x.id) || !texto(x.datos) || !(x.version == null || texto(x.version)) || !(x.modo == null || ['alta', 'upsert', 'cambio'].includes(x.modo)))
          throw new ApihError('cada elemento debe ser { lista, id, datos, version?, modo? }', '22023', 'items');
        exigirGenerica(x.lista);   // las listas de dominio solo cambian con comandos
        exigirId(x.id);
      });
      const run = (ctx: any) => guardarLote(ctx, b.items);
      return q.simular === 'true' ? d.servicio.simular(rq.principal!, run) : d.servicio.ejecutar(rq.principal!, true, run);
    });
    api.post('/registros/borrar', async (rq) => {
      const b = rq.body as Obj;
      if (!isObj(b) || typeof b.lista !== 'string' || !isArr(b.ids)) throw new ApihError('se esperaba { lista, ids }', '22023');
      exigirGenerica(b.lista);
      const ids = b.ids.map(String);
      ids.forEach(exigirId);
      return d.servicio.ejecutar(rq.principal!, true, ctx => borrarLote(ctx, b.lista, ids));
    });

    /** Comandos de dominio (mismos nombres y argumentos que las funciones del prototipo). */
    api.post('/comandos/:nombre', async (rq, rp) => {
      const nombre = String((rq.params as Obj).nombre);
      const def = Object.hasOwn(COMANDOS, nombre) ? COMANDOS[nombre] : undefined;   // «constructor» o «toString» no son comandos
      if (!def) throw new ApihError('comando desconocido', 'P0002');
      const args = rq.body == null ? {} : rq.body;
      validarArgs((rq.params as Obj).nombre, args);   // V2: esquema formal por comando (esquemas.ts)
      return d.servicio.ejecutar(rq.principal!, def.escribe, ctx => def.run(ctx, args), String(rq.headers['x-apih-op'] ?? '').slice(0, 80) || undefined,
        def.escribe ? escritos => { if (escritos) rp.header('x-apih-cambios', encodeURIComponent(JSON.stringify(escritos))); } : undefined);
    });

    api.get('/auditoria', async (rq) => d.servicio.ejecutar(rq.principal!, false, async ctx => {
      if ((await ctx.rol()) !== 'admin') throw new ApihError('solo Administra consulta la auditoría', '42501');
      return ctx.uow.backend.loadAuditoria(Math.min(1000, Math.max(1, Number((rq.query as Obj).limit ?? 200) | 0)));
    }));
  }, { prefix: '/api/v1' });
  return app;
}
