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

  test('envia Idempotency-Key quando informada', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ url: 'https://checkout.stripe.com/cs' }));

    await Api.createCheckoutSession([{ productId: 'p1', quantity: 1 }], 'jwt-token', 'idem-123');

    const options = fetchMock.mock.calls[0][1];
    expect(options.headers['Idempotency-Key']).toBe('idem-123');
  });

  test('não tenta de novo em 404/500', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ detail: 'não encontrado' }, 404));

    await expect(
      Api.createCheckoutSession([{ productId: 'p1', quantity: 1 }], 'jwt-token', 'idem-1')
    ).rejects.toMatchObject({ name: 'ApiError', status: 404 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('tenta de novo com backoff em 502/503/504', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: 'bad gateway' }, 502))
      .mockResolvedValueOnce(jsonResponse({ url: 'https://checkout.stripe.com/cs_ok' }));

    const onRetry = jest.fn();
    const promise = Api.createCheckoutSession(
      [{ productId: 'p1', quantity: 1 }], 'jwt-token', 'idem-1', onRetry
    );

    await jest.advanceTimersByTimeAsync(2000);

    const data = await promise;
    expect(data).toEqual({ url: 'https://checkout.stripe.com/cs_ok' });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('tenta de novo em falha de rede', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({ url: 'https://checkout.stripe.com/cs_ok' }));

    const promise = Api.createCheckoutSession(
      [{ productId: 'p1', quantity: 1 }], 'jwt-token', 'idem-1'
    );

    await jest.advanceTimersByTimeAsync(2000);

    const data = await promise;
    expect(data).toEqual({ url: 'https://checkout.stripe.com/cs_ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('Api.chat', () => {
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

  function ok(answer = 'Olá') {
    return {
      ok: true,
      status: 200,
      text: jest.fn().mockResolvedValue(JSON.stringify({ answer, products: [], refused: false }))
    };
  }

  test('envia as mensagens em POST /chat sem retry na 1ª tentativa', async () => {
    fetchMock.mockResolvedValue(ok('Tudo certo'));

    const data = await Api.chat([{ role: 'user', content: 'oi' }]);

    expect(data).toEqual({ answer: 'Tudo certo', products: [], refused: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(BASE + '/chat');
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({ messages: [{ role: 'user', content: 'oi' }] });
  });

  test('recupera de 502 transitório (cold start) com retry + onRetry', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 502, text: jest.fn().mockResolvedValue(JSON.stringify({ message: 'bad gateway' })) })
      .mockResolvedValueOnce(ok('Olá'));

    const onRetry = jest.fn();
    const promise = Api.chat([{ role: 'user', content: 'oi' }], 25000, onRetry);

    await jest.advanceTimersByTimeAsync(2000);

    const data = await promise;
    expect(data.answer).toBe('Olá');
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('recupera de falha de rede transitória com retry', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(ok('Olá'));

    const promise = Api.chat([{ role: 'user', content: 'oi' }]);
    await jest.advanceTimersByTimeAsync(2000);

    const data = await promise;
    expect(data.answer).toBe('Olá');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('não faz retry em erro permanente (400)', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      text: jest.fn().mockResolvedValue(JSON.stringify({ message: 'entrada inválida' }))
    });

    await expect(Api.chat([{ role: 'user', content: 'oi' }])).rejects.toMatchObject({
      name: 'ApiError',
      status: 400
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Api.semanticSearch', () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    delete global.fetch;
  });

  test('codifica a consulta e envia o limit para a rota /search', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: jest.fn().mockResolvedValue(JSON.stringify({ results: [{ id: 'a', score: 0.9 }], mode: 'hybrid' }))
    });

    const data = await Api.semanticSearch('café forte', 20);

    expect(fetchMock).toHaveBeenCalledWith(
      BASE + '/search?q=' + encodeURIComponent('café forte') + '&limit=20',
      expect.objectContaining({ method: 'GET' })
    );
    expect(data).toEqual({ results: [{ id: 'a', score: 0.9 }], mode: 'hybrid' });
  });

  test('usa limit 20 por padrão', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: jest.fn().mockResolvedValue(JSON.stringify({ results: [], mode: 'hybrid' }))
    });

    await Api.semanticSearch('moedor');

    expect(fetchMock.mock.calls[0][0]).toBe(BASE + '/search?q=moedor&limit=20');
  });
});

describe('Api.getAllActiveProducts', () => {
  afterEach(() => {
    delete global.fetch;
  });

  // O backend é mesclado em segundo plano (fire-and-forget) na MESMA referência
  // de array devolvida; drena microtasks para observar o merge de forma determinística.
  async function flush() {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  }

  test('retorna o catálogo local e mescla o backend sem duplicar', async () => {
    const backendItems = [
      { id: 'a', name: 'Café' },
      { id: 'b', name: 'Moedor' }
    ];

    global.fetch = jest.fn()
      // 1ª chamada: products.json local (usa .json())
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue({ content: [{ id: 'a', name: 'Café' }, { id: 'c', name: 'Caneca' }] })
      })
      // 2ª chamada: backend paginado (usa .text())
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue(JSON.stringify({ content: backendItems, last: true }))
      });

    const items = await Api.getAllActiveProducts();
    await flush();

    expect(items.map((i) => i.id).sort()).toEqual(['a', 'b', 'c']);
  });

  test('usa só o catálogo local quando o backend falha', async () => {
    global.fetch = jest.fn()
      // 1ª chamada: products.json local
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue({ content: [{ id: 'c', name: 'Caneca' }] })
      })
      // 2ª chamada: backend (falha de rede)
      .mockRejectedValueOnce(new TypeError('offline'));

    const items = await Api.getAllActiveProducts();

    expect(items.map((i) => i.id)).toEqual(['c']);
  });

  test('lança ApiError quando nenhuma fonte retorna itens', async () => {
    global.fetch = jest.fn()
      // 1ª chamada: products.json local vazio
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue({ content: [] })
      })
      // 2ª chamada: backend vazio
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue(JSON.stringify({ content: [], last: true }))
      });

    await expect(Api.getAllActiveProducts()).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Não foi possível carregar o catálogo de nenhuma fonte.'
    });
  });
});
