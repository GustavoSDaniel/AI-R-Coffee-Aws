// Auth — Amazon Cognito (OAuth 2.0 Authorization Code + PKCE S256)
window.Auth = (() => {
  const TOKENS_KEY = 'aircoffee.cognito.tokens';
  const PKCE_VERIFIER_KEY = 'aircoffee.cognito.pkce_verifier';
  const PKCE_STATE_KEY = 'aircoffee.cognito.pkce_state';
  const RETURN_PATH_KEY = 'aircoffee.cognito.returnPath';
  const POST_LOGIN_HASH_KEY = 'aircoffee.postLoginRedirect';

  let tokens = null;
  let claims = null;
  let readyPromise = null;

  function getRedirectUri() {
    return window.location.origin + '/';
  }

  function decodeJwtPayload(token) {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(
          atob(base64)
              .split('')
              .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
              .join('')
      );
      return JSON.parse(json);
    } catch {
      return null;
    }
  }

  function base64UrlEncode(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function randomString(byteLength = 32) {
    const array = new Uint8Array(byteLength);
    crypto.getRandomValues(array);
    return base64UrlEncode(array);
  }

  async function sha256Base64Url(plain) {
    const encoder = new TextEncoder();
    const data = encoder.encode(plain);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return base64UrlEncode(hash);
  }

  function saveTokens(tokenResponse) {
    const existingRefresh = tokens && tokens.refreshToken;
    tokens = {
      idToken: tokenResponse.id_token,
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token || existingRefresh || null,
      expiresAt: Date.now() + (tokenResponse.expires_in || 3600) * 1000,
    };
    claims = decodeJwtPayload(tokens.idToken);
    sessionStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
  }

  function clearTokens() {
    tokens = null;
    claims = null;
    sessionStorage.removeItem(TOKENS_KEY);
  }

  function loadStoredTokens() {
    try {
      const raw = sessionStorage.getItem(TOKENS_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.idToken) return false;
      tokens = parsed;
      claims = decodeJwtPayload(tokens.idToken);
      return !!claims;
    } catch {
      clearTokens();
      return false;
    }
  }

  async function exchangeCodeForTokens(code) {
    const cfg = window.CONFIG && window.CONFIG.cognito;
    const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
    sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    sessionStorage.removeItem(PKCE_STATE_KEY);

    if (!cfg || !verifier) return false;

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: cfg.clientId,
      code,
      redirect_uri: getRedirectUri(),
      code_verifier: verifier,
    });

    const resp = await fetch(`https://${cfg.domain}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!resp.ok) {
      console.warn('[auth] falha ao trocar authorization code por token:', resp.status);
      return false;
    }

    const data = await resp.json();
    saveTokens(data);
    return true;
  }

  async function refreshSession() {
    const cfg = window.CONFIG && window.CONFIG.cognito;
    if (!cfg || !tokens || !tokens.refreshToken) {
      clearTokens();
      return false;
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: cfg.clientId,
      refresh_token: tokens.refreshToken,
    });

    const resp = await fetch(`https://${cfg.domain}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!resp.ok) {
      clearTokens();
      return false;
    }

    const data = await resp.json();
    saveTokens(data);
    return true;
  }

  function init() {
    if (readyPromise) return readyPromise;

    readyPromise = (async () => {
      const cfg = window.CONFIG && window.CONFIG.cognito;
      if (!cfg || !cfg.domain || !cfg.clientId) {
        console.warn('[auth] configuração do Cognito ausente em window.CONFIG.');
        return false;
      }

      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      const state = params.get('state');
      const expectedState = sessionStorage.getItem(PKCE_STATE_KEY);

      if (code) {
        // Valida o `state` ANTES de limpar a URL: se o state for inválido,
        // não consumimos o código nem o returnPath (a URL só é limpa em caso de sucesso).
        if (!state || state !== expectedState) {
          console.warn('[auth] state OAuth inválido.');
          sessionStorage.removeItem(PKCE_STATE_KEY);
          return false;
        }

        const returnPath = sessionStorage.getItem(RETURN_PATH_KEY) || '/';
        sessionStorage.removeItem(RETURN_PATH_KEY);
        window.history.replaceState({}, document.title, returnPath);

        return await exchangeCodeForTokens(code);
      }

      if (loadStoredTokens()) {
        if (Date.now() >= tokens.expiresAt - 30_000) {
          return await refreshSession();
        }
        return true;
      }

      return false;
    })();

    return readyPromise;
  }

  return {
    init,

    isAuthenticated() {
      return !!(tokens && tokens.idToken && Date.now() < tokens.expiresAt);
    },

    available() {
      const cfg = window.CONFIG && window.CONFIG.cognito;
      return !!(cfg && cfg.domain && cfg.clientId);
    },

    async login(redirectHash) {
      const cfg = window.CONFIG && window.CONFIG.cognito;
      if (!cfg || !cfg.domain || !cfg.clientId) {
        if (typeof Utils !== 'undefined' && Utils.toast) {
          Utils.toast('Serviço de login indisponível.', 'error');
        }
        return;
      }

      if (redirectHash) {
        sessionStorage.setItem(POST_LOGIN_HASH_KEY, redirectHash);
      }
      sessionStorage.setItem(
          RETURN_PATH_KEY,
          window.location.pathname + window.location.search + window.location.hash
      );

      const verifier = randomString(32);
      const state = randomString(16);
      const challenge = await sha256Base64Url(verifier);

      sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
      sessionStorage.setItem(PKCE_STATE_KEY, state);

      const authUrl = new URL(`https://${cfg.domain}/oauth2/authorize`);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('client_id', cfg.clientId);
      authUrl.searchParams.set('redirect_uri', getRedirectUri());
      authUrl.searchParams.set('scope', 'openid profile email');
      authUrl.searchParams.set('code_challenge_method', 'S256');
      authUrl.searchParams.set('code_challenge', challenge);
      authUrl.searchParams.set('state', state);
      // Renderiza o managed login em português (o Cognito grava a preferência
      // num cookie e mantém o idioma nas próximas visitas).
      authUrl.searchParams.set('lang', 'pt-BR');

      window.location.assign(authUrl.toString());
    },

    logout() {
      const cfg = window.CONFIG && window.CONFIG.cognito;
      clearTokens();
      if (!cfg || !cfg.domain || !cfg.clientId) return;

      const logoutUrl = new URL(`https://${cfg.domain}/logout`);
      logoutUrl.searchParams.set('client_id', cfg.clientId);
      logoutUrl.searchParams.set('logout_uri', getRedirectUri());
      window.location.assign(logoutUrl.toString());
    },

    async ensureToken(minValidity = 30) {
      if (!tokens || !tokens.idToken) return null;
      if (Date.now() >= tokens.expiresAt - minValidity * 1000) {
        const ok = await refreshSession();
        if (!ok) return null;
      }
      return tokens.idToken;
    },

    consumePostLoginRedirect() {
      const dest = sessionStorage.getItem(POST_LOGIN_HASH_KEY);
      sessionStorage.removeItem(POST_LOGIN_HASH_KEY);
      return dest;
    },

    userLabel() {
      if (!claims) return 'Conta';
      // Prefere nome legível; ignora strings vazias/espaços e cai no e-mail por último.
      const label = [claims.name, claims.preferred_username, claims.email]
        .find((value) => typeof value === 'string' && value.trim().length > 0);
      return label || 'Conta';
    },
  };
})();