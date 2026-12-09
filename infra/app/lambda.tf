# ---------------------------------------------------------------------------
# Four Lambda functions from one zip (closest equivalent: Vercel Functions).
# Each gets its own execution role with only the permissions it needs.
# ---------------------------------------------------------------------------

locals {
  db_env = {
    DB_SECRET_ARN = aws_db_instance.db.master_user_secret[0].secret_arn
    DB_HOST       = aws_db_instance.db.address
    DB_PORT       = tostring(aws_db_instance.db.port)
    DB_NAME       = aws_db_instance.db.db_name
    DB_SSL        = "verify"
  }

  functions = {
    api = {
      handler     = "app.handlers.lambdas.api"
      timeout     = 15
      memory      = 512
      description = "FastAPI (read-only) behind API Gateway"
      env         = {}
    }
    ingest = {
      handler     = "app.handlers.lambdas.ingest"
      timeout     = 120
      memory      = 512
      description = "Daily ingest: production, alerts, queue summary job"
      env         = { SUMMARY_QUEUE_URL = aws_sqs_queue.summary.url }
    }
    worker = {
      handler     = "app.handlers.lambdas.worker"
      timeout     = 300
      memory      = 512
      description = "SQS worker: writes the AI morning summary"
      env = {
        ANTHROPIC_SECRET_ARN = aws_secretsmanager_secret.anthropic.arn
        CLAUDE_MODEL         = var.claude_model
      }
    }
    migrate = {
      handler     = "app.handlers.lambdas.migrate_handler"
      timeout     = 120
      memory      = 512
      description = "Run SQL migrations; seed on first deploy (invoked by CI)"
      env         = {}
    }
  }
}

data "aws_iam_policy_document" "lambda_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "fn" {
  for_each             = local.functions
  name                 = "${local.name}-${each.key}"
  assume_role_policy   = data.aws_iam_policy_document.lambda_trust.json
  permissions_boundary = local.role_boundary_arn
}

resource "aws_cloudwatch_log_group" "fn" {
  for_each          = local.functions
  name              = "/aws/lambda/${local.name}-${each.key}"
  retention_in_days = 14
}

# Every function: write its own logs and read the database secret.
data "aws_iam_policy_document" "fn_base" {
  for_each = local.functions
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fn[each.key].arn}:*"]
  }
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_db_instance.db.master_user_secret[0].secret_arn]
  }
  dynamic "statement" {
    for_each = each.key == "ingest" ? [1] : []
    content {
      actions   = ["sqs:SendMessage"]
      resources = [aws_sqs_queue.summary.arn]
    }
  }
  dynamic "statement" {
    for_each = each.key == "worker" ? [1] : []
    content {
      actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
      resources = [aws_sqs_queue.summary.arn]
    }
  }
  dynamic "statement" {
    for_each = each.key == "worker" ? [1] : []
    content {
      actions   = ["secretsmanager:GetSecretValue"]
      resources = [aws_secretsmanager_secret.anthropic.arn]
    }
  }
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.functions
  name     = "least-privilege"
  role     = aws_iam_role.fn[each.key].id
  policy   = data.aws_iam_policy_document.fn_base[each.key].json
}

resource "aws_lambda_function" "fn" {
  for_each = local.functions

  function_name    = "${local.name}-${each.key}"
  description      = each.value.description
  role             = aws_iam_role.fn[each.key].arn
  filename         = var.lambda_zip
  source_code_hash = filebase64sha256(var.lambda_zip)
  handler          = each.value.handler
  runtime          = "python3.13"
  architectures    = ["arm64"] # Graviton: cheaper per GB-second
  timeout          = each.value.timeout
  memory_size      = each.value.memory

  environment {
    variables = merge(local.db_env, each.value.env)
  }

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.fn[each.key].name
  }

  depends_on = [aws_iam_role_policy.fn]
}
