terraform {
  required_version = ">= 1.6.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region                      = "ap-south-1"
  access_key                  = "test"
  secret_key                  = "test"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  s3_use_path_style           = true

  endpoints {
    s3  = "http://localstack:4566"
    sqs = "http://localstack:4566"
  }
}

resource "aws_s3_bucket" "raw_event_archive" {
  bucket        = "gridwatch-raw-event-archive"
  force_destroy = true
}

resource "aws_s3_bucket_versioning" "raw_event_archive" {
  bucket = aws_s3_bucket.raw_event_archive.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_sqs_queue" "ingestion_dlq" {
  name                       = "gridwatch-ingestion-dlq"
  message_retention_seconds  = 1209600
  visibility_timeout_seconds = 30
}

output "raw_event_archive_bucket" {
  value = aws_s3_bucket.raw_event_archive.bucket
}

output "ingestion_dlq_url" {
  value = aws_sqs_queue.ingestion_dlq.url
}
