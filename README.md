# tf-ec2-module

A small reusable Terraform module to create:
- 1x Security Group (SSH restricted to a CIDR)
- 1x EC2 instance

## Run the example
```bash
cd examples/basic
terraform init
terraform plan
terraform apply
```

## Module usage (snippet)
```hcl
module "ec2" {
  source           = "../../modules/ec2"
  name             = "dev-ec2"
  ami              = "ami-xxxx"
  instance_type    = "t4g.micro"
  subnet_id        = "subnet-xxxx"
  vpc_id           = "vpc-xxxx"
  key_name         = "TestDeploy"
  allowed_ssh_cidr = "76.23.55.182/32"
  tags             = { Environment="dev" }
}
```
