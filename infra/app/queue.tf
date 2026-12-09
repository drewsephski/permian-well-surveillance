# ---------------------------------------------------------------------------
# Summary job queue (closest equivalent: a Trigger.dev / Inngest background job).
# The ingest finishes fast and drops a message; the worker does the slow LLM call.
# Failed jobs retry 3 times, then land in the dead-letter queue (and raise an alarm).
# ---------------------------------------------------------------------------

resource "aws_sqs_queue" "summary_dlq" {
  name                      = "${local.name}-summary-dlq"
  message_retention_seconds = 1209600 # 14 days to inspect failures
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "summary" {
  name                       = "${local.name}-summary"
  visibility_timeout_seconds = 1800 # 6x the worker timeout, per AWS guidance
  message_retention_seconds  = 86400
  sqs_managed_sse_enabled    = true
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.summary_dlq.arn
    maxReceiveCount     = 3
  })
}

resource "aws_lambda_event_source_mapping" "worker" {
  event_source_arn        = aws_sqs_queue.summary.arn
  function_name           = aws_lambda_function.fn["worker"].arn
  batch_size              = 1
  function_response_types = ["ReportBatchItemFailures"]
  scaling_config {
    maximum_concurrency = 2 # one summary a day; never fan out LLM calls
  }
}
