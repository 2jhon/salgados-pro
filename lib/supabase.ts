import { createClient } from '@supabase/supabase-js';

const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
const FALLBACK_CLIENT_URL = 'https://vvxvwntjwjzalzjiwrmm.supabase.co';
const normalizeClientUrl = (raw?: string): string => {
  const cleaned = String(raw || '').trim().replace(/^["']|["']$/g, '');
  if (!cleaned) return FALLBACK_CLIENT_URL;
  try {
    const parsed = new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`);
    if (parsed.hostname === 'supabase.com' || parsed.hostname.endsWith('.supabase.com')) return FALLBACK_CLIENT_URL;
    return parsed.origin;
  } catch {
    return FALLBACK_CLIENT_URL;
  }
};
const supabaseUrl = normalizeClientUrl(metaEnv?.VITE_SUPABASE_URL);
const supabaseAnonKey = String(metaEnv?.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ2eHZ3bnRqd2p6YWx6aml3cm1tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjYwOTkyMjcsImV4cCI6MjA4MTY3NTIyN30.HrjArI3Mq5dvsYhQXTJw-cL691J7QMhj9ixh6mzz6sI').trim(); 

console.log('[DEBUG_SUPABASE] Initializing Supabase client with url:', supabaseUrl);

const resilientFetch = async (input: RequestInfo | URL, init?: RequestInit | undefined): Promise<Response> => {
  let attempts = 0;
  // Reduzido para 2 tentativas com timeout curto para NUNCA travar a UI do usuário
  const maxAttempts = 2; 
  
  // Extrai a URL para log, lidando com Request objects
  let url = '';
  if (typeof input === 'string') {
    url = input;
  } else if (input instanceof URL) {
    url = input.toString();
  } else if (input instanceof Request) {
    url = input.url;
  }
  
  while (attempts < maxAttempts) {
    const controller = new AbortController();
    // Timeout ágil de 8 segundos (evita filas travadas e spinners infinitos)
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    
    try {
      let currentInput = input;
      if (input instanceof Request && attempts > 0) {
        try {
          currentInput = input.clone();
        } catch (cloneErr) {
          console.warn("[Supabase Fetch] Não foi possível clonar o Request para retry.");
        }
      }

      const response = await fetch(currentInput, { ...init, signal: controller.signal });
      clearTimeout(timeoutId);
      
      // Detecção de Servidor Supabase Pausado ou Desligado (Cloudflare 521 / 503)
      if (response.status === 521 || response.status === 502 || response.status === 504) {
        const errorMsg = "O banco de dados Supabase está pausado ou em hibernação profunda (Erro 521: Servidor web fora do ar). Reative o projeto no painel do Supabase (supabase.com/dashboard).";
        console.error(`[Supabase 521 Paused Project] URL: ${url}`);
        const customErr = new Error(errorMsg);
        (customErr as any).code = 'DB_PAUSED_521';
        (customErr as any).status = response.status;
        (customErr as any).url = url;
        throw customErr;
      }
      
      if (url.includes('auth/v1/token') && url.includes('refresh_token') && response.status === 400) {
         console.warn("[Supabase Auth] Refresh token inválido. Limpando sessão auth...");
         const projectRef = supabaseUrl.split('//')[1]?.split('.')[0] || 'default';
         localStorage.removeItem('supabase-auth-token');
         localStorage.removeItem(`sb-${projectRef}-auth-token`);
      } else if (response.status === 401 || response.status === 403) {
         try {
           const cloned = response.clone();
           const text = await cloned.text();
           if (text.includes('InvalidJWTToken') || text.includes('expired')) {
             console.warn("[Supabase Auth] JWT Expirado ou Inválido. Forçando logout...");
             const projectRef = supabaseUrl.split('//')[1]?.split('.')[0] || 'default';
             localStorage.removeItem('supabase-auth-token');
             localStorage.removeItem(`sb-${projectRef}-auth-token`);
             localStorage.removeItem('logged_user');
             if (typeof window !== 'undefined') window.location.reload();
           }
         } catch(e) {}
      }
      
      return response;
    } catch (err: any) {
      clearTimeout(timeoutId);
      
      // Se for DB_PAUSED_521, não retenta à toa pois o servidor não vai subir em 1 segundo
      if (err?.code === 'DB_PAUSED_521') {
        throw err;
      }

      const msg = (err?.message || String(err)).toLowerCase();
      const errName = err?.name || 'Error';
      
      const isAbort = err.name === 'AbortError' || msg.includes('aborted') || msg.includes('timeout');
      const isNetwork = msg.includes('failed to fetch') || msg.includes('network error') || msg.includes('load failed') || msg.includes('net::err') || msg.includes('dns') || msg.includes('connection refused') || msg.includes('inacessível') || msg.includes('enotfound');
      
      if (isAbort || isNetwork) {
        if (url.includes('refresh_token')) {
           console.warn("[Supabase Auth] Falha de rede no refresh token.");
           throw err; 
        }

        attempts++;
        if (attempts >= maxAttempts) {
          console.warn(`[Supabase Fetch Fast-Fail] URL: ${url} | Name: ${errName} | Msg: ${err.message}`);
          let reason = "Conexão Interrompida: O servidor do banco de dados não respondeu.";
          if (isAbort) reason = "Tempo Limite: O servidor demorou mais de 8s para responder.";
          
          const customErr = new Error(`${reason}
          
DICAS:
1. O projeto no Supabase pode estar pausado por inatividade gratuita. Acesse o painel supabase.com para reativá-lo.
2. Verifique sua conexão com a internet ou alterne para Dados Móveis.`);

          (customErr as any).code = isAbort ? 'TIMEOUT_FETCH' : 'NETWORK_ERROR';
          (customErr as any).status = 0;
          (customErr as any).url = url;
          (customErr as any).originalError = err;
          throw customErr;
        }
        
        // Espera curta de 800ms antes da 2ª tentativa
        await new Promise(resolve => setTimeout(resolve, 800));
      } else {
        console.error(`[Supabase Fetch Error Unrecoverable] URL: ${url} | Name: ${errName} | Msg: ${err.message}`);
        throw err;
      }
    }
  }
  throw new Error("Erro de Conexão com o Banco.");
};

// Validação básica de Sanidade das chaves
if (supabaseAnonKey.length < 50 && !supabaseUrl.includes('localhost')) {
  console.error('!!! AVISO CRÍTICO: Chave Anon do Supabase parece ser curta demais ou inválida. Verifique sua configuração !!!');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
  global: { 
    headers: { 'x-application-name': 'salgados-pro-v3' },
    fetch: resilientFetch
  },
  db: { schema: 'public' }
});

export const registerStockMovement = async (movement: import('../types').StockMovement) => {
  try {
    const { error } = await supabase.from('stock_movements').insert([movement]);
    if (error) {
      console.error('Error registering stock movement:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to register stock movement:', err);
    return false;
  }
};

console.log('[DEBUG_SUPABASE] Client initialized successfully');

export function withTimeout<T>(promise: Promise<T> | PromiseLike<T>, timeoutMs = 90000): Promise<T> {
  let timeoutId: any;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => {
      const err = new Error("Tempo limite da operação excedido.");
      (err as any).code = 'TIMEOUT_PROMISE';
      reject(err);
    }, timeoutMs);
  });

  return Promise.race([
    Promise.resolve(promise).then(
      (val) => { clearTimeout(timeoutId); return val; },
      (err) => { clearTimeout(timeoutId); throw err; }
    ),
    timeoutPromise,
  ]);
}

export const isNetworkError = (error: any): boolean => {
  if (!error) return false;
  const msg = (error.message || String(error)).toLowerCase();
  
  if (
    msg.includes('failed to fetch') ||
    msg.includes('network error') ||
    msg.includes('load failed') ||
    msg.includes('connection refused') ||
    msg.includes('net::err') ||
    msg.includes('cors') ||
    msg.includes('offline or inacessível') ||
    msg.includes('verifique sua conexão') ||
    msg.includes('servidor está online') ||
    msg.includes('inacessível')
  ) {
    return true;
  }
  
  // Apenas TypeError relacionado a fetch deve ser considerado erro de rede
  if (error instanceof TypeError && (msg.includes('fetch') || msg.includes('network'))) {
    return true;
  }
  
  return false;
};

export const isTimeoutError = (error: any): boolean => {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = (error.message || String(error)).toLowerCase();
  return (
    code === '57014' || 
    code === 'PGRST103' || 
    code === 'TIMEOUT_PROMISE' ||
    code === 'TIMEOUT_FETCH' ||
    msg.includes('tempo esgotado') ||
    msg.includes('timeout') || 
    msg.includes('deadline exceeded') ||
    msg.includes('abort') ||
    msg.includes('demorando muito')
  );
};

export const safeStringifyError = (error: any): string => {
  if (error === null || error === undefined) return "Erro desconhecido";
  
  if (error?.code === 'DB_PAUSED_521' || (error as any)?.status === 521 || String(error?.message).includes('521') || String(error?.message).includes('pausado')) {
    return "Banco de Dados Supabase Pausado ou Inativo (Erro 521: Servidor web fora do ar). O projeto gratuito da Supabase pausa após período sem uso. Acesse supabase.com/dashboard para reativá-lo com 1 clique.";
  }

  // Prioriza mensagens customizadas do Nexus/ResilientFetch
  if (error instanceof Error && ((error as any).code === 'NETWORK_ERROR' || (error as any).code === 'TIMEOUT_FETCH')) {
    return error.message;
  }

  if (typeof error === 'string') {
    const low = error.toLowerCase();
    if (low.includes('failed to fetch') || low.includes('network error')) {
      return "Rede Inestável: O servidor está inacessível no momento. Tente novamente em instantes.";
    }
    return error;
  }
  
  if (isNetworkError(error)) return "Problema de Conexão: Seu navegador não conseguiu falar com o servidor. Isso geralmente é bloqueio de Wi-Fi, DNS ou o servidor está em hibernação profunda. Tente usar Dados Móveis.";
  if (isTimeoutError(error)) return "Tempo Esgotado: O servidor demorou mais de 8 segundos para responder. Clique em Limpar Sessão ou tente mais tarde.";

  // Handle native JS Error objects with recursive cause check
  if (error instanceof Error) {
    if (error.message.includes('Failed to fetch')) return "Falha de Rede: Não foi possível carregar os dados. Verifique seu Wi-Fi/DNS ou mude para Dados Móveis.";
    const cause = (error as any).cause;
    const causeStr = cause ? ` (Causa: ${safeStringifyError(cause)})` : '';
    return `${error.name}: ${error.message}${causeStr}`;
  }

  if (typeof error === 'object') {
    // Tenta extrair mensagem de erro padrão do Supabase/Postgrest
    let message = error.message || error.msg || error.error_description || error.description;
    const details = error.details || error.hint;
    const code = error.code;
    
    // If message is an object, recurse
    if (message && typeof message === 'object') {
      message = safeStringifyError(message);
    }
    
    if (message) {
      return `${code ? `[${code}] ` : ''}${message}${details ? ` (${details})` : ''}`;
    }
    
    // Se não tiver mensagem, tenta JSON com proteção circular
    try {
      const seen = new WeakSet();
      const json = JSON.stringify(error, (key, value) => {
        if (typeof value === "object" && value !== null) {
          if (seen.has(value)) return '[Circular]';
          seen.add(value);
        }
        return value;
      }, 2);
      
      if (json && json !== '{}' && json !== '[]') return json;
    } catch {}
    
    // Fallback if object is empty or stringify fails
    try {
        if (error.toString && error.toString !== Object.prototype.toString) {
           return error.toString();
        }
        
        // If it's a plain object with no useful keys or toString
        const keys = Object.keys(error);
        if (keys.length > 0) {
            return `Objeto desconhecido: { ${keys.join(', ')} }`;
        }

        const str = String(error);
        return str === '[object Object]' ? "Erro desconhecido (Objeto não serializável)" : str;
    } catch {
        return "Erro não serializável";
    }
  }
  
  return String(error);
};

export async function withRetry<T>(fn: () => Promise<T>, retries = 1, delay = 1000): Promise<T> {
  try {
    return await fn();
  } catch (error: any) {
    // Se o banco estiver pausado pelo Supabase, não retenta
    if (error?.code === 'DB_PAUSED_521' || (error as any).status === 521 || String(error?.message).includes('521') || String(error?.message).includes('pausado')) {
      throw error;
    }

    const isAuthError = error.status >= 400 && error.status < 500 && error.status !== 429;
    const isRetryable = (error.status === 500 || error.status === 502 || error.status === 503 || error.status === 429 || isNetworkError(error) || isTimeoutError(error)) && !isAuthError;
    
    if (isRetryable && retries > 0) {
      console.warn(`Nexus Resilience: Tentando reconexão em ${delay}ms... (${retries} restantes)`);
      await new Promise(res => setTimeout(res, delay));
      return withRetry(fn, retries - 1, delay * 2);
    }
    throw error;
  }
}

export const upsertInventory = async (workspaceId: string, sectionId: string, itemId: string, quantity: number, minStock?: number) => {
  try {
    const payload: any = {
      workspace_id: workspaceId,
      section_id: sectionId,
      item_id: itemId,
      quantity: quantity,
      updated_at: new Date().toISOString()
    };
    if (minStock !== undefined) {
      payload.min_stock = minStock;
    }
    
    const { error } = await supabase
      .from('inventory')
      .upsert(payload, { onConflict: 'workspace_id, section_id, item_id' });
      
    if (error) throw error;
    return true;
  } catch (err) {
    console.error('Error upserting inventory:', err);
    return false;
  }
};

export const checkDatabaseHealth = async (timeout = 4000, maxAttempts = 1): Promise<{ ok: boolean; isPaused?: boolean; error?: any }> => {
  try {
    console.log('[DEBUG_SUPABASE] Checking DB Health...');
    const result = await withTimeout(
      supabase.from('users').select('id').limit(1), 
      timeout 
    ) as any;
    
    const { error } = result;
    if (error) {
      const code = String(error.code || '');
      if (code === 'PGRST301' || code === '401' || code === '403' || code === 'PGRST116') {
        console.log('[DEBUG_SUPABASE] DB Connected (Restricted RLS - OK)');
        return { ok: true, isPaused: false };
      }
      const isPaused = error?.code === 'DB_PAUSED_521' || (error as any).status === 521 || String(error?.message).includes('521') || String(error?.message).includes('pausado');
      console.warn('[DEBUG_SUPABASE] DB Health returned error:', error.message || error);
      return { ok: false, isPaused, error };
    }
    console.log('[DEBUG_SUPABASE] DB Health OK');
    return { ok: true, isPaused: false };
  } catch (e: any) {
    const isPaused = e?.code === 'DB_PAUSED_521' || e?.status === 521 || String(e?.message).includes('521') || String(e?.message).includes('pausado');
    console.warn('[DEBUG_SUPABASE] DB Health FAIL:', e?.message || e);
    return { ok: false, isPaused, error: e };
  }
};

const isJwtValid = (token?: string | null): boolean => {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const payload = JSON.parse(json);
    if (!payload?.exp) return true;
    // Consider invalid if expiring within 30 seconds
    return Number(payload.exp) * 1000 > Date.now() + 30_000;
  } catch {
    return false;
  }
};

export const getValidAccessToken = async (forceRefresh = false): Promise<string | null> => {
  try {
    if (!forceRefresh) {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (token && isJwtValid(token)) {
        return token;
      }
    }

    // Attempt refresh using existing refresh_token
    try {
      const { data: refData, error: refErr } = await supabase.auth.refreshSession();
      const refToken = refData?.session?.access_token;
      if (!refErr && refToken && isJwtValid(refToken)) {
        return refToken;
      }
    } catch (e) {
      console.warn('[Auth] refreshSession falhou:', e);
    }

    // Clear broken/revoked local Supabase Auth session before re-authenticating
    if (forceRefresh) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    }

    // Fallback: if user is logged in via cached profile in localStorage, re-establish real Auth session
    const savedRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('logged_user') : null;
    if (!savedRaw) return null;

    let savedUser: any = null;
    try {
      savedUser = JSON.parse(savedRaw);
    } catch {
      return null;
    }

    if (!savedUser || savedUser.id === 'user_demo_1' || savedUser.workspaceId === 'ws_demo_company') {
      return null;
    }

    const pin = String(savedUser.accessCode || '').trim();
    if (!pin) return null;

    const candidates: string[] = [];
    if (savedUser.email && String(savedUser.email).includes('@')) {
      candidates.push(String(savedUser.email).trim().toLowerCase());
    }
    const phoneDigits = String(savedUser.phone || '').replace(/\D/g, '');
    if (phoneDigits) {
      candidates.push(`${phoneDigits}@salgados.app`);
      if (phoneDigits.startsWith('55') && phoneDigits.length > 11) {
        candidates.push(`${phoneDigits.slice(2)}@salgados.app`);
      } else if (phoneDigits.length >= 10 && phoneDigits.length <= 11) {
        candidates.push(`55${phoneDigits}@salgados.app`);
      }
    }

    const uniqueEmails = Array.from(new Set(candidates.filter(Boolean)));
    for (const emailCandidate of uniqueEmails) {
      try {
        const res = await supabase.auth.signInWithPassword({ email: emailCandidate, password: pin });
        const tok = res.data?.session?.access_token;
        if (tok && isJwtValid(tok)) {
          return tok;
        }
      } catch {}
    }

    // Sync PIN / auth_id / email_confirm in Auth if Auth password or link was out of sync with users.access_code
    if (savedUser.id && uniqueEmails.length > 0) {
      try {
        const syncRes = await fetch('/api/auth/force-sync-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: savedUser.id, pin })
        });
        if (syncRes.ok) {
          const syncJson = await syncRes.json().catch(() => ({}));
          const emailsToTry = syncJson?.email
            ? Array.from(new Set([String(syncJson.email).toLowerCase(), ...uniqueEmails]))
            : uniqueEmails;
          for (const emailCandidate of emailsToTry) {
            try {
              const res = await supabase.auth.signInWithPassword({ email: emailCandidate, password: pin });
              const tok = res.data?.session?.access_token;
              if (tok && isJwtValid(tok)) return tok;
            } catch {}
          }
        } else {
          // If user never had an Auth account created yet, signUp + relink
          const primaryEmail = uniqueEmails[0];
          const signUpRes = await supabase.auth.signUp({ email: primaryEmail, password: pin });
          if (signUpRes.data?.user?.id) {
            await fetch('/api/auth/relink-user', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ userId: savedUser.id, authId: signUpRes.data.user.id, pin })
            }).catch(() => {});
            if (signUpRes.data?.session?.access_token && isJwtValid(signUpRes.data.session.access_token)) {
              return signUpRes.data.session.access_token;
            }
            const signInAfter = await supabase.auth.signInWithPassword({ email: primaryEmail, password: pin });
            if (signInAfter.data?.session?.access_token && isJwtValid(signInAfter.data.session.access_token)) {
              return signInAfter.data.session.access_token;
            }
          }
        }
      } catch (e) {
        console.warn('[Auth] Falha na ressincronização silenciosa de sessão:', e);
      }
    }

    return null;
  } catch (e) {
    console.warn('[Auth] getValidAccessToken error:', e);
    return null;
  }
};