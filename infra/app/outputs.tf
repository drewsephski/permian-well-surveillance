output "site_url" {
  value = "https://${aws_cloudfront_distribution.site.domain_name}"
}

output "site_bucket" {
  value = aws_s3_bucket.site.bucket
}

output "distribution_id" {
  value = aws_cloudfront_distribution.site.id
}

output "api_endpoint" {
  value = aws_apigatewayv2_api.http.api_endpoint
}

output "function_names" {
  value = { for k, f in aws_lambda_function.fn : k => f.function_name }
}

output "anthropic_secret_arn" {
  description = "Put your Anthropic key here with: aws secretsmanager put-secret-value"
  value       = aws_secretsmanager_secret.anthropic.arn
}

output "db_endpoint" {
  value = aws_db_instance.db.address
}
