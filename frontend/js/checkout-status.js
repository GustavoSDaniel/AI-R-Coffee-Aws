// Lógica da página de sucesso do checkout (checkout/sucesso.html).
//
// Extraída do <script> inline para poder ser testada com Jest. `init()` faz a
// colagem com o DOM; `decide()` e `poll()` são puros e independentes do DOM,
// recebendo as dependências (Api/Auth/Cart) por parâmetro.
window.CheckoutStatus = (() => {
  // Decide o próximo passo com base no status retornado pela API.
  function decide(order) {
    if (order && order.status === 'PAID') return 'paid';
    if (order && (order.status === 'CANCELLED' || order.status === 'FAILED')) return 'failed';
    return 'continue';
  }

  // Sonda o status do pedido até concluir ou esgotar as tentativas.
  async function poll({ getOrder, orderId, token, pollMs = 2000, maxAttempts = 30, warn = console.warn, sleep }) {
    const wait = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const order = await getOrder(orderId, token);
        const action = decide(order);
        if (action === 'paid') return { status: 'PAID', order };
        if (action === 'failed') return { status: 'FAILED', order };
      } catch (err) {
        // 404/403 antes da confirmação: continua tentando por alguns instantes.
        warn('[sucesso] status indisponível, tentando novamente.', err);
      }
      await wait(pollMs);
    }

    return { status: 'TIMEOUT' };
  }

  function init() {
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get('order_id');

    const titleEl = document.getElementById('return-title');
    const bodyEl = document.getElementById('return-body');
    const iconEl = document.getElementById('return-icon');
    const orderIdEl = document.getElementById('order-id');

    function setIcon(state) {
      iconEl.className = 'return-icon return-icon--' + state;
    }

    function renderPaid(order) {
      setIcon('ok');
      titleEl.textContent = 'Pedido confirmado!';
      bodyEl.textContent = 'Seu pagamento foi aprovado. Obrigado por escolher a AI/R Coffee — em breve seu café chega fresquinho na sua porta.';
      if (order && order.total != null) {
        orderIdEl.textContent = 'Total: ' + window.Utils.fmtBRL(order.total);
      }
      window.Cart.clear();
    }

    function renderFailed() {
      setIcon('error');
      titleEl.textContent = 'Não foi possível confirmar o pedido';
      bodyEl.textContent = 'Se o pagamento foi concluído, entre em contato com o suporte. Você não será cobrado duas vezes.';
    }

    if (!orderId) {
      // Sem order_id (fluxo antigo): só limpa o carrinho e agradece.
      const sid = params.get('session_id');
      if (sid) orderIdEl.textContent = 'Sessão: ' + sid;
      window.Cart.clear();
      renderPaid(null);
      return Promise.resolve();
    }

    orderIdEl.textContent = 'Pedido: ' + orderId;

    return (async function () {
      await window.Auth.init();
      const token = await window.Auth.ensureToken();
      if (!token) {
        renderFailed();
        bodyEl.textContent = 'Sua sessão expirou. Entre novamente para acompanhar o pedido.';
        return;
      }

      const result = await poll({
        getOrder: (id, tok) => window.Api.getOrder(id, tok),
        orderId,
        token
      });

      if (result.status === 'PAID') {
        renderPaid(result.order);
      } else if (result.status === 'FAILED') {
        renderFailed();
      } else {
        renderFailed();
        bodyEl.textContent = 'O pagamento ainda não foi confirmado. Se a cobrança aparecer no seu extrato, entre em contato com o suporte.';
      }
    })();
  }

  return { decide, poll, init };
})();
