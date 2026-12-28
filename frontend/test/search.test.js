// Teste de integração da busca semântica no frontend (Desafio 2).
//
// Carrega utils.js e app.js de verdade em jsdom, com Auth/Cart/Api mockados, e
// verifica: debounce de 300ms, reordenação da grade pela resposta da Lambda,
// fallback para o filtro local quando a API falha, rótulo "busca inteligente" e
// a acessibilidade (aria-live) do status.
const fs = require('fs');
const path = require('path');

const utilsSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'utils.js'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

const PRODUCTS = [
  { id: 'a', name: 'Prensa Francesa de Vidro', categoryId: 'c1', description: 'Cafeteira', price: 149.9, unitMeasure: 'UN', imageUrl: '' },
  { id: 'b', name: 'Moedor Manual de Cerâmica', categoryId: 'c1', description: 'Moedor', price: 189.9, unitMeasure: 'UN', imageUrl: '' },
];

describe('busca semântica no front (app.js)', () => {
  let semanticSearch;

  beforeAll(() => {
    // jsdom não implementa scrollTo; o app.js chama isso no roteamento.
    window.scrollTo = () => {};

    document.body.innerHTML = `
      <span id="year"></span>
      <nav id="category-nav"></nav>
      <div id="auth-area"></div>
      <span id="cart-count"></span>
      <div id="app"></div>`;

    // Utils completo (debounce, escapeHtml, normalize, slugify, fmtBRL, …).
    window.eval(utilsSource);

    window.Auth = {
      init: jest.fn().mockResolvedValue(false),
      isAuthenticated: jest.fn(() => false),
      userLabel: jest.fn(() => ''),
      logout: jest.fn(),
      login: jest.fn(),
      ensureToken: jest.fn(),
      consumePostLoginRedirect: jest.fn(() => null),
      available: jest.fn(() => false),
    };
    window.Cart = { count: jest.fn(() => 0) };

    semanticSearch = jest.fn();
    window.Api = {
      getAllActiveProducts: jest.fn().mockResolvedValue(PRODUCTS),
      getCategories: jest.fn().mockResolvedValue([]),
      searchProducts: jest.fn().mockResolvedValue([]),
      semanticSearch,
    };

    window.eval(appSource);
  });

  async function flush() {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }

  beforeEach(() => {
    jest.useFakeTimers();
    // Reseta o estado semântico e o termo entre testes (o app.js só é carregado uma vez).
    window.App.searchTerm = '';
    window.App.semanticStatus = 'idle';
    window.App.semanticOrder = [];
    window.App.semanticTerm = '';
    semanticSearch.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('o status é acessível (aria-live) e o rótulo de busca inteligente existe', async () => {
    await flush();

    const status = document.querySelector('#search-status');
    expect(status).toBeTruthy();
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('role')).toBe('status');

    const badge = document.querySelector('#search-badge');
    expect(badge).toBeTruthy();
    expect(badge.textContent).toBe('busca inteligente');
  });

  test('debounce de 300ms e reordena a grade pela resposta semântica', async () => {
    await flush();

    const input = document.querySelector('#search-input');

    // Digita duas vezes em sequência (só a última deve disparar a Lambda).
    input.value = 'moe';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.value = 'moedor';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));

    semanticSearch.mockResolvedValue({ results: [{ id: 'b', score: 0.9 }], mode: 'hybrid' });

    expect(semanticSearch).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(300);
    await flush();

    expect(semanticSearch).toHaveBeenCalledTimes(1);
    expect(semanticSearch).toHaveBeenCalledWith('moedor', 20);

    // A grade foi reordenada: o Moedor (id 'b') veio primeiro, por relevância.
    const titles = [...document.querySelectorAll('#grid-root .card-title')].map((a) => a.textContent);
    expect(titles[0]).toBe('Moedor Manual de Cerâmica');

    const badge = document.querySelector('#search-badge');
    expect(badge.hidden).toBe(false);
  });

  test('falha da busca semântica cai para o filtro local, sem badge', async () => {
    await flush();

    const input = document.querySelector('#search-input');
    input.value = 'prensa';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));

    semanticSearch.mockRejectedValue(new Error('offline'));

    await jest.advanceTimersByTimeAsync(300);
    await flush();

    // Sem badge e com mensagem de fallback.
    expect(document.querySelector('#search-badge').hidden).toBe(true);
    expect(document.querySelector('#search-status').textContent).toContain('busca local');

    // Filtro local (por nome) ainda mostra o produto correspondente.
    const titles = [...document.querySelectorAll('#grid-root .card-title')].map((a) => a.textContent);
    expect(titles).toContain('Prensa Francesa de Vidro');
  });
});
