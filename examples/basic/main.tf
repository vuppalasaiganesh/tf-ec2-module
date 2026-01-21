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
  region = var.aws_region
}

variable "aws_region" {
  type        = string
  description = "AWS region"
}

variable "name" {
  type        = string
  description = "Name tag for the instance"
}

variable "instance_type" {
  type        = string
  description = "Instance type"
  default     = "t4g.micro"
}

variable "key_name" {
  type        = string
  description = "Existing EC2 key pair name"
}

variable "allowed_ssh_cidr" {
  type        = string
  description = "CIDR allowed to SSH (your_public_ip/32)"
}

variable "tags" {
  type        = map(string)
  description = "Tags"
  default     = {}
}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

# Amazon Linux 2023 ARM64 AMI (works great with t4g.*)
data "aws_ami" "al2023_arm" {
  most_recent = true
  owners      = ["amazon"]

  filter {
    name   = "name"
    values = ["al2023-ami-*-arm64"]
  }
}

module "ec2" {
  source           = "../../modules/ec2"
  name             = var.name
  ami              = data.aws_ami.al2023_arm.id
  instance_type    = var.instance_type
  subnet_id        = data.aws_subnets.default.ids[0]
  vpc_id           = data.aws_vpc.default.id
  key_name         = var.key_name
  allowed_ssh_cidr = var.allowed_ssh_cidr
  tags             = var.tags
}

output "instance_id" { value = module.ec2.instance_id }
output "public_ip"   { value = module.ec2.public_ip }
output "private_ip"  { value = module.ec2.private_ip }
