// Endpoints públicos consumidos 

window.Api = (() => {
  const BASE = window.CONFIG.API_BASE_URL;

  class ApiError extends Error {
    constructor(message, status, retryable = false) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      // true quando vale a pena tentar de novo (cold start da Lambda costuma
      // devolver 502/503/504 ou derrubar a conexão na primeira chamada).
      this.retryable = retryable;
    }
  }

  const RETRYABLE_STATUS = new Set([502, 503, 504]);

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // Backoff crescente e curto: 500ms na 1ª tentativa, 1s na 2ª.
  function backoff(attempt) {
    return 500 * (attempt + 1);
  }

  async function request(path, options = {}) {
    const { method = 'GET', body, token, timeout = 15000, maxRetries = 0, onRetry, idempotencyKey } = options;
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0 && onRetry) onRetry(attempt);
      try {
        return await fetchOnce(path, { method, headers, body, timeout });
      } catch (err) {
        lastError = err;
        const shouldRetry = err instanceof ApiError && err.retryable === true && attempt < maxRetries;
        if (!shouldRetry) throw err;
        await sleep(backoff(attempt));
      }
    }
    throw lastError;
  }

  async function fetchOnce(path, { method, headers, body, timeout }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    let response;
    try {
      response = await fetch(BASE + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new ApiError('O servidor demorou demais para responder. Tente novamente.', 0, false);
      }
      throw new ApiError('Não foi possível conectar ao servidor. Verifique se o backend está no ar.', 0, true);
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 204) return null;

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (err) {
        data = text;
      }
    }

    if (!response.ok) {
      throw new ApiError(extractMessage(data, response.status), response.status, RETRYABLE_STATUS.has(response.status));
    }

    return data;
  }

  function extractMessage(data, status) {
    if (data && typeof data === 'object') {
      if (data.detail) return data.detail;
      if (data.message) return data.message;
      if (data.title) return data.title;
    }
    if (typeof data === 'string' && data) return data;
    if (status === 401) return 'Sessão expirada. Entre novamente para continuar.';
    if (status === 403) return 'Você não tem permissão para esta ação.';
    return 'Algo deu errado. Tente novamente.';
  }

  return {
    ApiError,


    getActivePage(page = 0, size = window.CONFIG.pageSize, sort = 'name,asc') {
      return request(`/products/active?page=${page}&size=${size}&sort=${encodeURIComponent(sort)}`);
    },


    async getAllActiveProducts() {
      const items = [];
      const seen = new Set();

      const pushUnique = (list) => {
        for (const p of list || []) {
          const key = String(p && p.id);
          if (key && key !== 'undefined' && !seen.has(key)) {
            seen.add(key);
            items.push(p);
          }
        }
      };

      // 1) Catálogo local (products.json) — servido pelo CloudFront, resolve
      //    imediatamente e renderiza sem depender do backend (Lambda frio).
      const localRes = await (async () => {
        try {
          const response = await fetch('products.json');
          if (!response.ok) return [];
          const localData = await response.json();
          return (localData && localData.content) || [];
        } catch (err) {
          console.warn('[api] products.json local não encontrado.', err);
          return [];
        }
      })();
      pushUnique(localRes);

      // 2) Backend roda em paralelo e só MESCLA o que vier a tempo. Como os itens
      //    são empurrados para o mesmo array `items` (referência devolvida ao App),
      //    o App.products é atualizado automaticamente sem bloquear a primeira
      //    renderização.
      (async () => {
        try {
          const out = [];
          const size = 50;
          let page = 0;
          while (page < 10) {
            const data = await request(`/products/active?page=${page}&size=${size}&sort=name,asc`, { timeout: 6000 });
            const content = (data && data.content) || [];
            out.push(...content);
            if (!data || data.last || content.length === 0) break;
            page += 1;
          }
          pushUnique(out);
        } catch (err) {
          console.warn('[api] Backend offline. Usando apenas o catálogo local.', err);
        }
      })();

      if (items.length === 0) {
        throw new ApiError('Não foi possível carregar o catálogo de nenhuma fonte.', 0);
      }

      return items;
    },

    getProduct(id) {
      return request(`/products/${encodeURIComponent(id)}`);
    },

    getCategories() {
      return request('/categories/active');
    },

    searchProducts(name) {
      return request(`/products/search?name=${encodeURIComponent(name || '')}`);
    },

    // Busca semântica (Lambda `search`): devolve ids ordenados + score, sem dados
    // de produto. O catálogo local (products.json) resolve os ids para render.
    semanticSearch(q, limit = 20) {
      return request(`/search?q=${encodeURIComponent(q)}&limit=${limit}`, { timeout: 4000 });
    },

    // Assistente de chat (Lambda `chat`): servidor sem estado — o cliente envia
    // as últimas mensagens (máx. 6) e recebe { answer, sources, products, refused }.
    // Retry curto (cold start da Lambda costuma devolver 502/503/504 ou derrubar
    // a conexão na 1ª chamada); erros permanentes (400/401/403/404) não retentam.
    chat(messages, timeout = 25000, onRetry) {
      return request('/chat', { method: 'POST', body: { messages }, timeout, maxRetries: 2, onRetry });
    },

    // Usuário logado 
    getCurrentUser(token) {
      return request('/users/me', { token });
    },

    createCheckoutSession(items, token, idempotencyKey, onRetry) {
      return request('/checkout/session', {
        method: 'POST',
        body: { items },
        token,
        idempotencyKey,
        maxRetries: 2,
        onRetry
      });
    },

    // Consulta o status real do pedido (usado pela página de sucesso).
    getOrder(orderId, token) {
      return request(`/orders/${encodeURIComponent(orderId)}`, { token });
    }
  };
})();
