# Anthropic API key (closest equivalent: a Vercel environment variable marked sensitive).
# Terraform creates the empty secret only. The value never goes through Terraform state,
# git or CI: you set it once with `aws secretsmanager put-secret-value` (see docs/AWS-SETUP.md).
# Until it is set, the worker writes the rule-based summary instead.
resource "aws_secretsmanager_secret" "anthropic" {
  name                    = "${local.name}/anthropic-api-key"
  description             = "Anthropic API key for the morning summary worker"
  recovery_window_in_days = 0 # demo: allow immediate re-create after destroy
}
