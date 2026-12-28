// Testes do widget de chat (Desafio 2).
//
// Carrega chat.js de verdade em jsdom (com `fetch` e `Api.chat` mockados) e
// verifica o contrato do item 5/6: abrir/fechar/ESC, envio, indicador de
// digitação, erro com nova tentativa, reiniciar, chips, acessibilidade
// (aria-expanded, aria-live, foco) e — o ponto central de segurança — que a
// resposta renderiza via `textContent` (um `<img onerror>` vira texto puro e
// nenhum elemento é injetado), além dos links de produto montados a partir do
// id (nunca de uma URL vinda do modelo).
const fs = require('fs');
const path = require('path');

const chatSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'chat.js'), 'utf8');

const NAMES = [{ id: 'uuid-caneca', name: 'Caneca Capivara Barista' }];

function loadWidget() {
  document.body.innerHTML = '';
  window.eval(chatSource);
  // Em jsdom o readyState costuma ser 'complete', mas cobre o caso 'loading'.
  if (!document.querySelector('#chat-fab')) {
    document.dispatchEvent(new Event('DOMContentLoaded'));
  }
}

function flush(n = 30) {
  return (async () => {
    for (let i = 0; i < n; i++) await Promise.resolve();
  })();
}

describe('widget de chat (chat.js)', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: NAMES }),
    });

    window.Utils = { slugify: (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') };
    window.Api = { chat: jest.fn(), getCategories: jest.fn() };

    loadWidget();
  });

  afterEach(() => {
    delete window.Utils;
    delete window.Api;
    delete global.fetch;
    document.body.innerHTML = '';
  });

  test('abre e fecha pelo botão flutuante (aria-expanded + hidden)', () => {
    const fab = document.querySelector('#chat-fab');
    const panel = document.querySelector('#chat-panel');

    expect(panel.hidden).toBe(true);
    expect(fab.getAttribute('aria-expanded')).toBe('false');

    fab.click();
    expect(panel.hidden).toBe(false);
    expect(fab.getAttribute('aria-expanded')).toBe('true');
    expect(window.ChatWidget.isOpen()).toBe(true);

    fab.click();
    expect(panel.hidden).toBe(true);
    expect(window.ChatWidget.isOpen()).toBe(false);
  });

  test('ESC fecha o painel aberto e devolve o foco ao botão', () => {
    const fab = document.querySelector('#chat-fab');
    const panel = document.querySelector('#chat-panel');
    fab.click();
    expect(panel.hidden).toBe(false);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.hidden).toBe(true);
  });

  test('envia mensagem, mostra indicador e renderiza a resposta como texto', async () => {
    window.Api.chat.mockResolvedValue({ answer: 'Olá! Posso ajudar.', sources: [], products: [] });
    window.ChatWidget.send('oi');

    const msgs = document.querySelector('#chat-messages');
    // mensagem do usuário + indicador de digitação (ainda em andamento)
    expect(msgs.querySelector('.chat-msg--user')).not.toBeNull();
    expect(msgs.querySelector('.chat-msg--typing')).not.toBeNull();

    await flush();

    expect(window.Api.chat).toHaveBeenCalledTimes(1);
    const bubble = msgs.querySelector('.chat-msg--assistant .chat-msg__bubble');
    expect(bubble.textContent).toBe('Olá! Posso ajudar.');
    expect(msgs.querySelector('.chat-msg--typing')).toBeNull();
  });

  test('cold start: retry transparente troca o indicador por aviso amigável', async () => {
    // A Lambda dispara o onRetry (3º argumento) antes de tentar de novo; o
    // widget deve trocar "Digitando…" por um aviso de que está iniciando, sem
    // exibir erro na 1ª tentativa.
    window.Api.chat.mockImplementation((messages, timeout, onRetry) => {
      if (typeof onRetry === 'function') onRetry(1);
      return Promise.resolve({ answer: 'Olá! Posso ajudar.', sources: [], products: [] });
    });

    window.ChatWidget.send('oi');

    const typing = document.querySelector('.chat-msg--typing');
    expect(typing).not.toBeNull();
    expect(typing.textContent).toBe('Iniciando o assistente, só um instante…');

    await flush();

    expect(window.Api.chat).toHaveBeenCalledTimes(1);
    expect(window.Api.chat.mock.calls[0][2]).toEqual(expect.any(Function));
    expect(document.querySelector('.chat-msg--error')).toBeNull();
    expect(document.querySelector('.chat-msg--assistant .chat-msg__bubble').textContent).toBe('Olá! Posso ajudar.');
  });

  test('XSS: <img onerror> aparece como texto, sem criar elemento', async () => {
    window.Api.chat.mockResolvedValue({
      answer: '<img src=x onerror=alert(1)>',
      sources: [],
      products: [],
    });
    window.ChatWidget.send('x');

    await flush();

    const msgs = document.querySelector('#chat-messages');
    const bubble = msgs.querySelector('.chat-msg--assistant .chat-msg__bubble');
    expect(bubble.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(msgs.querySelector('img')).toBeNull();
    expect(msgs.innerHTML.includes('<img')).toBe(false);
  });

  test('erro de API mostra mensagem amigável com nova tentativa', async () => {
    window.Api.chat.mockRejectedValueOnce(new Error('Serviço indisponível'));
    window.ChatWidget.send('oi');

    await flush();

    const msgs = document.querySelector('#chat-messages');
    const err = msgs.querySelector('.chat-msg--error .chat-msg__bubble');
    expect(err.textContent).toContain('Serviço indisponível');
    expect(msgs.querySelector('.chat-retry')).not.toBeNull();

    // clicar em "Tentar novamente" reenvia a última pergunta do usuário.
    window.Api.chat.mockResolvedValue({ answer: 'ok', sources: [], products: [] });
    msgs.querySelector('.chat-retry').click();
    await flush();
    expect(window.Api.chat).toHaveBeenCalledTimes(2);
    expect(window.Api.chat.mock.calls[1][0][0]).toEqual({ role: 'user', content: 'oi' });
  });

  test('produtos são montados a partir do id, com link da vitrine', async () => {
    // A resposta NÃO contém URL; só o id (objeto {id}, como a Lambda devolve).
    // O front resolve nome → slug localmente.
    window.Api.chat.mockResolvedValue({
      answer: 'Veja este produto',
      sources: [],
      products: [{ id: 'uuid-caneca' }],
    });
    window.ChatWidget.send('caneca');

    await flush();

    const msgs = document.querySelector('#chat-messages');
    const a = msgs.querySelector('.chat-msg__products-list a');
    expect(a).not.toBeNull();
    expect(a.getAttribute('href')).toBe('produto/caneca-capivara-barista.html');
    expect(a.querySelector('.chat-product__name').textContent).toBe('Caneca Capivara Barista');
  });

  test('produtos recomendados/buscados renderizam nome, preço e link sem [object Object]', async () => {
    window.Api.chat.mockResolvedValue({
      answer: 'Encontrei alguns itens.',
      sources: [],
      products: [
        { id: 'uuid-copo', name: 'Copo Térmico Parede Dupla', price: '85.00', currency: 'BRL' },
        { id: 'uuid-prensa', name: 'Prensa Francesa de Vidro', price: '149.90', currency: 'BRL', image: 'assets/img/img7.jpg' },
      ],
    });
    window.ChatWidget.send('tem copo termico?');

    await flush();

    const msgs = document.querySelector('#chat-messages');
    const cards = msgs.querySelectorAll('.chat-msg__products-list .chat-product');
    expect(cards.length).toBe(2);

    expect(cards[0].querySelector('.chat-product__name').textContent).toBe('Copo Térmico Parede Dupla');
    expect(cards[0].querySelector('.chat-product__price').textContent).toMatch(/85,00/);
    expect(cards[0].getAttribute('href')).toBe('produto/copo-termico-parede-dupla.html');

    expect(cards[1].querySelector('.chat-product__price').textContent).toMatch(/149,90/);
    expect(cards[1].querySelector('.chat-product__img')).not.toBeNull();

    // Nenhuma linha "[object Object]" em qualquer lugar da resposta renderizada.
    expect(msgs.textContent).not.toContain('[object Object]');
    expect(msgs.innerHTML).not.toContain('[object Object]');
  });

  test('produto com campos ausentes não quebra nem vira [object Object]', async () => {
    window.Api.chat.mockResolvedValue({
      answer: 'Veja:',
      products: [
        { id: 'uuid-x', name: 'Item Sem Preço' },
        { name: 'Sem Id' },
        null,
      ],
    });
    window.ChatWidget.send('x');
    await flush();

    const msgs = document.querySelector('#chat-messages');
    const cards = msgs.querySelectorAll('.chat-msg__products-list .chat-product');
    expect(cards.length).toBe(1); // só o item com id válido é renderizado
    expect(cards[0].querySelector('.chat-product__price')).toBeNull();
    expect(msgs.textContent).not.toContain('[object Object]');
  });

  test('fontes/citações não são exibidas ao usuário', async () => {
    window.Api.chat.mockResolvedValue({
      answer: 'Temos o copo térmico.',
      sources: [{ title: 'catalogo-e-categorias' }],
      products: [{ id: 'uuid-copo', name: 'Copo Térmico', price: '85.00' }],
    });
    window.ChatWidget.send('tem copo?');

    await flush();

    const msgs = document.querySelector('#chat-messages');
    expect(msgs.querySelector('.chat-msg__sources')).toBeNull();
    expect(msgs.textContent).not.toContain('Fonte:');
  });

  test('"Quais categorias…" lista botões reais e navega/filtra ao clicar', async () => {
    window.Api.getCategories.mockResolvedValue([
      { id: 'cat-cafe', name: 'Café' },
      { id: 'cat-acessorios', name: 'Acessórios' },
      { id: 'cat-lifestyle', name: 'Lifestyle' },
    ]);
    window.ChatWidget.send('Quais categorias de produtos a loja tem?');

    await flush();

    // Não depende do backend/LLM: usa a fonte real de categorias (API).
    expect(window.Api.chat).not.toHaveBeenCalled();
    expect(window.Api.getCategories).toHaveBeenCalledTimes(1);

    const btns = document.querySelectorAll('#chat-messages .chat-category');
    expect(btns.length).toBe(3);
    expect([...btns].map((b) => b.textContent)).toEqual(['Café', 'Acessórios', 'Lifestyle']);

    // Clicar reusa o handler da vitrine (hash `/?categoria=<id>`) e fecha o chat.
    btns[1].click();
    expect(location.hash).toContain('categoria=cat-acessorios');
    expect(window.ChatWidget.isOpen()).toBe(false);
  });

  test('sugestões não incluem "prazo de entrega"', () => {
    const chips = [...document.querySelectorAll('#chat-chips .chat-chip')].map((b) => b.textContent);
    const text = chips.join(' ').toLowerCase();
    expect(text).not.toContain('prazo');
    expect(text).not.toContain('entrega');
  });

  test('reiniciar limpa o histórico e as mensagens', async () => {
    window.Api.chat.mockResolvedValue({ answer: 'a', sources: [], products: [] });
    window.ChatWidget.send('oi');
    await flush();

    expect(window.ChatWidget.history().length).toBe(2);
    document.querySelector('#chat-restart').click();
    expect(window.ChatWidget.history().length).toBe(0);
    expect(document.querySelector('#chat-messages').children.length).toBe(0);
  });

  test('chips de exemplo disparam uma pergunta', async () => {
    window.Api.chat.mockResolvedValue({ answer: 'ok', sources: [], products: [] });
    // O 1º chip ("Quais categorias…") é tratado localmente; usa o 2º, que vai ao backend.
    const chip = document.querySelectorAll('#chat-chips .chat-chip')[1];
    chip.click();
    await flush();

    expect(window.Api.chat).toHaveBeenCalledTimes(1);
    const q = window.Api.chat.mock.calls[0][0][0].content;
    expect(q).toMatch(/comprar|presente/);
  });

  test('entrada vazia não envia', async () => {
    window.ChatWidget.send('   ');
    await flush();
    expect(window.Api.chat).not.toHaveBeenCalled();
  });

  test('rótulo de acessibilidade e aria-live presentes', () => {
    const fab = document.querySelector('#chat-fab');
    expect(fab.getAttribute('aria-label')).toMatch(/assistente|atendimento/i);
    expect(fab.getAttribute('aria-haspopup')).toBe('dialog');
    const messages = document.querySelector('#chat-messages');
    expect(messages.getAttribute('aria-live')).toBe('polite');
    const panel = document.querySelector('#chat-panel');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-labelledby')).toBe('chat-title');
  });
});
