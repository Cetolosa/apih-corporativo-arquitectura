/* Ventana de autenticación de Teams (paso 1): lleva a la persona al inicio de sesión de Microsoft. Termina en auth-end.html. */
(async () => {
  const c = (window.APIH_OVERRIDE || {}).auth || {}, T = window.microsoftTeams;
  try {
    await T.app.initialize();
    const ctx = await T.app.getContext(), hint = ctx && ctx.user && ctx.user.loginHint;
    const app = new window.msal.PublicClientApplication({
      auth: { clientId: c.clientId, authority: 'https://login.microsoftonline.com/' + c.tenantId, redirectUri: location.origin + '/auth-end.html', navigateToLoginRequestUrl: false },
      cache: { cacheLocation: 'sessionStorage' }
    });
    await app.initialize();
    await app.loginRedirect(Object.assign({ scopes: [c.scope] }, hint ? { loginHint: hint } : { prompt: 'select_account' }));
  } catch (e) { try { T.authentication.notifyFailure(String((e && e.message) || e)); } catch (x) { } }
})();
