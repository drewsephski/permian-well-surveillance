# Permissions boundary for every role CI creates: the most an app role can ever do, whatever
# policy CI attaches to it. Without this, "CI may create pws-* roles" would mean "CI may create
# an admin role and run code as it". The deploy role can't edit or remove the boundary.

data "aws_iam_policy_document" "app_boundary" {
  statement {
    sid       = "WriteOwnLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:${local.arn_rg}:log-group:/aws/lambda/${local.p}-*:*"]
  }
  statement {
    sid     = "ReadAppSecrets"
    actions = ["secretsmanager:GetSecretValue"]
    resources = [
      "arn:aws:secretsmanager:${local.arn_rg}:secret:${local.p}/*",
      "arn:aws:secretsmanager:${local.arn_rg}:secret:rds!*", # RDS-managed database password
    ]
  }
  statement {
    sid       = "UseAppQueues"
    actions   = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    resources = ["arn:aws:sqs:${local.arn_rg}:${local.p}-*"]
  }
  statement {
    sid       = "InvokeAppFunctions"
    actions   = ["lambda:InvokeFunction"]
    resources = ["arn:aws:lambda:${local.arn_rg}:function:${local.p}-*"]
  }
}

resource "aws_iam_policy" "app_boundary" {
  name        = "${local.p}-app-boundary"
  description = "Upper limit on what any role created by the ${local.p} deploy role can do."
  policy      = data.aws_iam_policy_document.app_boundary.json
}
