locals {
  p         = "${var.prefijo}-${var.entorno}"
  p_corto   = replace("${var.prefijo}${var.entorno}", "-", "")
  etiquetas = merge({ aplicacion = "apih", entorno = var.entorno, gestionado_por = "terraform" }, var.etiquetas)
  prod      = var.entorno == "prod"
  grupos = var.crear_grupos ? {
    admin  = azuread_group.g["admin"].object_id
    editor = azuread_group.g["editor"].object_id
    lector = azuread_group.g["lector"].object_id
  } : var.grupos_existentes
  origen_spa = "https://${azurerm_static_web_app.spa.default_host_name}"
  origenes   = distinct(concat([local.origen_spa], var.dominio_spa == "" ? [] : ["https://${var.dominio_spa}"], var.origenes_cors))
}

resource "random_string" "sufijo" {
  length  = 5
  upper   = false
  special = false
}

resource "azurerm_resource_group" "rg" {
  name     = "rg-${local.p}"
  location = var.ubicacion
  tags     = local.etiquetas
}

# ---------------------------------------------------------------- observabilidad
resource "azurerm_log_analytics_workspace" "logs" {
  name                = "log-${local.p}"
  location            = azurerm_resource_group.rg.location
  resource_group_name = azurerm_resource_group.rg.name
  sku                 = "PerGB2018"
  retention_in_days   = var.retencion_logs_dias
  tags                = local.etiquetas
}

# ---------------------------------------------------------------- identidad de la API (sin secretos)
resource "azurerm_user_assigned_identity" "api" {
  name                = "id-${local.p}-api"
  location            = azurerm_resource_group.rg.location
  resource_group_name = azurerm_resource_group.rg.name
  tags                = local.etiquetas
}

resource "azurerm_container_registry" "acr" {
  name                   = "acr${local.p_corto}${random_string.sufijo.result}"
  location               = azurerm_resource_group.rg.location
  resource_group_name    = azurerm_resource_group.rg.name
  sku                    = "Basic"
  admin_enabled          = false
  anonymous_pull_enabled = false
  tags                   = local.etiquetas
}
resource "azurerm_role_assignment" "acr_pull" {
  scope                = azurerm_container_registry.acr.id
  role_definition_name = "AcrPull"
  principal_id         = azurerm_user_assigned_identity.api.principal_id
}

