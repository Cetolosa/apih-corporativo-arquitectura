/* Contrato OpenAPI 3.1, generado desde el registro de comandos (siempre al día con el código). */
import { esquemaDe } from './esquemas.js';
import { COMANDOS } from '../commands/index.js';

export function openapi(): Record<string, unknown> {
  const seg = [{ entra: ['api.acceso'] }];
  const err = { description: 'Error de negocio o de permiso', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  const paths: Record<string, unknown> = {
    '/salud': { get: { summary: 'Vivacidad', security: [], responses: { 200: { description: 'ok' } } } },
    '/listo': { get: { summary: 'Disponibilidad (verifica la base de datos)', security: [], responses: { 200: { description: 'ok' }, 503: { description: 'sin base de datos' } } } },
    '/api/v1/registros': { get: { summary: 'Registros visibles de una lista (montos retirados si no corresponde verlos)', parameters: [{ name: 'lista', in: 'query', required: true, schema: { type: 'string', pattern: '^APIH_[A-Za-z]+$' } }, { name: 'offset', in: 'query', schema: { type: 'integer' } }, { name: 'limit', in: 'query', schema: { type: 'integer', maximum: 1000 } }], security: seg, responses: { 200: { description: 'filas' }, 401: err, 403: err } } },
    '/api/v1/stamp': { get: { summary: 'Marca de cambios (última entrada de auditoría)', security: seg, responses: { 200: { description: 'marca' } } } },
    '/api/v1/cambios': { get: { summary: 'Registros a releer desde una marca; cambios = null si hay que releer todo', parameters: [{ name: 'desde', in: 'query', required: true, schema: { type: 'integer' } }], security: seg, responses: { 200: { description: 'marca y registros' } } } },
    '/api/v1/registros/lote': { post: { summary: 'Alta/cambio en lote con control de versión (409 si otro lo cambió). `simular=true` valida sin guardar.', parameters: [{ name: 'simular', in: 'query', schema: { type: 'boolean' } }], security: seg, requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Lote' } } } }, responses: { 200: { description: 'resultado por registro' }, 400: err, 403: err } } },
    '/api/v1/registros/borrar': { post: { summary: 'Borra registros (con auditoría)', security: seg, responses: { 200: { description: 'resultado por registro' }, 403: err } } },
    '/api/v1/auditoria': { get: { summary: 'Historial de cambios (solo Administra)', security: seg, responses: { 200: { description: 'auditoría' }, 403: err } } },
  };
  for (const [n, def] of Object.entries(COMANDOS).sort(([a], [b]) => (a < b ? -1 : 1)))
    paths[`/api/v1/comandos/${n}`] = { post: { summary: `Comando ${n}`, description: def.escribe ? 'Escribe datos (transacción exclusiva).' : 'Solo lectura.', security: seg, requestBody: { content: { 'application/json': { schema: esquemaDe(n) ?? { type: 'object' } } } }, responses: { 200: { description: 'resultado' }, 400: err, 403: err, 404: err, 409: err } } };
  return {
    openapi: '3.1.0',
    info: { title: 'APIH Corporativo · API', version: '1.0.0', description: 'Tres capas: SPA (Entra ID, Teams) → esta API → Azure SQL. La autorización por rol, área y monto se resuelve aquí.' },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: { entra: { type: 'oauth2', flows: { authorizationCode: { authorizationUrl: 'https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize', tokenUrl: 'https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token', scopes: { 'api.acceso': 'Acceso a la API de APIH' } } } } },
      schemas: {
        Error: { type: 'object', properties: { message: { type: 'string' }, hint: { type: 'string', description: 'campo del formulario asociado' }, code: { type: 'string' } } },
        Lote: { type: 'object', required: ['items'], properties: { items: { type: 'array', maxItems: 2000, items: { type: 'object', required: ['lista', 'id', 'datos'], properties: { lista: { type: 'string' }, id: { type: 'string' }, datos: { type: 'string', description: "'p1.' + JSON" }, version: { type: 'string', description: 'valor de `actualizado` leído; si cambió, 409' }, modo: { enum: ['alta', 'upsert', 'cambio'] } } } } } },
      },
    },
    paths,
  };
}
