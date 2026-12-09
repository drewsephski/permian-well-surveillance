# Bootstrap: the few things that must exist before CI can run Terraform.
# Run once, by hand, with your own admin session (aws login). State stays local and is gitignored;
# losing it is harmless because every resource here can be re-imported.

terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project   = "permian-well-surveillance"
      ManagedBy = "terraform-bootstrap"
    }
  }
}