# ---------------------------------------------------------------- red (producción)
resource "azurerm_virtual_network" "vnet" {
  count               = var.red_privada ? 1 : 0
  name                = "vnet-${local.p}"
  location            = azurerm_resource_group.rg.location
  resource_group_name = azurerm_resource_group.rg.name
  address_space       = ["10.40.0.0/16"]
  tags                = local.etiquetas
}
resource "azurerm_subnet" "apps" {
  count                = var.red_privada ? 1 : 0
  name                 = "snet-apps"
  resource_group_name  = azurerm_resource_group.rg.name
  virtual_network_name = azurerm_virtual_network.vnet[0].name
  address_prefixes     = ["10.40.0.0/23"]
  delegation {
    name = "container-apps"
    service_delegation {
      name    = "Microsoft.App/environments"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
}
resource "azurerm_subnet" "datos" {
  count                = var.red_privada ? 1 : 0
  name                 = "snet-datos"
  resource_group_name  = azurerm_resource_group.rg.name
  virtual_network_name = azurerm_virtual_network.vnet[0].name
  address_prefixes     = ["10.40.2.0/24"]
}
resource "azurerm_private_dns_zone" "sql" {
  count               = var.red_privada ? 1 : 0
  name                = "privatelink.database.windows.net"
  resource_group_name = azurerm_resource_group.rg.name
  tags                = local.etiquetas
}
resource "azurerm_private_dns_zone_virtual_network_link" "sql" {
  count                 = var.red_privada ? 1 : 0
  name                  = "enlace-sql"
  resource_group_name   = azurerm_resource_group.rg.name
  private_dns_zone_name = azurerm_private_dns_zone.sql[0].name
  virtual_network_id    = azurerm_virtual_network.vnet[0].id
}
resource "azurerm_private_endpoint" "sql" {
  count               = var.red_privada ? 1 : 0
  name                = "pe-${local.p}-sql"
  location            = azurerm_resource_group.rg.location
  resource_group_name = azurerm_resource_group.rg.name
  subnet_id           = azurerm_subnet.datos[0].id
  private_service_connection {
    name                           = "sql"
    private_connection_resource_id = azurerm_mssql_server.sql.id
    subresource_names              = ["sqlServer"]
    is_manual_connection           = false
  }
  private_dns_zone_group {
    name                 = "sql"
    private_dns_zone_ids = [azurerm_private_dns_zone.sql[0].id]
  }
  tags = local.etiquetas
}

# ---------------------------------------------------------------- base de datos (solo autenticación Entra)
resource "azurerm_mssql_server" "sql" {
  name                          = "sql-${local.p}-${random_string.sufijo.result}"
  location                      = azurerm_resource_group.rg.location
  resource_group_name           = azurerm_resource_group.rg.name
  version                       = "12.0"
  minimum_tls_version           = "1.2"
  public_network_access_enabled = !var.red_privada
  azuread_administrator {
    login_username              = var.sql_admin_nombre
    object_id                   = var.sql_admin_object_id
    tenant_id                   = var.tenant_id
    azuread_authentication_only = true
  }
  tags = local.etiquetas
}
# Sin red privada (dev/qa) solo se permiten los servicios de Azure; en producción no hay acceso público.
resource "azurerm_mssql_firewall_rule" "azure" {
  count            = var.red_privada ? 0 : 1
  name             = "servicios-de-azure"
  server_id        = azurerm_mssql_server.sql.id
  start_ip_address = "0.0.0.0"
  end_ip_address   = "0.0.0.0"
}
resource "azurerm_mssql_database" "db" {
  name                        = "apih"
  server_id                   = azurerm_mssql_server.sql.id
  collation                   = "Modern_Spanish_CI_AS"
  sku_name                    = local.prod ? "GP_Gen5_2" : "GP_S_Gen5_1"
  min_capacity                = local.prod ? null : 0.5
  auto_pause_delay_in_minutes = local.prod ? null : 60
  zone_redundant              = local.prod
  max_size_gb                 = local.prod ? 32 : 8
  storage_account_type        = local.prod ? "Zone" : "Local"
  short_term_retention_policy {
    retention_days           = local.prod ? 35 : 7
    backup_interval_in_hours = 12
  }
  dynamic "long_term_retention_policy" {
    for_each = local.prod ? [1] : []
    content {
      weekly_retention  = "P4W"
      monthly_retention = "P12M"
      yearly_retention  = "P5Y"
      week_of_year      = 1
    }
  }
  tags = local.etiquetas
}
resource "azurerm_mssql_server_extended_auditing_policy" "auditoria" {
  server_id              = azurerm_mssql_server.sql.id
  log_monitoring_enabled = true
}
resource "azurerm_monitor_diagnostic_setting" "sql_auditoria" {
  name                       = "auditoria-sql"
  target_resource_id         = "${azurerm_mssql_server.sql.id}/databases/master"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.logs.id
  enabled_log { category = "SQLSecurityAuditEvents" }
}

# ---------------------------------------------------------------- API (Azure Container Apps)
resource "azurerm_container_app_environment" "env" {
  name                       = "cae-${local.p}"
  location                   = azurerm_resource_group.rg.location
  resource_group_name        = azurerm_resource_group.rg.name
  log_analytics_workspace_id = azurerm_log_analytics_workspace.logs.id
  infrastructure_subnet_id   = var.red_privada ? azurerm_subnet.apps[0].id : null
  tags                       = local.etiquetas
}

resource "azurerm_container_app" "api" {
  name                         = "ca-${local.p}-api"
  container_app_environment_id = azurerm_container_app_environment.env.id
  resource_group_name          = azurerm_resource_group.rg.name
  revision_mode                = "Single"
  tags                         = local.etiquetas

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.api.id]
  }
  registry {
    server   = azurerm_container_registry.acr.login_server
    identity = azurerm_user_assigned_identity.api.id
  }
  ingress {
    external_enabled = true
    target_port      = 8080
    transport        = "auto"
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }
  template {
    min_replicas = var.replicas_min
    max_replicas = var.replicas_max
    http_scale_rule {
      name                = "http"
      concurrent_requests = "50"
    }
    container {
      name   = "api"
      image  = var.imagen_api
      cpu    = 0.5
      memory = "1Gi"
      env {
        name  = "APIH_ENTORNO"
        value = var.entorno
      }
      env {
        name  = "APIH_AUTH"
        value = "entra"
      }
      env {
        name  = "APIH_ALMACEN"
        value = "azuresql"
      }
      env {
        name  = "ENTRA_TENANT_ID"
        value = var.tenant_id
      }
      env {
        name  = "ENTRA_API_AUDIENCIA"
        value = azuread_application.api.client_id
      }
      env {
        name  = "ENTRA_GRUPO_ADMIN"
        value = local.grupos.admin
      }
      env {
        name  = "ENTRA_GRUPO_EDITOR"
        value = local.grupos.editor
      }
      env {
        name  = "ENTRA_GRUPO_LECTOR"
        value = local.grupos.lector
      }
      env {
        name  = "APIH_CORS_ORIGENES"
        value = join(",", local.origenes)
      }
      env {
        name  = "SQL_SERVIDOR"
        value = azurerm_mssql_server.sql.fully_qualified_domain_name
      }
      env {
        name  = "SQL_BASE"
        value = azurerm_mssql_database.db.name
      }
      env {
        name  = "SQL_IDENTIDAD_ADMINISTRADA"
        value = "true"
      }
      env {
        name  = "AZURE_CLIENT_ID"
        value = azurerm_user_assigned_identity.api.client_id
      }
      env {
        name  = "APIH_FRONTDOOR_ID"
        value = var.waf ? azurerm_cdn_frontdoor_profile.fd[0].resource_guid : ""
      }
      liveness_probe {
        transport = "HTTP"
        path      = "/salud"
        port      = 8080
      }
      readiness_probe {
        transport = "HTTP"
        path      = "/listo"
        port      = 8080
      }
    }
  }
  lifecycle {
    # la imagen la publica el pipeline de despliegue
    ignore_changes = [template[0].container[0].image]
  }
  depends_on = [azurerm_role_assignment.acr_pull]
}

