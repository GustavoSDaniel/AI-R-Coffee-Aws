import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import { Construct } from 'constructs';
import * as path from 'path';

export class FrontendStack extends cdk.Stack {
    public readonly bucket: s3.Bucket;
    public readonly distribution: cloudfront.Distribution;

    constructor(scope: Construct, id: string, props?: cdk.StackProps) {
        super(scope, id, props);

        this.bucket = new s3.Bucket(this, 'SiteBucket', {
            blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
            encryption: s3.BucketEncryption.S3_MANAGED,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
            autoDeleteObjects: true,
        });

        this.distribution = new cloudfront.Distribution(this, 'SiteDistribution', {
            defaultRootObject: 'index.html',
            defaultBehavior: {
                origin: origins.S3BucketOrigin.withOriginAccessControl(this.bucket),
                viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
            },
        });

        new s3deploy.BucketDeployment(this, 'DeploySite', {
            sources: [
                s3deploy.Source.asset(path.join(__dirname, '../../frontend'), {
                    // config.js é gerado no deploy pela ApiStack; node_modules e
                    // test/ são dependências de desenvolvimento (Jest) que não
                    // pertencem ao site e inflam o asset para ~214 MB.
                    exclude: ['js/config.js', 'node_modules/**', 'test/**'],
                }),
            ],
            destinationBucket: this.bucket,
            // Sem invalidação do CloudFront: o SCP da organização nega
            // cloudfront:CreateInvalidation (p-cwpx03lm), o que deixava esta stack
            // presa em UPDATE_ROLLBACK_FAILED. O deploy sobe os arquivos ao S3; o
            // CloudFront segue servindo a versão em cache até o TTL expirar.
            // Sem prune: o config.js (gerado pela ApiStack) não faz parte desta
            // origem, então o prune apagaria-o em todo re-deploy deste stack.
            prune: false,
        });

        new cdk.CfnOutput(this, 'SiteUrl', {
            value: `https://${this.distribution.distributionDomainName}`,
        });
    }
}