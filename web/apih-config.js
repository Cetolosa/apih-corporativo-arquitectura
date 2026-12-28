/* Configuración pública de APIH Corporativo. Se genera en el despliegue con `node tools/config-web.mjs` (variables APIH_*).
   No contiene secretos: el tenant y el client id de una SPA son públicos por diseño; el acceso real lo da Entra ID y la API.
   Para desarrollo local sin Entra: provider 'dev' con devToken 'dev:correo@dominio:GRUPO' (la API lo rechaza en producción). */
window.APIH_OVERRIDE = {
  auth: { provider: 'none', tenantId: '', clientId: '', scope: '' },
  api: { url: '' }   /* vacío = mismo origen */
};
/* Versión. Fecha y commit se completan en el despliegue. */
window.APIH_BUILD = { v: 'C1.10', b: '', c: '' };
