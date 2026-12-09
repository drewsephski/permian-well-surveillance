# ---------------------------------------------------------------------------
# PostgreSQL on RDS (closest equivalent: Neon / Supabase Postgres).
#
# Trade-off, on purpose: the Lambdas run OUTSIDE a VPC, so they have no fixed IPs and the
# database has to accept connections from the internet. Keeping Lambdas in a VPC would need a
# NAT gateway (~$32/month) for the worker to reach the Claude API. Instead:
#   - TLS is required (rds.force_ssl) and the app verifies the server certificate,
#   - the password is generated, stored and rotated by RDS in Secrets Manager,
#   - nothing else is exposed. For production data I'd put everything in private subnets.
# ---------------------------------------------------------------------------

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

resource "aws_db_subnet_group" "db" {
  name       = "${local.name}-db"
  subnet_ids = data.aws_subnets.default.ids
}

resource "aws_security_group" "db" {
  name        = "${local.name}-db"
  description = "Postgres for the surveillance demo (TLS required)"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "Postgres from Lambda (no fixed IPs outside a VPC)"
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_db_parameter_group" "pg17" {
  name   = "${local.name}-pg17"
  family = "postgres17"

  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
  parameter {
    name  = "log_min_duration_statement"
    value = "1000" # log queries slower than 1 s
  }
}

resource "aws_db_instance" "db" {
  identifier     = "${local.name}-db"
  engine         = "postgres"
  engine_version = "17"
  instance_class = var.db_instance_class

  allocated_storage     = 20 # free tier covers 20 GB
  max_allocated_storage = 0  # no autoscaling surprises
  storage_type          = "gp3"
  storage_encrypted     = true

  db_name                     = "pws"
  username                    = "pws_admin"
  manage_master_user_password = true # RDS generates + rotates it in Secrets Manager

  db_subnet_group_name   = aws_db_subnet_group.db.name
  vpc_security_group_ids = [aws_security_group.db.id]
  parameter_group_name   = aws_db_parameter_group.pg17.name
  publicly_accessible    = true
  multi_az               = false

  backup_retention_period      = 1
  auto_minor_version_upgrade   = true
  performance_insights_enabled = false
  deletion_protection          = var.db_deletion_protection
  skip_final_snapshot          = !var.db_deletion_protection
  final_snapshot_identifier    = var.db_deletion_protection ? "${local.name}-db-final" : null
  apply_immediately            = true
}
