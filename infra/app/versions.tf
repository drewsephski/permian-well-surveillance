terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
  # Partial config: bucket/key/region come from backend.hcl (see backend.hcl.example).
  # use_lockfile stores a lock object next to the state, so no DynamoDB table is needed.
  backend "s3" {}
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project   = "permian-well-surveillance"
      ManagedBy = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  name       = var.project
  account_id = data.aws_caller_identity.current.account_id

  # Created by infra/bootstrap. The deploy role can only create roles that carry it.
  role_boundary_arn = "arn:aws:iam::${local.account_id}:policy/${var.project}-app-boundary"
}
