// Configuração global de runtime usada pelos módulos sob teste (api.js e
// checkout-status.js). Espelha o que config.js + utils.js + cart.js provêm em
// produção, sem depender de network ou do DOM real.
window.CONFIG = {
  API_BASE_URL: 'https://api.example.com/api/v1',
  currency: 'BRL',
  locale: 'pt-BR',
  pageSize: 12,
  cartStorageKey: 'aircoffee.cart.v1'
};

window.Utils = {
  fmtBRL: (value) => 'R$ ' + Number(value || 0).toFixed(2).replace('.', ',')
};

window.Cart = { clear: jest.fn() };
