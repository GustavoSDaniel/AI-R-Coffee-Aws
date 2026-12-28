// Assistente de chat (Desafio 2) — widget flutuante.
//
// Consome `Api.chat(messages)` (Lambda `POST /api/v1/chat`) e renderiza a
// resposta SEM `innerHTML` para dados vindos da API: todo texto usa
// `textContent`, e os links de produto são montados a partir do `id` (nunca de
// uma URL vinda do modelo). Conversa SEM estado no servidor: o cliente guarda o
// histórico em memória e envia as últimas 6 mensagens a cada chamada.
(() => {
  'use strict';

  const MAX_HISTORY = 6;
  const CHIPS = [
    'Quais categorias de produtos a loja tem?',
    'Como faço para comprar?',
    'Me recomenda um presente para quem ama café',
  ];

  const ICONS = {
    chat: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true"><path d="M4 5.5h16v11H9l-5 3.5v-14.5z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    reset: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  // Catálogo local (products.json) resolve id → nome para montar o link do
  // produto. Carregado uma única vez, em segundo plano; sem ele o link cai para
  // o id como rótulo (nunca quebra).
  const names = new Map();
  let namesLoaded = false;
  function loadNames() {
    if (namesLoaded) return Promise.resolve(names);
    namesLoaded = true;
    return fetch('products.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        for (const p of (d && d.content) || []) names.set(String(p.id), p.name);
        return names;
      })
      .catch(() => names);
  }

  // Slug idêntico ao gerador GEO (`geo/src/slug.ts`) — independe do `window.Utils`
  // para o link do produto nunca cair num UUID (que geraria 404).
  function slugify(name) {
    return String(name == null ? '' : name)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  // ── categorias (fonte real = API `/categories/active`) ──
  // Os botões navegam pelo MESMO handler da vitrine (`location.hash` `/?categoria=<id>`),
  // então precisamos do `id` real da categoria, não apenas do nome.
  let categories = null;
  let categoriesLoading = null;
  function loadCategories() {
    if (categories) return Promise.resolve(categories);
    if (typeof window.Api === 'undefined' || typeof window.Api.getCategories !== 'function') {
      return Promise.resolve([]);
    }
    if (categoriesLoading) return categoriesLoading;
    categoriesLoading = window.Api.getCategories()
      .then((list) => {
        categories = Array.isArray(list) ? list.filter((c) => c && c.id && c.name) : [];
        return categories;
      })
      .catch(() => {
        categories = [];
        return categories;
      })
      .finally(() => {
        categoriesLoading = null;
      });
    return categoriesLoading;
  }

  function normalizeText(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function detectCategoryIntent(q) {
    return /categoria/.test(normalizeText(q));
  }

  // ── formatação de preço (BRL por padrão) ──
  function parsePrice(value) {
    const s = String(value == null ? '' : value).trim();
    if (!s) return NaN;
    if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
    return Number(s.replace(/[^\d.-]/g, ''));
  }

  function fmtPrice(value, currency) {
    const n = parsePrice(value);
    if (!Number.isFinite(n)) return '';
    const code = currency || 'BRL';
    try {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code }).format(n);
    } catch {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
    }
  }

  const state = {
    open: false,
    history: [], // [{role:'user'|'assistant', content}]
    busy: false,
    lastUserMessage: null,
  };

  let panel;
  let fab;
  let input;
  let messagesEl;

  function buildSkeleton() {
    const host = document.createElement('div');
    host.className = 'chat-host';
    host.innerHTML = `
      <button class="chat-fab" id="chat-fab" type="button"
              aria-label="Abrir AI/R Coffee Assistente" aria-haspopup="dialog" aria-expanded="false">
        ${ICONS.chat}
        <span class="chat-fab__label">AI/R Coffee Assistente</span>
      </button>
      <div class="chat-panel" id="chat-panel" role="dialog" aria-modal="false"
           aria-labelledby="chat-title" hidden>
        <div class="chat-panel__header">
          <h2 class="chat-panel__title" id="chat-title">AI/R Coffee Assistente</h2>
          <div class="chat-panel__actions">
            <button class="chat-icon-btn" id="chat-restart" type="button" aria-label="Reiniciar conversa" title="Reiniciar conversa">${ICONS.reset}</button>
            <button class="chat-icon-btn" id="chat-close" type="button" aria-label="Fechar chat" title="Fechar">${ICONS.close}</button>
          </div>
        </div>
        <div class="chat-panel__messages" id="chat-messages" aria-live="polite"></div>
        <div class="chat-panel__chips" id="chat-chips"></div>
        <p class="chat-panel__disclaimer">As respostas são geradas por IA e podem conter erros.</p>
        <form class="chat-panel__composer" id="chat-form">
          <label class="visually-hidden" for="chat-input">Sua mensagem</label>
          <input class="chat-input" id="chat-input" type="text" maxlength="500"
                 placeholder="Digite sua pergunta…" autocomplete="off" />
          <button class="btn btn--solid" id="chat-send" type="submit">Enviar</button>
        </form>
      </div>`;
    document.body.appendChild(host);

    fab = host.querySelector('#chat-fab');
    panel = host.querySelector('#chat-panel');
    input = host.querySelector('#chat-input');
    messagesEl = host.querySelector('#chat-messages');

    return host;
  }

  // ── renderização (SOMENTE textContent / createElement para dados dinâmicos) ──

  function textEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  function appendMessage(role, text) {
    const el = textEl('div', `chat-msg chat-msg--${role}`);
    const bubble = textEl('div', 'chat-msg__bubble', text);
    el.appendChild(bubble);
    messagesEl.appendChild(el);
    scrollToBottom();
    return el;
  }

  function appendTyping() {
    const el = document.createElement('div');
    el.className = 'chat-msg chat-msg--bot chat-msg--typing';
    el.setAttribute('aria-hidden', 'true');
    el.textContent = 'Digitando…';
    messagesEl.appendChild(el);
    scrollToBottom();
    return el;
  }

  function appendProducts(products) {
    if (!Array.isArray(products) || products.length === 0) return;
    const wrap = document.createElement('div');
    wrap.className = 'chat-msg__products';
    const list = document.createElement('ul');
    list.className = 'chat-msg__products-list';
    for (const item of products) {
      const id = typeof item === 'string' ? item : (item && item.id);
      if (!id) continue;
      const name = (item && item.name) || names.get(id) || id;
      const card = productCard(id, name, typeof item === 'object' ? item : {});
      if (!card) continue;
      const li = document.createElement('li');
      li.appendChild(card);
      list.appendChild(li);
    }
    wrap.appendChild(list);
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  // Cada produto vira um cartão clicável (nome + preço + imagem, se houver).
  // Tudo por createElement/textContent — nunca `innerHTML` com dado da API.
  function productCard(id, name, item) {
    const a = document.createElement('a');
    a.className = 'chat-product';
    a.href = `produto/${slugify(name)}.html`;
    const img = item && item.image;
    if (typeof img === 'string' && img) {
      const im = document.createElement('img');
      im.className = 'chat-product__img';
      im.src = img;
      im.alt = '';
      im.loading = 'lazy';
      a.appendChild(im);
    }
    const body = document.createElement('span');
    body.className = 'chat-product__body';
    body.appendChild(textEl('span', 'chat-product__name', name));
    const price = fmtPrice(item && item.price, item && item.currency);
    if (price) body.appendChild(textEl('span', 'chat-product__price', price));
    a.appendChild(body);
    return a;
  }

  function appendCategoryButtons(cats) {
    if (!Array.isArray(cats) || cats.length === 0) return;
    const wrap = document.createElement('div');
    wrap.className = 'chat-msg__categories';
    for (const c of cats) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chat-category';
      b.textContent = c.name;
      b.addEventListener('click', () => {
        location.hash = '/?categoria=' + encodeURIComponent(c.id);
        close();
      });
      wrap.appendChild(b);
    }
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  function appendError(text, retryHandler) {
    const el = textEl('div', 'chat-msg chat-msg--bot chat-msg--error');
    const bubble = textEl('div', 'chat-msg__bubble', text);
    el.appendChild(bubble);
    if (retryHandler) {
      const btn = document.createElement('button');
      btn.className = 'chat-retry';
      btn.type = 'button';
      btn.textContent = 'Tentar novamente';
      btn.addEventListener('click', retryHandler);
      el.appendChild(btn);
    }
    messagesEl.appendChild(el);
    scrollToBottom();
    return el;
  }

  function scrollToBottom() {
    if (messagesEl) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  // ── fluxo ──

  function renderChips() {
    const host = panel.querySelector('#chat-chips');
    host.innerHTML = '';
    for (const q of CHIPS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chat-chip';
      b.textContent = q;
      b.addEventListener('click', () => send(q));
      host.appendChild(b);
    }
  }

  function open() {
    state.open = true;
    panel.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    input.focus();
  }

  function close() {
    state.open = false;
    panel.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    fab.focus();
  }

  function toggle() {
    if (state.open) close();
    else {
      loadNames();
      open();
    }
  }

  function restart() {
    state.history = [];
    state.lastUserMessage = null;
    messagesEl.innerHTML = '';
  }

  async function send(text) {
    const q = (text ?? '').trim();
    if (!q || state.busy) return;
    input.value = '';
    appendMessage('user', q);
    state.lastUserMessage = q;

    // Intenção de "categorias": respondido localmente a partir da fonte real
    // (API de categorias) com botões navegáveis — sem depender do LLM/RAG.
    if (detectCategoryIntent(q)) {
      state.busy = true;
      setComposerDisabled(true);
      const typing = appendTyping();
      try {
        const cats = await loadCategories();
        const answer = cats.length
          ? `A loja tem estas categorias: ${cats.map((c) => c.name).join(', ')}.`
          : 'Não consegui carregar as categorias agora. Tente novamente em instantes.';
        typing.remove();
        const msg = appendMessage('assistant', answer);
        appendCategoryButtons(cats);
        state.history = [...state.history, { role: 'user', content: q }, { role: 'assistant', content: answer }];
        if (msg) msg.setAttribute('aria-live', 'polite');
      } catch (err) {
        typing.remove();
        appendError('Não consegui carregar as categorias agora. Tente novamente em instantes.', () => send(state.lastUserMessage));
      } finally {
        state.busy = false;
        setComposerDisabled(false);
        input.focus();
      }
      return;
    }

    const typing = appendTyping();
    state.busy = true;
    setComposerDisabled(true);

    const history = [...state.history, { role: 'user', content: q }];
    const toSend = history.slice(-MAX_HISTORY);

    try {
      const res = await window.Api.chat(toSend, 25000, () => {
        // Cold start da Lambda: o retry é transparente; só troca o indicador de
        // "Digitando…" por um aviso de que o assistente está iniciando, em vez
        // de deixar a 1ª chamada cair num erro direto.
        typing.textContent = 'Iniciando o assistente, só um instante…';
      });
      typing.remove();
      const answer = res && res.answer ? res.answer : '(sem resposta)';
      const msg = appendMessage('assistant', answer);
      appendProducts((res && res.products) || []);
      state.history = [...history, { role: 'assistant', content: answer }];
      if (msg) msg.setAttribute('aria-live', 'polite');
    } catch (err) {
      typing.remove();
      const friendly = (err && err.message) ? err.message : 'Não consegui responder agora.';
      appendError(`${friendly}`, () => send(state.lastUserMessage));
    } finally {
      state.busy = false;
      setComposerDisabled(false);
      input.focus();
    }
  }

  function setComposerDisabled(disabled) {
    input.disabled = disabled;
    panel.querySelector('#chat-send').disabled = disabled;
  }

  function trapFocus(e) {
    if (e.key !== 'Tab' || !state.open) return;
    const list = [...panel.querySelectorAll('button, input, [href]')]
      .filter((el) => !el.disabled && el.offsetParent !== null);
    if (list.length === 0) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      last.focus();
      e.preventDefault();
    } else if (!e.shiftKey && document.activeElement === last) {
      first.focus();
      e.preventDefault();
    }
  }

  function bindEvents() {
    fab.addEventListener('click', toggle);

    panel.querySelector('#chat-close').addEventListener('click', close);
    panel.querySelector('#chat-restart').addEventListener('click', restart);

    panel.querySelector('#chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      send(input.value);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.open) {
        e.preventDefault();
        close();
      } else {
        trapFocus(e);
      }
    });
  }

  function init() {
    buildSkeleton();
    renderChips();
    bindEvents();
    loadNames();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // API exposta para os testes (jsdom).
  window.ChatWidget = {
    open,
    close,
    toggle,
    restart,
    send,
    isOpen: () => state.open,
    history: () => state.history.slice(),
    _appendMessage: appendMessage,
  };
})();
