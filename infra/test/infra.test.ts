import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { FrontendStack } from '../lib/frontend-stack';

test('FrontendStack cria bucket S3 privado e distribuição CloudFront', () => {
  const app = new cdk.App();
  const stack = new FrontendStack(app, 'AirCoffee-Frontend', {
    env: { account: '123456789012', region: 'us-east-1' },
  });

  const template = Template.fromStack(stack);

  // Bucket S3 privado (sem acesso público)
  template.hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    },
  });

  // Distribuição CloudFront apontando para o bucket via OAC
  template.resourceCountIs('AWS::CloudFront::Distribution', 1);
  template.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: {
      DefaultRootObject: 'index.html',
    },
  });
});