# ---------------------------------------------------------------- Tarea diaria: tenedores de la cartera (V031)
# La semana en curso cambia con el día. Corre de madrugada en Chile (el cron va en UTC) y usa la misma imagen e identidad que la API.
resource "azurerm_container_app_job" "tenedores" {
  name                         = "caj-${local.p}-tenedores"
  location                     = azurerm_resource_group.rg.location
  container_app_environment_id = azurerm_container_app_environment.env.id
  resource_group_name          = azurerm_resource_group.rg.name
  replica_timeout_in_seconds   = 14400
  replica_retry_limit          = 1
  tags                         = local.etiquetas

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.api.id]
  }
  registry {
    server   = azurerm_container_registry.acr.login_server
    identity = azurerm_user_assigned_identity.api.id
  }
  schedule_trigger_config {
    cron_expression          = "30 4 * * *"
    parallelism              = 1
    replica_completion_count = 1
  }
  template {
    container {
      name    = "tenedores"
      image   = var.imagen_api
      command = ["node", "dist/tools/tenedores.js"]
      cpu     = 0.5
      memory  = "1Gi"
      env {
        name  = "APIH_ENTORNO"
        value = var.entorno
      }
      env {
        name  = "APIH_AUTH"
        value = "entra"
      }
      env {
        name  = "APIH_ALMACEN"
        value = "azuresql"
      }
      env {
        name  = "ENTRA_TENANT_ID"
        value = var.tenant_id
      }
      env {
        name  = "ENTRA_API_AUDIENCIA"
        value = azuread_application.api.client_id
      }
      env {
        name  = "ENTRA_GRUPO_ADMIN"
        value = local.grupos.admin
      }
      env {
        name  = "ENTRA_GRUPO_EDITOR"
        value = local.grupos.editor
      }
      env {
        name  = "ENTRA_GRUPO_LECTOR"
        value = local.grupos.lector
      }
      env {
        name  = "SQL_SERVIDOR"
        value = azurerm_mssql_server.sql.fully_qualified_domain_name
      }
      env {
        name  = "SQL_BASE"
        value = azurerm_mssql_database.db.name
      }
      env {
        name  = "SQL_IDENTIDAD_ADMINISTRADA"
        value = "true"
      }
      env {
        name  = "AZURE_CLIENT_ID"
        value = azurerm_user_assigned_identity.api.client_id
      }
    }
  }
  lifecycle {
    # la imagen la publica el pipeline de despliegue, igual que la de la API
    ignore_changes = [template[0].container[0].image]
  }
  depends_on = [azurerm_role_assignment.acr_pull]
}

