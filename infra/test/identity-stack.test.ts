import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { FrontendStack } from '../lib/frontend-stack';
import { IdentityStack } from '../lib/identity-stack';

test('IdentityStack cria gatilho PreSignUp com retenção de logs de 14 dias', () => {
  const app = new cdk.App();
  const env = { account: '123456789012', region: 'us-east-1' };
  const frontend = new FrontendStack(app, 'AirCoffee-Frontend', { env });

  const stack = new IdentityStack(app, 'AirCoffee-Identity', {
    env,
    distribution: frontend.distribution,
  });

  const template = Template.fromStack(stack);

  // LogGroup explícito do gatilho PreSignUp (retenção 14 dias, sem `logRetention`).
  template.hasResourceProperties('AWS::Logs::LogGroup', {
    LogGroupName: '/aws/lambda/ai-r-coffee-presignup',
    RetentionInDays: 14,
  });
});
