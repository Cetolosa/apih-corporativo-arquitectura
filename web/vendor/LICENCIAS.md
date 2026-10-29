# Librerías de terceros incluidas (sin CDN, para cumplir la CSP `script-src 'self'`)

| Archivo | Paquete | Versión | Licencia |
|---|---|---|---|
| `msal-browser.min.js` | @azure/msal-browser | 4.30.0 | MIT |
| `MicrosoftTeams.min.js` | @microsoft/teams-js | 2.58.0 | MIT |

Para actualizarlas: `npm i @azure/msal-browser @microsoft/teams-js` en una carpeta temporal y copiar los `.min.js` desde
`node_modules/@azure/msal-browser/lib/` y `node_modules/@microsoft/teams-js/dist/umd/`.
