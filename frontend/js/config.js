// Configuração de runtime do frontend (dev local).
//
// Em produção este arquivo é GERADO no deploy (ApiStack) com os valores reais
// de Cognito + API Gateway. Aqui ficam os valores usados no desenvolvimento
// local (`python3 -m http.server`). Preencha os campos `cognito.*` com os
// outputs do IdentityStack após o `cdk deploy` (eles só existem então).

const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

window.CONFIG = {
  API_BASE_URL: isLocal
    ? 'http://localhost:7070/api/v1'
    : 'https://SEU-DOMINIO-CLOUDFRONT.cloudfront.net/api/v1', // TODO: output ApiStack.ApiBaseUrl

  cognito: {
    region: 'us-east-1',
    userPoolId: 'us-east-1_XXXXXXXXXXXXXXXXX', // TODO: output IdentityStack.UserPoolId
    clientId: 'XXXXXXXXXXXXXXXXXXXXXXXXXX',     // TODO: output IdentityStack.UserPoolClientId
    domain: 'ai-r-coffee-<ACCOUNT_ID>.auth.us-east-1.amazoncognito.com' // TODO: output IdentityStack.CognitoDomainUrl
  },

  currency: 'BRL',
  locale: 'pt-BR',
  pageSize: 12,
  cartStorageKey: 'aircoffee.cart.v1'
};
