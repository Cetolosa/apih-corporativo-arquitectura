/* Ventana de autenticación de Teams (paso 2): recibe el token, lo entrega a la SPA y se cierra. */
(async () => {
  const c = (window.APIH_OVERRIDE || {}).auth || {}, T = window.microsoftTeams;
  try {
    await T.app.initialize();
    const app = new window.msal.PublicClientApplication({
      auth: { clientId: c.clientId, authority: 'https://login.microsoftonline.com/' + c.tenantId, redirectUri: location.origin + '/auth-end.html', navigateToLoginRequestUrl: false },
      cache: { cacheLocation: 'sessionStorage' }
    });
    await app.initialize();
    const r = await app.handleRedirectPromise();
    if (!r || !r.accessToken) { T.authentication.notifyFailure('No se recibió el token de acceso'); return; }
    const email = String(r.account.username || '').toLowerCase();
    T.authentication.notifySuccess(JSON.stringify({ email, nombre: r.account.name || email.split('@')[0], access: r.accessToken, exp: Math.floor(new Date(r.expiresOn).getTime() / 1000) }));
  } catch (e) { try { T.authentication.notifyFailure(String((e && e.message) || e)); } catch (x) { } }
})();
