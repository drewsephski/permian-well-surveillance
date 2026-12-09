# What the CI deploy role may do. Scoped to resources whose names start with var.project
# wherever the AWS service supports resource-level permissions. Where it does not
# (CloudFront, API Gateway, EC2 security group creation, Describe/List calls) the action is
# allowed on "*" and noted.
#
# CI can't change its own role, and every role it creates must carry the boundary in boundary.tf.
# It has no direct access to secret values, but it does deploy the app's code, and that code reads
# the app's secrets. So treat push access to the deploy branch as access to those secrets.

locals {
  p      = var.project
  arn_rg = "${var.region}:${local.account_id}"
}

data "aws_iam_policy_document" "deploy" {
  # Terraform state for the app stack
  statement {
    sid       = "StateBucketList"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.tfstate.arn]
  }
  statement {
    sid       = "StateObjects"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.tfstate.arn}/*"]
  }

  # Static site bucket: create, configure, sync files
  statement {
    sid       = "SiteBucket"
    actions   = ["s3:*"]
    resources = ["arn:aws:s3:::${local.p}-site-*", "arn:aws:s3:::${local.p}-site-*/*"]
  }

  # Lambda functions and the SQS trigger
  statement {
    sid     = "Lambda"
    actions = ["lambda:*"]
    resources = [
      "arn:aws:lambda:${local.arn_rg}:function:${local.p}-*",
      "arn:aws:lambda:${local.arn_rg}:event-source-mapping:*",
    ]
  }
  statement {
    sid = "LambdaEventSourceMappings"
    actions = [
      "lambda:CreateEventSourceMapping",
      "lambda:GetEventSourceMapping",
      "lambda:ListEventSourceMappings",
    ]
    resources = ["*"] # create/list calls are not resource-scoped
  }

  # Execution roles for the app's own functions and scheduler. Creating a role or writing its
  # policy only works while the role carries the app boundary. Nothing here allows
  # iam:PutRolePermissionsBoundary or iam:DeleteRolePermissionsBoundary.
  statement {
    sid       = "WriteBoundedAppRoles"
    actions   = ["iam:CreateRole", "iam:PutRolePolicy"]
    resources = ["arn:aws:iam::${local.account_id}:role/${local.p}-*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PermissionsBoundary"
      values   = [aws_iam_policy.app_boundary.arn]
    }
  }
  statement {
    sid = "AppRoles"
    actions = [
      "iam:DeleteRole", "iam:GetRole", "iam:UpdateRole",
      "iam:UpdateAssumeRolePolicy", "iam:TagRole", "iam:UntagRole",
      "iam:GetRolePolicy", "iam:DeleteRolePolicy",
      "iam:ListRolePolicies", "iam:ListAttachedRolePolicies", "iam:ListInstanceProfilesForRole",
    ]
    resources = ["arn:aws:iam::${local.account_id}:role/${local.p}-*"]
  }
  statement {
    sid       = "PassAppRoles"
    actions   = ["iam:PassRole"]
    resources = ["arn:aws:iam::${local.account_id}:role/${local.p}-*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["lambda.amazonaws.com", "scheduler.amazonaws.com"]
    }
  }
  statement {
    sid       = "RdsServiceLinkedRole"
    actions   = ["iam:CreateServiceLinkedRole"]
    resources = ["arn:aws:iam::${local.account_id}:role/aws-service-role/rds.amazonaws.com/*"]
    condition {
      test     = "StringEquals"
      variable = "iam:AWSServiceName"
      values   = ["rds.amazonaws.com"]
    }
  }
  statement {
    sid       = "NeverTouchTheDeployRole"
    effect    = "Deny"
    actions   = ["iam:*"]
    resources = [aws_iam_role.deploy.arn]
  }

  # Postgres
  statement {
    sid     = "Rds"
    actions = ["rds:*"]
    resources = [
      "arn:aws:rds:${local.arn_rg}:db:${local.p}-*",
      "arn:aws:rds:${local.arn_rg}:pg:${local.p}-*",
      "arn:aws:rds:${local.arn_rg}:subgrp:${local.p}-*",
    ]
  }
  statement {
    sid       = "RdsDescribe"
    actions   = ["rds:Describe*", "rds:ListTagsForResource"]
    resources = ["*"]
  }
  statement {
    # RDS creates and rotates its managed master-password secret (named rds!...).
    sid       = "RdsManagedSecret"
    actions   = ["secretsmanager:CreateSecret", "secretsmanager:TagResource", "secretsmanager:RotateSecret", "secretsmanager:DescribeSecret", "secretsmanager:DeleteSecret"]
    resources = ["arn:aws:secretsmanager:${local.arn_rg}:secret:rds!*"]
  }
  statement {
    sid       = "KmsDescribe"
    actions   = ["kms:DescribeKey"]
    resources = ["*"]
  }

  # Security group for Postgres in the default VPC
  statement {
    sid       = "Ec2Describe"
    actions   = ["ec2:Describe*"]
    resources = ["*"]
  }
  statement {
    sid       = "Ec2CreateSecurityGroup"
    actions   = ["ec2:CreateSecurityGroup", "ec2:CreateTags"]
    resources = ["*"] # creation cannot be scoped by name
  }
  statement {
    sid = "Ec2ManageOwnSecurityGroups"
    actions = [
      "ec2:DeleteSecurityGroup",
      "ec2:AuthorizeSecurityGroupIngress", "ec2:AuthorizeSecurityGroupEgress",
      "ec2:RevokeSecurityGroupIngress", "ec2:RevokeSecurityGroupEgress",
      "ec2:ModifySecurityGroupRules", "ec2:UpdateSecurityGroupRuleDescriptionsIngress",
    ]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "aws:ResourceTag/Project"
      values   = ["permian-well-surveillance"]
    }
  }

  # Queue, schedule, secrets (metadata only), logs, alarms, alerts topic
  statement {
    sid       = "Sqs"
    actions   = ["sqs:*"]
    resources = ["arn:aws:sqs:${local.arn_rg}:${local.p}-*"]
  }
  statement {
    sid       = "Scheduler"
    actions   = ["scheduler:*"]
    resources = ["arn:aws:scheduler:${local.arn_rg}:schedule/default/${local.p}-*"]
  }
  statement {
    # Create/describe/delete the secret containers. No GetSecretValue/PutSecretValue:
    # You set the Anthropic key yourself with the CLI, so it never passes through CI.
    sid = "AppSecretsMetadata"
    actions = [
      "secretsmanager:CreateSecret", "secretsmanager:DescribeSecret", "secretsmanager:DeleteSecret",
      "secretsmanager:UpdateSecret", "secretsmanager:TagResource", "secretsmanager:UntagResource",
      "secretsmanager:GetResourcePolicy",
    ]
    resources = ["arn:aws:secretsmanager:${local.arn_rg}:secret:${local.p}/*"]
  }
  statement {
    sid     = "Logs"
    actions = ["logs:*"]
    resources = [
      "arn:aws:logs:${local.arn_rg}:log-group:/aws/lambda/${local.p}-*",
      "arn:aws:logs:${local.arn_rg}:log-group:/aws/lambda/${local.p}-*:*",
    ]
  }
  statement {
    sid       = "LogsDescribe"
    actions   = ["logs:DescribeLogGroups", "logs:ListTagsForResource"]
    resources = ["*"]
  }
  statement {
    sid       = "Alarms"
    actions   = ["cloudwatch:PutMetricAlarm", "cloudwatch:DeleteAlarms", "cloudwatch:TagResource", "cloudwatch:UntagResource", "cloudwatch:ListTagsForResource"]
    resources = ["arn:aws:cloudwatch:${local.arn_rg}:alarm:${local.p}-*"]
  }
  statement {
    sid       = "AlarmsDescribe"
    actions   = ["cloudwatch:DescribeAlarms"]
    resources = ["*"]
  }
  statement {
    sid       = "AlertsTopic"
    actions   = ["sns:*"]
    resources = ["arn:aws:sns:${local.arn_rg}:${local.p}-*"]
  }

  # HTTP API and CDN: neither supports name-based scoping at creation time
  statement {
    sid     = "ApiGateway"
    actions = ["apigateway:GET", "apigateway:POST", "apigateway:PUT", "apigateway:PATCH", "apigateway:DELETE", "apigateway:TagResource", "apigateway:UntagResource"]
    resources = [
      "arn:aws:apigateway:${var.region}::/apis",
      "arn:aws:apigateway:${var.region}::/apis/*",
      "arn:aws:apigateway:${var.region}::/tags/*",
    ]
  }
  statement {
    sid = "CloudFront"
    actions = [
      "cloudfront:CreateDistribution", "cloudfront:CreateDistributionWithTags", "cloudfront:UpdateDistribution",
      "cloudfront:DeleteDistribution", "cloudfront:GetDistribution", "cloudfront:GetDistributionConfig",
      "cloudfront:TagResource", "cloudfront:UntagResource", "cloudfront:ListTagsForResource",
      "cloudfront:CreateInvalidation", "cloudfront:GetInvalidation",
      "cloudfront:CreateOriginAccessControl", "cloudfront:GetOriginAccessControl",
      "cloudfront:UpdateOriginAccessControl", "cloudfront:DeleteOriginAccessControl",
      "cloudfront:ListCachePolicies", "cloudfront:GetCachePolicy",
      "cloudfront:ListOriginRequestPolicies", "cloudfront:GetOriginRequestPolicy",
      "cloudfront:ListResponseHeadersPolicies", "cloudfront:GetResponseHeadersPolicy",
    ]
    resources = ["*"]
  }
}