# ---------------------------------------------------------------- SPA (Azure Static Web Apps)
resource "azurerm_static_web_app" "spa" {
  name                = "swa-${local.p}"
  location            = "eastus2" # Static Web Apps solo existe en algunas regiones; el contenido es global
  resource_group_name = azurerm_resource_group.rg.name
  sku_tier            = "Standard"
  sku_size            = "Standard"
  tags                = local.etiquetas
}
resource "azurerm_static_web_app_custom_domain" "spa" {
  count             = var.dominio_spa == "" ? 0 : 1
  static_web_app_id = azurerm_static_web_app.spa.id
  domain_name       = var.dominio_spa
  validation_type   = "cname-delegation"
}

# ---------------------------------------------------------------- producción: Front Door Premium + WAF
resource "azurerm_cdn_frontdoor_profile" "fd" {
  count               = var.waf ? 1 : 0
  name                = "fd-${local.p}"
  resource_group_name = azurerm_resource_group.rg.name
  sku_name            = "Premium_AzureFrontDoor"
  tags                = local.etiquetas
}
resource "azurerm_cdn_frontdoor_endpoint" "api" {
  count                    = var.waf ? 1 : 0
  name                     = "api-${local.p}-${random_string.sufijo.result}"
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.fd[0].id
}
resource "azurerm_cdn_frontdoor_origin_group" "api" {
  count                    = var.waf ? 1 : 0
  name                     = "api"
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.fd[0].id
  load_balancing {}
  health_probe {
    path                = "/salud"
    protocol            = "Https"
    request_type        = "GET"
    interval_in_seconds = 60
  }
}
resource "azurerm_cdn_frontdoor_origin" "api" {
  count                          = var.waf ? 1 : 0
  name                           = "container-app"
  cdn_frontdoor_origin_group_id  = azurerm_cdn_frontdoor_origin_group.api[0].id
  enabled                        = true
  host_name                      = azurerm_container_app.api.ingress[0].fqdn
  origin_host_header             = azurerm_container_app.api.ingress[0].fqdn
  certificate_name_check_enabled = true
  https_port                     = 443
}
resource "azurerm_cdn_frontdoor_route" "api" {
  count                         = var.waf ? 1 : 0
  name                          = "api"
  cdn_frontdoor_endpoint_id     = azurerm_cdn_frontdoor_endpoint.api[0].id
  cdn_frontdoor_origin_group_id = azurerm_cdn_frontdoor_origin_group.api[0].id
  cdn_frontdoor_origin_ids      = [azurerm_cdn_frontdoor_origin.api[0].id]
  supported_protocols           = ["Https"]
  patterns_to_match             = ["/*"]
  forwarding_protocol           = "HttpsOnly"
  https_redirect_enabled        = true
  link_to_default_domain        = true
}
resource "azurerm_cdn_frontdoor_firewall_policy" "waf" {
  count               = var.waf ? 1 : 0
  name                = "waf${local.p_corto}"
  resource_group_name = azurerm_resource_group.rg.name
  sku_name            = azurerm_cdn_frontdoor_profile.fd[0].sku_name
  mode                = "Prevention"
  managed_rule {
    type    = "Microsoft_DefaultRuleSet"
    version = "2.1"
    action  = "Block"
  }
  managed_rule {
    type    = "Microsoft_BotManagerRuleSet"
    version = "1.1"
    action  = "Block"
  }
  tags = local.etiquetas
}
resource "azurerm_cdn_frontdoor_security_policy" "waf" {
  count                    = var.waf ? 1 : 0
  name                     = "waf"
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.fd[0].id
  security_policies {
    firewall {
      cdn_frontdoor_firewall_policy_id = azurerm_cdn_frontdoor_firewall_policy.waf[0].id
      association {
        patterns_to_match = ["/*"]
        domain {
          cdn_frontdoor_domain_id = azurerm_cdn_frontdoor_endpoint.api[0].id
        }
      }
    }
  }
}
