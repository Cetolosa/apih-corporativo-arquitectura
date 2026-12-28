output "api_url" {
  value = var.waf ? "https://${azurerm_cdn_frontdoor_endpoint.api[0].host_name}" : "https://${azurerm_container_app.api.ingress[0].fqdn}"
}
output "spa_url" {
  value = local.origen_spa
}
output "spa_nombre" {
  value = azurerm_static_web_app.spa.name
}
output "entra_spa_client_id" {
  value = azuread_application.spa.client_id
}
output "entra_api_client_id" {
  value = azuread_application.api.client_id
}
output "entra_api_audiencia" {
  value = azuread_application.api.client_id
}
output "entra_api_scope" {
  value = "api://${azuread_application.api.client_id}/api.acceso"
}
output "entra_tenant_id" {
  value = var.tenant_id
}
output "grupos_entra" {
  value = local.grupos
}
output "acr_servidor" {
  value = azurerm_container_registry.acr.login_server
}
output "container_app" {
  value = azurerm_container_app.api.name
}
output "resource_group" {
  value = azurerm_resource_group.rg.name
}
output "sql_servidor" {
  value = azurerm_mssql_server.sql.fully_qualified_domain_name
}
output "sql_base" {
  value = azurerm_mssql_database.db.name
}
output "identidad_api_nombre" {
  value       = azurerm_user_assigned_identity.api.name
  description = "Pasar a tools/migrar.mjs como --var IDENTIDAD_API=<este valor>"
}

output "job_tenedores" {
  value = azurerm_container_app_job.tenedores.name
}
