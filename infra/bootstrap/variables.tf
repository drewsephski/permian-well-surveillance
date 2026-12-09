variable "region" {
  type    = string
  default = "us-east-1"
}

variable "project" {
  description = "Short prefix for every resource name. The deploy role may only touch names starting with it."
  type        = string
  default     = "pws"
}

variable "github_repository" {
  description = "owner/name of the GitHub repo allowed to assume the deploy role."
  type        = string
  default     = "drewsephski/permian-well-surveillance"
}

variable "github_branch" {
  description = "Only workflow runs on this branch can deploy."
  type        = string
  default     = "main"
}

# GitHub puts the owner and repo IDs in the token subject for repositories created after
# July 15, 2026, so a deleted and re-registered name can't inherit this trust. Read yours with:
#   gh api repos/OWNER/REPO/actions/oidc/customization/sub --jq .sub_claim_prefix
variable "github_subject_prefix" {
  type        = string
  description = "Start of the OIDC subject claim GitHub sends for the repository."
  default     = "repo:drewsephski@147668908/permian-well-surveillance@1489321679"
}
