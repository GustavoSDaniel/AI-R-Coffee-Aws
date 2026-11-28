const fs = require('fs');
const path = require('path');

// Carrega o módulo sob teste no contexto global (ele lê window.CONFIG e expõe window.Api).
const apiSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'api.js'), 'utf8');
window.eval(apiSource);

const Api = window.Api;
const BASE = window.CONFIG.API_BASE_URL;

describe('Api.request', () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    delete global.fetch;
  });

  function jsonResponse(body, status = 200) {
    return {
      ok: status >= 200 && status < 300,
      status,
      text: jest.fn().mockResolvedValue(JSON.stringify(body))
    };
  }

  test('GET retorna o JSON parseado', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: 'p1', name: 'Café' }));

    const data = await Api.getProduct('p1');

    expect(fetchMock).toHaveBeenCalledWith(
      BASE + '/products/p1',
      expect.objectContaining({ method: 'GET' })
    );
    expect(data).toEqual({ id: 'p1', name: 'Café' });
  });

  test('POST envia body JSON e cabeçalho Content-Type', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ url: 'https://checkout.stripe.com' }));

    const items = [{ productId: 'p1', quantity: 2 }];
    await Api.createCheckoutSession(items, 'jwt-token');

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(BASE + '/checkout/session');
    expect(options.method).toBe('POST');
    expect(options.headers['Content-Type']).toBe('application/json');
    expect(options.headers.Authorization).toBe('Bearer jwt-token');
    expect(JSON.parse(options.body)).toEqual({ items });
  });

  test('status 204 retorna null', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204, text: jest.fn().mockResolvedValue('') });

    const data = await Api.getProduct('p1');

    expect(data).toBeNull();
  });

  test('erro HTTP retorna ApiError com mensagem do corpo', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ detail: 'Produto não encontrado' }, 404));

    await expect(Api.getProduct('nao-existe')).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      message: 'Produto não encontrado'
    });
  });

  test('falha de rede vira ApiError genérico', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(Api.getProduct('p1')).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      message: 'Não foi possível conectar ao servidor. Verifique se o backend está no ar.'
    });
  });

  test('timeout aborta e lança ApiError de demora', async () => {
    fetchMock.mockImplementation((url, options) => {
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const promise = Api.getProduct('p1');

    jest.advanceTimersByTime(15000);

    await expect(promise).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      message: 'O servidor demorou demais para responder. Tente novamente.'
    });
  });

  test('401 sem corpo devolve mensagem padrão de sessão expirada', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 401));

    await expect(Api.getProduct('p1')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Sessão expirada. Entre novamente para continuar.'
    });
  });
});

describe('Api.getAllActiveProducts', () => {
  afterEach(() => {
    delete global.fetch;
  });

  test('mescla backend + products.json sem duplicar', async () => {
    const backendItems = [
      { id: 'a', name: 'Café' },
      { id: 'b', name: 'Moedor' }
    ];

    global.fetch = jest.fn()
      // 1ª chamada: backend paginado
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue(JSON.stringify({ content: backendItems, last: true }))
      })
      // 2ª chamada: products.json local (com um duplicado + um novo)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue({ content: [{ id: 'a', name: 'Café' }, { id: 'c', name: 'Caneca' }] })
      });

    const items = await Api.getAllActiveProducts();

    expect(items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  test('usa só o catálogo local quando o backend falha', async () => {
    global.fetch = jest.fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue({ content: [{ id: 'c', name: 'Caneca' }] })
      });

    const items = await Api.getAllActiveProducts();

    expect(items.map((i) => i.id)).toEqual(['c']);
  });

  test('lança ApiError quando nenhuma fonte retorna itens', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue(JSON.stringify({ content: [], last: true }))
      })
      .mockResolvedValueOnce({ ok: false, status: 404, json: jest.fn().mockResolvedValue(null) });

    await expect(Api.getAllActiveProducts()).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Não foi possível carregar o catálogo de nenhuma fonte.'
    });
  });
});
