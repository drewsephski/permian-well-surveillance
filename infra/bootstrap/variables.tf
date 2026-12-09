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
