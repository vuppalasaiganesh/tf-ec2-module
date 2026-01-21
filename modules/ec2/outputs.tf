output "instance_id" {
  value       = aws_instance.this.id
  description = "EC2 Instance ID"
}

output "public_ip" {
  value       = aws_instance.this.public_ip
  description = "Public IP (if assigned)"
}

output "private_ip" {
  value       = aws_instance.this.private_ip
  description = "Private IP"
}

output "security_group_id" {
  value       = aws_security_group.ssh.id
  description = "Security group ID"
}
