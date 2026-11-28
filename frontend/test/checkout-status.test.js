const fs = require('fs');
const path = require('path');

// Carrega o módulo sob teste no contexto global (window.CheckoutStatus).
const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'checkout-status.js'), 'utf8');
window.eval(source);

const { decide, poll, init } = window.CheckoutStatus;

describe('CheckoutStatus.decide', () => {
  test('PAID -> paid', () => {
    expect(decide({ status: 'PAID' })).toBe('paid');
  });

  test('CANCELLED -> failed', () => {
    expect(decide({ status: 'CANCELLED' })).toBe('failed');
  });

  test('FAILED -> failed', () => {
    expect(decide({ status: 'FAILED' })).toBe('failed');
  });

  test('PENDING -> continue', () => {
    expect(decide({ status: 'PENDING' })).toBe('continue');
  });

  test('ordem ausente -> continue', () => {
    expect(decide(null)).toBe('continue');
  });
});

describe('CheckoutStatus.poll', () => {
  test('resolve PAID na primeira tentativa', async () => {
    const getOrder = jest.fn().mockResolvedValue({ status: 'PAID', total: 49.8 });
    const sleep = jest.fn().mockResolvedValue();

    const result = await poll({ getOrder, orderId: 'o1', token: 't', pollMs: 0, maxAttempts: 30, sleep });

    expect(result).toEqual({ status: 'PAID', order: { status: 'PAID', total: 49.8 } });
    expect(getOrder).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  test('ignora erros 404 e continua até PAID', async () => {
    const getOrder = jest.fn()
      .mockRejectedValueOnce(new Error('404'))
      .mockRejectedValueOnce(new Error('403'))
      .mockResolvedValueOnce({ status: 'PAID' });
    const warn = jest.fn();
    const sleep = jest.fn().mockResolvedValue();

    const result = await poll({ getOrder, orderId: 'o1', token: 't', pollMs: 0, maxAttempts: 30, warn, sleep });

    expect(result.status).toBe('PAID');
    expect(getOrder).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  test('resolve FAILED para CANCELLED', async () => {
    const getOrder = jest.fn()
      .mockResolvedValueOnce({ status: 'PENDING' })
      .mockResolvedValueOnce({ status: 'CANCELLED' });
    const sleep = jest.fn().mockResolvedValue();

    const result = await poll({ getOrder, orderId: 'o1', token: 't', pollMs: 0, maxAttempts: 30, sleep });

    expect(result).toEqual({ status: 'FAILED', order: { status: 'CANCELLED' } });
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  test('esgota tentativas e devolve TIMEOUT', async () => {
    const getOrder = jest.fn().mockResolvedValue({ status: 'PENDING' });
    const sleep = jest.fn().mockResolvedValue();

    const result = await poll({ getOrder, orderId: 'o1', token: 't', pollMs: 0, maxAttempts: 3, sleep });

    expect(result).toEqual({ status: 'TIMEOUT' });
    expect(getOrder).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(3);
  });
});

describe('CheckoutStatus.init (DOM)', () => {
  let els;

  beforeEach(() => {
    window.Cart.clear.mockClear();
    window.Auth = { init: jest.fn().mockResolvedValue(), ensureToken: jest.fn().mockResolvedValue('token') };
    window.Api = { getOrder: jest.fn().mockResolvedValue({ status: 'PAID', total: 49.8 }) };

    document.body.innerHTML = `
      <span id="return-icon"></span>
      <h1 id="return-title"></h1>
      <p id="return-body"></p>
      <p id="order-id"></p>
    `;
    els = {
      icon: document.getElementById('return-icon'),
      title: document.getElementById('return-title'),
      body: document.getElementById('return-body'),
      orderId: document.getElementById('order-id')
    };
  });

  test('renderiza PAID e limpa o carrinho', async () => {
    window.history.replaceState({}, '', '?order_id=o1');
    await init();

    expect(els.title.textContent).toBe('Pedido confirmado!');
    expect(els.icon.className).toBe('return-icon return-icon--ok');
    expect(els.orderId.textContent).toBe('Total: R$ 49,80');
    expect(window.Cart.clear).toHaveBeenCalled();
  });

  test('fluxo sem order_id agradece e limpa o carrinho', async () => {
    window.history.replaceState({}, '', '?session_id=cs_1');
    await init();

    expect(els.title.textContent).toBe('Pedido confirmado!');
    expect(els.orderId.textContent).toBe('Sessão: cs_1');
    expect(window.Cart.clear).toHaveBeenCalled();
    expect(window.Api.getOrder).not.toHaveBeenCalled();
  });

  test('sem token mostra falha de sessão expirada', async () => {
    window.Auth.ensureToken.mockResolvedValue(null);
    window.history.replaceState({}, '', '?order_id=o1');
    await init();

    expect(els.icon.className).toBe('return-icon return-icon--error');
    expect(els.title.textContent).toBe('Não foi possível confirmar o pedido');
    expect(els.body.textContent).toContain('Sua sessão expirou');
  });

  test('status FAILED renderiza falha', async () => {
    window.Api.getOrder.mockResolvedValue({ status: 'FAILED' });
    window.history.replaceState({}, '', '?order_id=o1');
    await init();

    expect(els.icon.className).toBe('return-icon return-icon--error');
    expect(els.title.textContent).toBe('Não foi possível confirmar o pedido');
  });
});
