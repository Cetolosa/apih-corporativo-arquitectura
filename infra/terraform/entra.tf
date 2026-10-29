# Identidad: dos registros de aplicación (API y SPA) y tres grupos. Los roles de la aplicación salen de la pertenencia a grupos; no hay contraseñas.
data "azuread_client_config" "actual" {}

resource "random_uuid" "scope_api" {}
resource "random_uuid" "rol_usuario" {}

locals {
  nombres_grupo = { admin = "Administra", editor = "Edita", lector = "Lee" }
}

resource "azuread_group" "g" {
  for_each         = var.crear_grupos ? local.nombres_grupo : {}
  display_name     = "APIH-${var.entorno}-${each.value}"
  description      = "Acceso a APIH (${var.entorno}) con el rol ${each.value}"
  security_enabled = true
  owners           = [data.azuread_client_config.actual.object_id]
}

resource "azuread_application" "api" {
  display_name     = "APIH API (${var.entorno})"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azuread_client_config.actual.object_id]
  lifecycle {
    ignore_changes = [identifier_uris] # se fija abajo con el client id, que solo existe después de crear la aplicación
  }
  # Solo viajan en el token los grupos asignados a esta aplicación (evita el exceso de grupos)
  group_membership_claims = ["ApplicationGroup"]

  api {
    requested_access_token_version = 2
    oauth2_permission_scope {
      id                         = random_uuid.scope_api.result
      value                      = "api.acceso"
      type                       = "User"
      admin_consent_display_name = "Usar APIH"
      admin_consent_description  = "Permite a la aplicación llamar a la API de APIH en nombre de la persona"
      user_consent_display_name  = "Usar APIH"
      user_consent_description   = "Permite a la aplicación llamar a la API de APIH en tu nombre"
      enabled                    = true
    }
  }
  app_role {
    id                   = random_uuid.rol_usuario.result
    allowed_member_types = ["User"]
    display_name         = "Usuario"
    description          = "Persona con acceso a APIH"
    value                = "Usuario"
    enabled              = true
  }
  optional_claims {
    access_token {
      name = "groups"
    }
  }
}
resource "azuread_application_identifier_uri" "api" {
  application_id = azuread_application.api.id
  identifier_uri = "api://${azuread_application.api.client_id}"
}
resource "azuread_service_principal" "api" {
  client_id                    = azuread_application.api.client_id
  app_role_assignment_required = true
  owners                       = [data.azuread_client_config.actual.object_id]
}
resource "azuread_app_role_assignment" "grupos" {
  for_each            = { for k, v in local.grupos : k => v if v != "" }
  app_role_id         = random_uuid.rol_usuario.result
  principal_object_id = each.value
  resource_object_id  = azuread_service_principal.api.object_id
}

resource "azuread_application" "spa" {
  display_name     = "APIH SPA (${var.entorno})"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azuread_client_config.actual.object_id]
  single_page_application {
    redirect_uris = concat(
      ["${local.origen_spa}/", "${local.origen_spa}/auth-end.html"],
      var.dominio_spa == "" ? [] : ["https://${var.dominio_spa}/", "https://${var.dominio_spa}/auth-end.html"],
      var.entorno == "dev" ? ["http://localhost:8765/"] : [],
    )
  }
  required_resource_access {
    resource_app_id = azuread_application.api.client_id
    resource_access {
      id   = random_uuid.scope_api.result
      type = "Scope"
    }
  }
}
resource "azuread_service_principal" "spa" {
  client_id = azuread_application.spa.client_id
  owners    = [data.azuread_client_config.actual.object_id]
}
# Consentimiento previo de la SPA para llamar a la API (las personas no ven pantalla de permisos)
resource "azuread_service_principal_delegated_permission_grant" "spa_api" {
  service_principal_object_id          = azuread_service_principal.spa.object_id
  resource_service_principal_object_id = azuread_service_principal.api.object_id
  claim_values                         = ["api.acceso"]
}
