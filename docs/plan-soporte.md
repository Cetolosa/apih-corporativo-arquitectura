# Plan de Soporte · APIH Corporativo

Borrador para revisión de TI (Política §16, §27). Versión 2 · 29-10-2026. **[TI]** = dato por definir con TI.

## 1. Roles
| Rol | Persona / equipo | Responsabilidad |
|---|---|---|
| Dueño del servicio | Christian Tolosa (IT Business Partner) | Prioriza cambios, comunica a usuarios, aprueba pasos a producción. |
| Soporte nivel 1 | Mesa de ayuda **[TI]** | Accesos (grupos de Entra), consultas de uso. |
| Soporte nivel 2 | Equipo de desarrollo / TI **[TI]** | Diagnóstico técnico con el id de correlación. |
| Arquitectura y Seguridad | José Curihuinca V., Antonio Vital Díaz H. (revisión) | Revisión de Arquitectura, hallazgos de seguridad, pentest. |

## 2. Horario y niveles de servicio (propuesta)
| Severidad | Descripción | Respuesta | Resolución objetivo |
|---|---|---|---|
| 1 | Sin acceso o exposición de datos | 30 min | 4 h |
| 2 | Función principal caída | 2 h | 1 día hábil |
| 3 | Error acotado | 1 día hábil | 5 días hábiles |
| 4 | Consulta o mejora | 3 días hábiles | Backlog |

Horario: lunes a viernes, 08:30–18:00 (Chile) **[TI confirma]**.

## 3. Cómo se diagnostica
1. La persona informa la hora y la pantalla, o copia el **id de la solicitud** (`id` en el mensaje de error, o encabezado `X-Request-Id`).
2. Soporte busca ese id en Log Analytics: aparece en todas las líneas de esa petición.
3. Si es de permisos: revisar grupo de Entra (rol) y áreas/monto en la pantalla Usuarios.
4. Si es de datos: consultar `GET /api/v1/auditoria` (Administra) o las vistas `bi.*`.

## 4. Cambios y versiones
- Cambios por PR a `develop`; el pipeline construye, prueba y despliega a dev; a producción solo con aprobación del ambiente `apih-prod`.
- Cada versión queda asociada a un build (número visible en la aplicación).
- Migraciones de base solo hacia adelante; reversión de la API volviendo a la revisión anterior del Container App.

## 5. Capacitación y documentación
README y documentación en SharePoint **[TI crea la carpeta]**; guía de uso en la propia aplicación.
