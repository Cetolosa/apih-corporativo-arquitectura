terraform {
  required_version = ">= 1.6.0"
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.10" }
    azuread = { source = "hashicorp/azuread", version = "~> 3.0" }
    random  = { source = "hashicorp/random", version = "~> 3.6" }
  }
  # El estado remoto se configura al inicializar (no hay datos de la cuenta en el repositorio):
  #   terraform init -backend-config="resource_group_name=…" -backend-config="storage_account_name=…" -backend-config="container_name=tfstate" -backend-config="key=apih-<entorno>.tfstate"
  backend "azurerm" {
    use_azuread_auth = true
  }
}
provider "azurerm" {
  features {}
  subscription_id     = var.subscription_id
  storage_use_azuread = true
}
provider "azuread" {
  tenant_id = var.tenant_id
}
