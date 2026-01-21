variable "name" {
  type        = string
  description = "Name tag / prefix for resources"
}

variable "ami" {
  type        = string
  description = "AMI ID for the EC2 instance"
}

variable "instance_type" {
  type        = string
  description = "EC2 instance type (e.g., t3.micro, t4g.micro)"
}

variable "subnet_id" {
  type        = string
  description = "Subnet ID where the instance will be created"
}

variable "vpc_id" {
  type        = string
  description = "VPC ID for the security group"
}

variable "key_name" {
  type        = string
  description = "Existing EC2 Key Pair name to enable SSH"
}

variable "allowed_ssh_cidr" {
  type        = string
  description = "CIDR allowed to SSH (best practice: your_public_ip/32)"
}

variable "tags" {
  type        = map(string)
  description = "Extra tags to apply"
  default     = {}
}
