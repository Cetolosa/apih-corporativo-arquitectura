variable "subscription_id" {
  type        = string
  description = "Suscripción de Azure donde se despliega"
}
variable "tenant_id" {
  type        = string
  description = "Directorio (tenant) de Microsoft Entra ID de Aramark"
}
variable "entorno" {
  type        = string
  description = "dev | qa | prod"
  validation {
    condition     = contains(["dev", "qa", "prod"], var.entorno)
    error_message = "entorno debe ser dev, qa o prod."
  }
}
variable "ubicacion" {
  type    = string
  default = "brazilsouth"
}
variable "prefijo" {
  type        = string
  default     = "apih"
  description = "Prefijo de los nombres de recursos"
}
variable "etiquetas" {
  type    = map(string)
  default = {}
}

# --- identidad ---
variable "crear_grupos" {
  type        = bool
  default     = true
  description = "Crea los tres grupos de Entra (Administra, Edita, Lee). Si TI ya los tiene, ponlo en false y entrega sus object id en grupos_existentes."
}
variable "grupos_existentes" {
  type        = object({ admin = string, editor = string, lector = string })
  default     = { admin = "", editor = "", lector = "" }
  description = "Object id de los grupos de Entra cuando crear_grupos = false"
}
variable "sql_admin_object_id" {
  type        = string
  description = "Object id del grupo de Entra que administra el servidor SQL (DBA / TI). Sin contraseña de SQL: la autenticación es solo Entra."
}
variable "sql_admin_nombre" {
  type        = string
  description = "Nombre para mostrar de ese grupo"
}
variable "grupo_bi" {
  type        = string
  default     = ""
  description = "Nombre del grupo de Entra que lee las vistas de Power BI (esquema bi). Vacío = nadie."
}

# --- aplicación ---
variable "imagen_api" {
  type        = string
  default     = "mcr.microsoft.com/k8se/quickstart:latest"
  description = "Imagen inicial; el pipeline publica la real (el cambio de imagen lo hace el despliegue, no Terraform)"
}
variable "origenes_cors" {
  type        = list(string)
  default     = []
  description = "Orígenes adicionales permitidos (p. ej. dominio propio). El sitio de la SPA se agrega solo."
}
variable "dominio_spa" {
  type        = string
  default     = ""
  description = "Dominio propio de la SPA (opcional), p. ej. apih.aramark.cl"
}
variable "replicas_min" {
  type    = number
  default = 1
}
variable "replicas_max" {
  type    = number
  default = 3
}

# --- producción ---
variable "red_privada" {
  type        = bool
  default     = false
  description = "Producción: red virtual + punto de conexión privado para SQL y sin acceso público a la base"
}
variable "waf" {
  type        = bool
  default     = false
  description = "Producción: Azure Front Door Premium con WAF delante de la API"
}
variable "retencion_logs_dias" {
  type    = number
  default = 30
}
