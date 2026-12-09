variable "region" {
  type    = string
  default = "us-east-1"
}

variable "project" {
  description = "Prefix for resource names (must match the bootstrap stack)."
  type        = string
  default     = "pws"
}

variable "lambda_zip" {
  description = "Path to the Lambda package built by backend/scripts/build_lambda.sh."
  type        = string
  default     = "../../backend/build/lambda.zip"
}

variable "claude_model" {
  type    = string
  default = "claude-opus-5-5"
}

variable "ingest_schedule" {
  description = "When the daily ingest runs (EventBridge Scheduler cron, in ingest_timezone)."
  type        = string
  default     = "cron(0 6 * * ? *)"
}

variable "ingest_timezone" {
  type    = string
  default = "America/Chicago"
}

variable "db_instance_class" {
  description = "db.t4g.micro is free-tier eligible (750 instance hours a month)."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_deletion_protection" {
  description = "Leave false for a demo you may want to tear down; set true for anything real."
  type        = bool
  default     = false
}

variable "alarm_email" {
  description = "Optional email for CloudWatch alarm notifications (you'll get a confirmation email)."
  type        = string
  default     = ""
}
