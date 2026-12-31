import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import crypto from "crypto";
import { MercadoPagoConfig, Preference, OAuth } from 'mercadopago';
import * as dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

// Carrega variáveis de ambiente do arquivo .env ou .env.example
dotenv.config();

// Configuração do Supabase Admin para atualizar os tokens das lojas
let supabaseAdmin: any = null;

const FALLBACK_SUPABASE_URL = 'https://vvxvwntjwjzalzjiwrmm.supabase.co';
const FALLBACK_SUPABASE_SERVICE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ2eHZ3bnRqd2p6YWx6aml3cm1tIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc2NjA5OTIyNywiZXhwIjoyMDgxNjc1MjI3fQ.KGjXwoLbnfycQOdHLSy564ujtnx2LopIgAGNg1Vo63E';

const cleanEnvVal = (val?: string) => (val || '').trim().replace(/^["']|["']$/g, '');

const normalizeSupabaseUrl = (raw?: string): string => {
  const cleaned = cleanEnvVal(raw);
  if (!cleaned) return '';
  try {
    const withProto = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    const parsed = new URL(withProto);
    // Reject dashboard URLs or bare strings without a valid domain
    if (!parsed.hostname.includes('.') || parsed.hostname === 'supabase.com' || parsed.hostname.endsWith('.supabase.com')) {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
};

function getSupabaseAdmin() {
  if (!supabaseAdmin) {
    // Forçamos a URL limpa (somente origin) e a Service Key do projeto para garantir consistência total
    const supabaseUrl =
      normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL) ||
      normalizeSupabaseUrl(process.env.SUPABASE_URL) ||
      FALLBACK_SUPABASE_URL;
    let supabaseServiceKey =
      cleanEnvVal(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
      cleanEnvVal(process.env.VITE_SUPABASE_SERVICE_ROLE_KEY) ||
      FALLBACK_SUPABASE_SERVICE_KEY;

    // Se a key da hospedagem estiver truncada/inválida ou for de outro projeto enquanto usa o mesmo Supabase URL, usa a do projeto
    if (supabaseUrl.includes('vvxvwntjwjzalzjiwrmm')) {
      try {
        const parts = supabaseServiceKey.split('.');
        const payload = parts.length === 3 ? JSON.parse(Buffer.from(parts[1], 'base64').toString()) : null;
        if (!payload || payload.ref !== 'vvxvwntjwjzalzjiwrmm' || payload.role !== 'service_role') {
          console.warn("[Kernel] SUPABASE_SERVICE_ROLE_KEY da hospedagem incompatível; usando fallback do projeto.");
          supabaseServiceKey = FALLBACK_SUPABASE_SERVICE_KEY;
        }
      } catch {
        supabaseServiceKey = FALLBACK_SUPABASE_SERVICE_KEY;
      }
    }

    try {
      supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      console.log("[Kernel] Supabase Admin inicializado em:", supabaseUrl);
    } catch (e) {
      console.error("[Kernel] Erro ao instanciar Supabase Client:", e);
      return null;
    }
  }
  return supabaseAdmin;
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', true);
app.use(express.json());

// Configuração do Mercado Pago (Super Admin Application)
let mpClient: MercadoPagoConfig | null = null;

function getMPClient() {
  if (!mpClient) {
    const accessToken = process.env.MP_ACCESS_TOKEN || process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.VITE_MP_ACCESS_TOKEN || 'APP_USR-dummy-token-for-oauth';
    mpClient = new MercadoPagoConfig({ accessToken });
  }
  return mpClient;
}

async function startServer() {
  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/db-status", async (req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) return res.json({ ok: false, error: "Supabase Admin não inicializado" });
      
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 3000));
      const dbPromise = supabase.from('users').select('id').limit(1);
      
      const result: any = await Promise.race([dbPromise, timeoutPromise]);
      if (result?.error) {
        return res.json({ ok: false, error: result.error.message, code: result.error.code });
      }
      return res.json({ ok: true });
    } catch (e: any) {
      return res.json({ ok: false, error: e.message || String(e), isDown: true });
    }
  });

  app.post("/api/auth/find-user", async (req, res) => {
    const { identifier } = req.body;
    if (!identifier) return res.status(400).json({ users: [], error: "Identificador não fornecido" });

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) return res.json({ users: [] });

      const clean = String(identifier).trim();
      const isEmail = clean.includes('@');
      const phoneDigits = clean.replace(/\D/g, '');

      let query = supabase.from('users').select('*');
      if (isEmail) {
        query = query.eq('email', clean.toLowerCase());
      } else if (phoneDigits) {
        query = query.or(`phone.eq.${phoneDigits},phone.eq.55${phoneDigits}`);
      } else {
        query = query.eq('email', clean.toLowerCase());
      }

      // Timeout ágil de 4s para não travar a resposta
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("DB Timeout")), 4000));
      const response: any = await Promise.race([query, timeoutPromise]);

      if (response?.data) {
        return res.json({ users: response.data });
      }
      return res.json({ users: [] });
    } catch (e: any) {
      console.warn("[API find-user] Erro ao buscar usuário:", e.message || e);
      return res.json({ users: [], error: e.message });
    }
  });

  // Rota para criar preferência de pagamento (Checkout Pro)
  app.post("/api/mercadopago/create-preference", async (req, res) => {
    const { items, external_reference, workspace_id, returnUrl } = req.body;

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) {
         return res.status(500).json({ error: "Serviço de banco de dados não configurado no servidor." });
      }

      console.log(`[MP] Criando preferência para workspace: ${workspace_id}`);

      if (!workspace_id) {
        console.error("[MP] workspace_id não fornecido");
        return res.status(400).json({ error: "Identificador da loja (workspace_id) não fornecido." });
      }

      // 1. Buscar configurações da loja no Supabase (comissão e token)
      // Forçamos a conversão para string e tratamos possíveis erros de conexão
      let storeProfile: any = null;
      let storeError: any = null;

      try {
        const response = await supabase
          .from('store_profiles')
          .select('*')
          .eq('workspace_id', String(workspace_id).trim())
          .limit(1);
        
        storeProfile = response.data?.[0] || null;
        storeError = response.error;
      } catch (err: any) {
        console.error("[MP] Exceção ao consultar Supabase:", err);
        return res.status(500).json({ 
          error: "Erro na comunicação com o banco de dados.",
          details: err.message || String(err)
        });
      }

      if (storeError) {
        console.error("[MP] Erro retornado pelo Supabase:", storeError);
        return res.status(500).json({ 
          error: "Erro interno no banco de dados ao buscar perfil da loja.", 
          details: storeError.message,
          code: storeError.code,
          hint: storeError.hint
        });
      }

      if (!storeProfile) {
        console.error("[MP] Perfil da loja não encontrado no DB para workspace_id:", workspace_id);
        return res.status(404).json({ error: "Configurações de pagamento da loja não encontradas. Verifique se o perfil da loja foi criado corretamente no painel." });
      }

      // 2. Determinar qual token usar (da loja ou do admin)
      // Se a loja não tem token próprio, tentamos usar o global (fallback)
      const sellerAccessToken = storeProfile.mp_access_token || process.env.MP_ACCESS_TOKEN || process.env.VITE_MP_ACCESS_TOKEN;
      
      if (!sellerAccessToken) {
        console.error("[MP] Nenhum token disponível para workspace:", workspace_id);
        return res.status(400).json({ error: "Esta loja ainda não habilitou pagamentos ou o sistema global não está configurado." });
      }

      const client = new MercadoPagoConfig({ accessToken: sellerAccessToken });
      const preference = new Preference(client);
      
      const host = req.headers['x-forwarded-host'] || req.get('host');
      let baseUrl = returnUrl || `https://${host}`;
      
      if (!returnUrl && (host?.includes('localhost') || host?.includes('127.0.0.1'))) {
        baseUrl = `http://${host}`;
      }

      // Calcular comissão se estiver ativa
      let marketplaceFee = 0;
      if (storeProfile.commission_active && storeProfile.commission_rate > 0) {
        const totalItems = items.reduce((acc: number, item: any) => acc + (item.unit_price * item.quantity), 0);
        marketplaceFee = totalItems * (storeProfile.commission_rate / 100);
        // Garantir 2 casas decimais
        marketplaceFee = Math.round(marketplaceFee * 100) / 100;
      }

      const body: any = {
        items,
        external_reference: external_reference || `REF_${Date.now()}`,
        payer: {
          email: "comprador_salgados@email.com",
          first_name: "Cliente",
          last_name: "Marketplace",
          identification: {
            type: "CPF",
            number: "19100000000"
          }
        },
        payment_methods: {
          excluded_payment_methods: [],
          excluded_payment_types: [],
          installments: 12,
        },
        back_urls: {
          success: `${baseUrl}/`,
          failure: `${baseUrl}/`,
          pending: `${baseUrl}/`,
        },
        auto_return: "approved",
        notification_url: `${baseUrl}/api/mercadopago/webhook`,
        statement_descriptor: "SALGADOSPRO",
      };

      // Se houver comissão, adicionamos o marketplace_fee
      // Nota: Para marketplace_fee funcionar, o pagamento deve ser criado com o token do vendedor (OAuth)
      // e o Super Admin deve ser o dono da aplicação que gerou o token.
      if (marketplaceFee > 0 && storeProfile.mp_access_token) {
        body.marketplace_fee = marketplaceFee;
      }

      const result = await preference.create({ body });

      console.log(`[MP] Preferência criada. Vendedor: ${workspace_id}. Comissão: ${marketplaceFee}`);
      res.json({ id: result.id, init_point: result.init_point });
    } catch (error: any) {
      console.error("[MP] Erro detalhado:", error.message, error.stack);
      res.status(500).json({ error: error.message || "Erro desconhecido ao criar preferência" });
    }
  });

  app.post("/api/auth/find-user", async (req, res) => {
    const { identifier } = req.body;
    if (!identifier) return res.status(400).json({ error: "Missing identifier" });
    
    const lowC = identifier.toLowerCase();
    const isEmail = identifier.includes('@');
    const phoneC = isEmail ? '' : identifier.replace(/\D/g, '');

    try {
      let query = supabaseAdmin.from('users').select('*');
      if (isEmail) query = query.eq('email', lowC);
      else query = query.eq('phone', phoneC);
      
      const { data, error } = await query;
      if (error) throw error;
      res.json({ users: data || [] });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/auth/relink-user", async (req, res) => {
    const { userId, authId, pin } = req.body;
    if (!userId || !authId || !pin) return res.status(400).json({ error: "Missing parameters" });
    try {
      const supabaseAdmin = getSupabaseAdmin();
      const { data: user, error: fetchErr } = await supabaseAdmin.from('users').select('access_code').eq('id', userId).single();
      if (fetchErr) throw fetchErr;
      if (String(user.access_code).trim() !== String(pin).trim()) throw new Error("Invalid access code for relink");
      
      await supabaseAdmin.auth.admin.updateUserById(authId, { password: String(pin).trim(), email_confirm: true }).catch(() => {});
      const { data, error } = await supabaseAdmin.from('users').update({ auth_id: authId }).eq('id', userId).select();
      if (error) throw error;
      res.json({ success: true, user: data[0] });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/auth/force-sync-pin", async (req, res) => {
    const { userId, pin } = req.body || {};
    const cleanPin = String(pin || '').trim();
    if (!userId || cleanPin.length < 4) {
      return res.status(400).json({ error: "Parâmetros inválidos para sincronização." });
    }
    try {
       const supabaseAdmin = getSupabaseAdmin();
       const { data: user } = await supabaseAdmin
         .from('users')
         .select('id, auth_id, access_code, email, phone')
         .eq('id', userId)
         .maybeSingle();

       if (!user || String(user.access_code || '').trim() !== cleanPin) {
           return res.status(400).json({ error: "PIN incompatível ou usuário não encontrado." });
       }

       const cleanPhone = String(user.phone || '').replace(/\D/g, '');
       const targetEmail = (user.email && String(user.email).includes('@')
         ? String(user.email).trim()
         : `${cleanPhone || user.id}@salgados.app`).toLowerCase();

       // 1. Se já possui auth_id, tenta atualizar senha e confirmar e-mail
       if (user.auth_id) {
         const { data: updData, error: updErr } = await supabaseAdmin.auth.admin.updateUserById(user.auth_id, {
           password: cleanPin,
           email_confirm: true
         });
         if (!updErr && updData?.user) {
           return res.json({ success: true, email: (updData.user.email || targetEmail).toLowerCase() });
         }
       }

       // 2. Se auth_id for nulo ou inexistente no Auth, cria ou localiza no Auth e vincula
       const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
         email: targetEmail,
         password: cleanPin,
         email_confirm: true
       });

       if (!createErr && created?.user?.id) {
         await supabaseAdmin.from('users').update({ auth_id: created.user.id }).eq('id', user.id);
         return res.json({ success: true, email: targetEmail });
       }

       // 3. Se o e-mail já existir em auth.users sem link em public.users, localiza e atualiza
       let foundAuthUser: any = null;
       let page = 1;
       while (page <= 10 && !foundAuthUser) {
         const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
         const batch = listData?.users || [];
         foundAuthUser = batch.find((au: any) => String(au.email || '').toLowerCase() === targetEmail) || null;
         if (batch.length < 200) break;
         page++;
       }

       if (foundAuthUser?.id) {
         const { error: fixErr } = await supabaseAdmin.auth.admin.updateUserById(foundAuthUser.id, {
           password: cleanPin,
           email_confirm: true
         });
         if (fixErr) throw fixErr;
         await supabaseAdmin.from('users').update({ auth_id: foundAuthUser.id }).eq('id', user.id);
         return res.json({ success: true, email: targetEmail });
       }

       throw createErr || new Error("Não foi possível sincronizar a conta de autenticação.");
    } catch (e: any) {
       console.error("[Auth force-sync-pin] Erro:", e?.message || e);
       res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/auth/create-user", async (req, res) => {
    const { userData } = req.body;
    if (!userData) return res.status(400).json({ error: "Missing userdata" });
    try {
      const { data, error } = await supabaseAdmin.from('users').insert([userData]).select();
      if (error) throw error;
      res.json({ success: true, user: data[0] });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Rota para PAGAMENTO DE ANÚNCIOS (Vai para a conta do Administrador do Sistema)
  app.post("/api/mercadopago/create-ad-preference", async (req, res) => {
    const { adId, userId, adTitle, price, duration, returnUrl } = req.body;

    try {
      const adminAccessToken = process.env.MP_ACCESS_TOKEN || process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.VITE_MP_ACCESS_TOKEN;
      
      if (!adminAccessToken) {
        return res.status(500).json({ error: "Configuração do sistema incompleta (Token Admin não encontrado)." });
      }

      const client = new MercadoPagoConfig({ accessToken: adminAccessToken });
      const preference = new Preference(client);
      
      const host = req.headers['x-forwarded-host'] || req.get('host');
      let baseUrl = returnUrl || `https://${host}`;
      if (!returnUrl && (host?.includes('localhost') || host?.includes('127.0.0.1'))) {
        baseUrl = `http://${host}`;
      }

      const totalPrice = Number(price);

      const body: any = {
        items: [
          {
            id: adId,
            title: `Impulsionamento: ${adTitle}`,
            quantity: 1,
            unit_price: Number(totalPrice),
            currency_id: 'BRL'
          }
        ],
        external_reference: `AD_BOOST|${userId}|${adId}|${Date.now()}`,
        back_urls: {
          success: `${baseUrl}/?status=approved&type=ad`,
          failure: `${baseUrl}/?status=failure&type=ad`,
          pending: `${baseUrl}/?status=pending&type=ad`,
        },
        auto_return: "approved",
        notification_url: `${baseUrl}/api/mercadopago/webhook`,
        statement_descriptor: "SALGADOSPRO",
      };

      const result = await preference.create({ body });
      res.json({ id: result.id, init_point: result.init_point });
    } catch (error: any) {
      console.error("[MP Ad] Erro:", error.message, error.stack);
      res.status(500).json({ error: error.message || "Erro desconhecido ao gerar checkout do anúncio." });
    }
  });

  // Rota para PAGAMENTO DE PLANOS (Vai para a conta do Administrador do Sistema)
  app.post("/api/mercadopago/create-plan-preference", async (req, res) => {
    const { planId, userId, planName, price, returnUrl } = req.body;

    try {
      // O token do ADMIN deve estar no .env como MP_ACCESS_TOKEN
      const adminAccessToken = process.env.MP_ACCESS_TOKEN || process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.VITE_MP_ACCESS_TOKEN;
      
      if (!adminAccessToken) {
        return res.status(500).json({ error: "Configuração do sistema incompleta (Token Admin não encontrado)." });
      }

      const client = new MercadoPagoConfig({ accessToken: adminAccessToken });
      const preference = new Preference(client);
      
      const host = req.headers['x-forwarded-host'] || req.get('host');
      let baseUrl = returnUrl || `https://${host}`;
      if (!returnUrl && (host?.includes('localhost') || host?.includes('127.0.0.1'))) {
        baseUrl = `http://${host}`;
      }

      const body: any = {
        items: [
          {
            id: planId,
            title: `Assinatura: ${planName}`,
            quantity: 1,
            unit_price: Number(price),
            currency_id: 'BRL'
          }
        ],
        external_reference: `SUBSCRIPTION|${userId}|${planId}|${Date.now()}`,
        back_urls: {
          success: `${baseUrl}/?status=approved&type=plan`,
          failure: `${baseUrl}/?status=failure&type=plan`,
          pending: `${baseUrl}/?status=pending&type=plan`,
        },
        auto_return: "approved",
        notification_url: `${baseUrl}/api/mercadopago/webhook`,
        statement_descriptor: "SALGADOSPRO",
      };

      const result = await preference.create({ body });
      res.json({ id: result.id, init_point: result.init_point });
    } catch (error: any) {
      console.error("[MP Plan] Erro:", error.message, error.stack);
      res.status(500).json({ error: error.message || "Erro desconhecido ao assinar plano." });
    }
  });

  // ==========================================
  // WHATSAPP EVOLUTION API INTEGRATION
  // ==========================================

  // Helper para requisições à Evolution API
  const evoApi = async (method: string, path: string, body?: any) => {
    const rawUrl = process.env.EVOLUTION_API_URL || '';
    const url = rawUrl.endsWith('/') ? rawUrl.slice(0, -1) : rawUrl;
    const key = process.env.EVOLUTION_API_KEY;

    if (!url || url.includes('sua-instancia')) {
      console.error("[Evolution API] URL missing or dummy in process.env");
      throw new Error("Evolution API URL não configurada. Configure em Settings > Secrets.");
    }
    
    try {
      const fullUrl = `${url}${path}`;
      const resp = await fetch(fullUrl, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'apikey': key || ''
        },
        body: body ? JSON.stringify(body) : undefined
      });
      
      const data = await resp.json().catch(() => ({}));
      
      if (!resp.ok) {
        // Handle instance not found as a special case for status checks
        if (resp.status === 404 && path.includes('connectionState')) {
          return { instance: { state: 'not_found' } };
        }
        
        let errorMsg = data?.response?.message?.[0] || data?.error || data?.message || "Erro na Evolution API";
        
        // Verifica se é erro do banco da Evolution
        if (resp.status >= 500 || (typeof errorMsg === 'string' && errorMsg.includes('PrismaClient'))) {
           console.error(`[Evolution API Error] ${path}: 500 - Database/Service Unavailable`);
           throw new Error("Serviço do WhatsApp temporariamente indisponível. Tente novamente mais tarde.");
        }
        
        // Sanitiza erros muito longos
        if (typeof errorMsg === 'string' && errorMsg.length > 200) {
           errorMsg = errorMsg.substring(0, 100) + '...';
        }
        
        console.error(`[Evolution API Error] ${path}:`, errorMsg);
        throw new Error(errorMsg);
      }
      
      return data;
    } catch (err: any) {
      if (!err.message.includes("Serviço do WhatsApp") && !err.message.includes("URL não configurada")) {
         console.error(`[Evolution Connection Error] ${path}:`, err.message);
      }
      throw err;
    }
  };

  // Rota: Criar Instância para uma Loja
  app.post("/api/whatsapp/create-instance", async (req, res) => {
    const { workspaceId } = req.body;
    if (!workspaceId) return res.status(400).json({ error: "workspaceId é obrigatório" });

    try {
      const instanceName = `salpro_${workspaceId.slice(0, 8)}`;
      console.log(`[WA] Creating instance: ${instanceName}`);
      
      // 1. Criar na Evolution
      const result = await evoApi('POST', '/instance/create', {
        instanceName,
        token: workspaceId,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS',
        reject_call: false,
        groups_ignore: true,
        always_online: false,
        read_messages: false,
        read_status: false,
        sync_full_history: false
      });

      // 2. Atualizar no Supabase
      const supabase = getSupabaseAdmin();
      if (supabase) {
        await supabase
          .from('store_profiles')
          .update({ wa_instance_name: instanceName, wa_instance_status: 'DISCONNECTED' })
          .eq('workspace_id', workspaceId);
      }

      res.json(result);
    } catch (error: any) {
      console.error("[Create Instance Error]:", error.message);
      res.status(500).json({ error: error.message || "Erro ao criar instância de WhatsApp" });
    }
  });

  // Cache simples para evitar regeneração constante de QR
  const qrCache = new Map<string, { qrcode: string, timestamp: number }>();

  // Rota: Obter Status/QR Code
  app.get("/api/whatsapp/instance-status/:workspaceId", async (req, res) => {
    const { workspaceId } = req.params;
    const forceRefresh = req.query.force === 'true';

    try {
      const instanceName = `salpro_${workspaceId.slice(0, 8)}`;
      let status;
      
      try {
        status = await evoApi('GET', `/instance/connectionState/${instanceName}`);
      } catch (err: any) {
        if (err.message.includes('not found') || err.message.includes('404')) {
           return res.json({ state: 'DISCONNECTED', qrcode: null, needsCreate: true });
        }
        throw err;
      }
      
      let qrcode = null;
      let newState = "DISCONNECTED";

      if (status.instance?.state === "open") {
        newState = "CONNECTED";
        qrCache.delete(instanceName); // Limpa cache se conectou
      } else if (status.instance?.state === "not_found") {
        newState = "DISCONNECTED";
      } else {
        newState = status.instance?.state === "connecting" || status.instance?.state === "pairing" ? "PAIRING" : "DISCONNECTED";
        
        // Tenta buscar o QR Code se não estiver conectado
        const cached = qrCache.get(instanceName);
        const now = Date.now();
        
        if (!forceRefresh && cached && (now - cached.timestamp < 35000)) {
           qrcode = cached.qrcode;
        } else {
          try {
            console.log(`[WA] Fetching new QR for ${instanceName} (Force: ${forceRefresh})`);
            const qrResult = await evoApi('GET', `/instance/connect/${instanceName}`);
            qrcode = qrResult.base64 || qrResult.code || (qrResult.qrcode && qrResult.qrcode.base64);
            
            if (qrcode) {
              qrCache.set(instanceName, { qrcode, timestamp: now });
            }

            if (newState === "DISCONNECTED") newState = "PAIRING";
          } catch (qrErr: any) {
            console.warn(`[WA] QR Fetch failed for ${instanceName}:`, qrErr.message);
            if (qrErr.message.includes('already connected')) newState = "CONNECTED";
          }
        }
      }

      // Atualizar status no DB se necessário
      const supabase = getSupabaseAdmin();
      if (supabase && (newState === "CONNECTED" || newState === "DISCONNECTED")) {
        await supabase
          .from('store_profiles')
          .update({ wa_instance_status: newState })
          .eq('workspace_id', workspaceId);
      }

      res.json({ state: newState, qrcode });
    } catch (error: any) {
      if (!error.message.includes("Serviço do WhatsApp")) {
         console.error("[Status WA Detail]:", error.message);
      }
      res.json({ state: 'ERROR', error: error.message || "Erro ao consultar status do WhatsApp" });
    }
  });

  // Rota: Desconectar/Remover
  app.post("/api/whatsapp/logout", async (req, res) => {
    const workspaceId = req.body.workspaceId || (req as any).params?.workspaceId;
    
    if (!workspaceId) {
      return res.status(400).json({ error: "workspaceId is required" });
    }

    try {
      const instanceName = `salpro_${workspaceId.slice(0, 8)}`;
      
      // Tentamos o logout e o delete de forma independente para garantir a limpeza
      try { await evoApi('DELETE', `/instance/logout/${instanceName}`); } catch(e) {}
      try { await evoApi('DELETE', `/instance/delete/${instanceName}`); } catch(e) {}

      const supabase = getSupabaseAdmin();
      if (supabase) {
        await supabase
          .from('store_profiles')
          .update({ 
            wa_instance_name: null, 
            wa_instance_status: 'DISCONNECTED', 
            wa_enabled: false 
          })
          .eq('workspace_id', workspaceId);
      }
      res.json({ success: true });
    } catch (error: any) {
      console.error("[Logout WA Error]:", error.message);
      res.status(500).json({ error: "Erro ao desconectar WhatsApp" });
    }
  });

  // Rota para QUITAÇÃO DE NOTAS DE CLIENTES (Checkout Pro transparente)
  app.post("/api/mercadopago/create-note-preference", async (req, res) => {
    const { transactionIds, workspace_id, amount, description, returnUrl } = req.body;

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) return res.status(500).json({ error: "DB não configurado." });

      const ids = Array.isArray(transactionIds) ? transactionIds : [transactionIds];

      const { data: storeProfile } = await supabase
        .from('store_profiles')
        .select('mp_access_token, workspace_id')
        .eq('workspace_id', workspace_id)
        .single();

      const accessToken = storeProfile?.mp_access_token || process.env.MP_ACCESS_TOKEN || process.env.VITE_MP_ACCESS_TOKEN;
      if (!accessToken) return res.status(400).json({ error: "Loja sem checkout configurado." });

      const client = new MercadoPagoConfig({ accessToken });
      const preference = new Preference(client);

      const host = req.headers['x-forwarded-host'] || req.get('host');
      let baseUrl = returnUrl || `https://${host}`;
      if (!returnUrl && (host?.includes('localhost') || host?.includes('127.0.0.1'))) {
        baseUrl = `http://${host}`;
      }

      const externalRef = `NOTE_PAYMENT|${workspace_id}|${ids[0]}|${Date.now()}`;

      const body: any = {
        items: [
          {
            id: ids[0],
            title: `Quitação de Nota: ${description || 'Salgados Pro'}`,
            quantity: 1,
            unit_price: Number(amount),
            currency_id: 'BRL'
          }
        ],
        external_reference: externalRef,
        back_urls: {
          success: `${baseUrl}/?status=approved&type=note_paid&tx=${ids[0]}`,
          failure: `${baseUrl}/?status=failure&type=note_paid&tx=${ids[0]}`,
          pending: `${baseUrl}/?status=pending&type=note_paid&tx=${ids[0]}`,
        },
        auto_return: "approved",
        notification_url: `${baseUrl}/api/mercadopago/webhook`,
        statement_descriptor: "SALGADOSPRO",
      };

      const result = await preference.create({ body });
      
      const { error: updErr } = await supabase
        .from('transactions')
        .update({ mp_preference_id: result.id, external_reference: externalRef })
        .in('id', ids);

      if (updErr) {
        console.error("[MP Note] DB Update Error:", updErr);
      }

      res.json({ id: result.id, init_point: result.init_point });
    } catch (error: any) {
      console.error("[MP Note] Erro:", error.message);
      res.status(500).json({ error: "Erro ao gerar checkout da nota." });
    }
  });

  // Handler unificado para Webhooks do Mercado Pago
  const handleMPWebhook = async (req: any, res: any) => {
    const { action, data, type, user_id: sellerId } = req.body;
    const topic = req.query.topic || type;
    const resourceId = data?.id || req.query.id;

    console.log(`[MP Webhook] Recebido: ${action} | Topic: ${topic} | Seller: ${sellerId} | ID: ${resourceId}`);
    
    res.status(200).send("OK");

    if ((action === "payment.created" || action === "payment.updated" || topic === "payment") && resourceId) {
      try {
        const supabase = getSupabaseAdmin();
        if (!supabase) return;

        const adminAccessToken = process.env.MP_ACCESS_TOKEN || process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.VITE_MP_ACCESS_TOKEN;
        let token = adminAccessToken;

        if (sellerId) {
          const { data: store } = await supabase
            .from('store_profiles')
            .select('mp_access_token')
            .eq('mp_user_id', String(sellerId))
            .single();
          
          if (store?.mp_access_token) {
            token = store.mp_access_token;
          }
        }

        const response = await fetch(`https://api.mercadopago.com/v1/payments/${resourceId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
          if (token !== adminAccessToken) {
             const retryResp = await fetch(`https://api.mercadopago.com/v1/payments/${resourceId}`, {
               headers: { Authorization: `Bearer ${adminAccessToken}` }
             });
             if (retryResp.ok) {
               const payment = await retryResp.json();
               return processPaymentNotification(payment, resourceId, supabase);
             }
          }
          return;
        }

        const payment = await response.json();
        await processPaymentNotification(payment, resourceId, supabase);
      } catch (err) {
        console.error("[MP Webhook Error]:", err);
      }
    }
  };

  
  app.post("/api/admin/hard-delete-workspace", async (req, res) => {
    const { workspaceId, token } = req.body;
    
    if (!workspaceId) return res.status(400).json({ error: "Missing workspaceId" });
    
    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) return res.status(500).json({ error: "No DB" });

      if (token) {
         const { data: { user }, error: userError } = await supabase.auth.getUser(token);
         if (userError || !user || !['hacker3d22@gmail.com', 'brasilanonymous66@gmail.com'].includes(user.email || '')) {
             return res.status(200).json({ success: false, error: "Não autorizado: Acesso negado." });
         }
      } else {
         return res.status(200).json({ success: false, error: "Acesso root não verificado na sessão." });
      }
      
      // Buscar uids para excluir da auth antes de apagar a tabela users
      const { data: usersToKill } = await supabase.from('users').select('auth_id').eq('workspace_id', workspaceId);
      if (usersToKill && usersToKill.length > 0) {
         for (const u of usersToKill) {
            if (u.auth_id) {
               await supabase.auth.admin.deleteUser(u.auth_id).catch(() => {});
            }
         }
      }
      
      const tables = ['store_interactions', 'store_ratings', 'market_telemetry', 'coupons', 'historical_summaries', 'whatsapp_logs', 'payment_webhooks', 'stock_movements', 'store_analytics_views', 'store_analytics_clicks', 'transactions', 'inventory', 'notes', 'ads', 'app_banners', 'customers', 'reports', 'app_config', 'store_profiles', 'users'];
      const results = {};
      
      for (const t of tables) {
         let matchCol = 'workspace_id';
         if (t === 'reports') matchCol = 'reported_workspace_id';
         const { data, error } = await supabase.from(t).delete().eq(matchCol, workspaceId);
         results[t] = error ? error.message : 'ok';
      }
      
      console.log('Admin Delete Workspace:', workspaceId, results);
      return res.json({ success: true, results });
    } catch (err) {
      return res.status(500).json({ error: String(err) });
    }
  });

  app.post("/api/mercadopago/webhook", handleMPWebhook);
  app.post("/api/mercadopago/plan-webhook", handleMPWebhook);

  // --- ADMINISTRAÇÃO DE ANÚNCIOS (ANÁLISE MANUAL E REEMBOLSO) ---
  app.post("/api/admin/ads/approve", async (req, res) => {
    const { adId, token } = req.body;
    
    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) throw new Error("DB Admin failed");

      if (token) {
         const { data: { user }, error: userError } = await supabase.auth.getUser(token);
         if (userError || !user || !['hacker3d22@gmail.com', 'brasilanonymous66@gmail.com'].includes(user.email || '')) {
             return res.status(200).json({ success: false, error: "Não autorizado: Acesso negado." });
         }
      } else {
         return res.status(200).json({ success: false, error: "Acesso root não verificado na sessão." });
      }

      const { error } = await supabase.from('app_banners').update({ 
        is_approved: true, 
        active: true,
        payment_status: 'PAID' 
      }).eq('id', adId);

      if (error) throw error;
      res.json({ success: true });
    } catch (e: any) {
      res.status(200).json({ success: false, error: e.message });
    }
  });

  app.post("/api/admin/ads/refund", async (req, res) => {
    const { adId, token, reason } = req.body;
    
    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) throw new Error("DB Admin failed");

      if (token) {
         const { data: { user }, error: userError } = await supabase.auth.getUser(token);
         if (userError || !user || !['hacker3d22@gmail.com', 'brasilanonymous66@gmail.com'].includes(user.email || '')) {
             return res.status(200).json({ success: false, error: "Não autorizado: Acesso negado." });
         }
      } else {
         return res.status(200).json({ success: false, error: "Acesso root não verificado na sessão." });
      }

      const adminToken = process.env.MP_ACCESS_TOKEN || process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.VITE_MP_ACCESS_TOKEN;

      // 1. Buscar o ID do pagamento
      const { data: ad } = await supabase.from('app_banners').select('mp_payment_id, title').eq('id', adId).single();
      
      if (!ad) throw new Error("Anúncio não encontrado");

      // 2. Tentar estorno no Mercado Pago se houver ID de pagamento
      if (ad.mp_payment_id) {
        console.log(`[MP Refund] Iniciando estorno para o pagamento ${ad.mp_payment_id}`);
        const mpResp = await fetch(`https://api.mercadopago.com/v1/payments/${ad.mp_payment_id}/refunds`, {
          method: 'POST',
          headers: { 
            'Authorization': `Bearer ${adminToken}`,
            'Content-Type': 'application/json'
          }
        });

        if (!mpResp.ok) {
          const errData = await mpResp.json();
          console.error("[MP Refund] Erro MP:", errData);
          // Opcional: Você pode querer parar aqui se o estorno falhar, 
          // ou prosseguir se for apenas um erro de "já estornado".
        }
      }

      // 3. Atualizar o banco para refletir a recusa
      await supabase.from('app_banners').update({ 
        payment_status: 'REFUNDED',
        is_approved: false,
        active: false,
        rejection_reason: reason || "Recusado pelo administrador"
      }).eq('id', adId);

      res.json({ success: true, message: ad.mp_payment_id ? "Anúncio recusado e estorno solicitado." : "Anúncio recusado." });
    } catch (e: any) {
      console.error("[MP Refund] Erro:", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/mercadopago/process-payment-fallback", async (req, res) => {
    const { payment_id, tx_id } = req.query;
    if (!payment_id) return res.status(400).json({ error: "Missing parameters" });

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) return res.status(500).json({ error: "DB admin failed" });

      const adminAccessToken = process.env.MP_ACCESS_TOKEN || process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.VITE_MP_ACCESS_TOKEN;
      let token = adminAccessToken;

      if (tx_id) {
         const { data: tx } = await supabase.from('transactions').select('workspace_id').eq('id', tx_id).single();
         if (tx && tx.workspace_id) {
            const { data: storeProfile } = await supabase.from('store_profiles')
              .select('mp_access_token').eq('workspace_id', tx.workspace_id).single();
            token = storeProfile?.mp_access_token || adminAccessToken;
         }
      }

      let response = await fetch(`https://api.mercadopago.com/v1/payments/${payment_id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.ok && token !== adminAccessToken) {
         response = await fetch(`https://api.mercadopago.com/v1/payments/${payment_id}`, {
           headers: { Authorization: `Bearer ${adminAccessToken}` }
         });
      }

      if (!response.ok) return res.status(400).json({ error: "Payment not found in MP" });

      const payment = await response.json();
      await processPaymentNotification(payment, payment_id, supabase);

      return res.json({ success: true, status: payment.status });
    } catch(e: any) {
       return res.status(500).json({ error: e.message });
    }
  });
  async function processPaymentNotification(payment: any, resourceId: any, supabase: any) {
    const extRef = payment.external_reference || "";
    const status = payment.status;

    console.log(`[MP Process] Pagamento ${resourceId} | Status: ${status} | Ref: ${extRef}`);

    // Auditoria opcional se a tabela existir
    try {
      await supabase.from('payment_webhooks').insert({
        payload: payment,
        status: status === 'approved' ? 'PROCESSED' : 'RECEIVED',
        processed_at: status === 'approved' ? new Date().toISOString() : null
      });
    } catch(e) {}

    if (status !== "approved") return;

    // 1. QUITAÇÃO DE NOTAS (NOTE_PAYMENT)
    if (extRef.startsWith("NOTE_PAYMENT|")) {
       const [_, workspaceId, transactionId] = extRef.split("|");
       console.log(`[PAYMENT] Quitando nota ${transactionId} do workspace ${workspaceId}`);
       
       // Vamos atualizar via Client Admin puro para garantir a baixa mesmo se a Function SQL falhar
       // Buscamos as notas atreladas à esta referência
       const { data: txs, error: fetchErr } = await supabase
         .from('transactions')
         .select('id, customer_name')
         .or(`external_reference.eq.${extRef},mp_preference_id.eq.${extRef}`);

       let rpcError = fetchErr;
       if (!fetchErr && txs && txs.length > 0) {
         const txIds = txs.map((t: any) => t.id);
         const { error: updErr } = await supabase
           .from('transactions')
           .update({
             is_pending: false,
             payment_status: 'APPROVED',
             payment_method: payment.payment_method_id,
             paid_at: new Date().toISOString(),
             workspace_id: workspaceId
           })
           .in('id', txIds);
         rpcError = updErr;
         console.log(`[PAYMENT] ${txs.length} nota(s) atualizada(s) para APPROVED`);
       } else if (!fetchErr) {
         rpcError = new Error("Nota não encontrada para a referência: " + extRef);
       }

       if (!rpcError) {
         // NOTIFICAÇÃO WHATSAPP
         const { data: profile } = await supabase
           .from('store_profiles')
           .select('wa_enabled, wa_instance_name, wa_notify_on_payment, whatsapp, store_name')
           .eq('workspace_id', workspaceId)
           .single();

         console.log("[PAYMENT] Profile configs para WA:", profile);

         if (profile?.wa_enabled && profile?.wa_notify_on_payment && profile?.wa_instance_name) {
           try {
             // Formatar número
             const formatPhone = (p: string) => {
               if (!p) return '';
               let f = p.replace(/\D/g, '');
               if (f.length === 11 && !f.startsWith('55')) f = '55' + f;
               if (f.length === 10 && !f.startsWith('55')) f = '55' + f;
               return f;
             };

             const storePhone = profile.whatsapp ? formatPhone(profile.whatsapp) : '';
             const customerName = txs && txs.length > 0 ? txs[0].customer_name : '';
             
             console.log(`[PAYMENT] Preparando envio de mensagem -> Loja: ${storePhone}, Cliente: ${customerName}`);
             
             const messageStore = `✅ *PAGAMENTO CONFIRMADO!*\n\nA nota no valor de *R$ ${payment.transaction_amount}* acaba de ser quitada via Pix.\n🧑 Cliente: ${customerName || 'Não identificado'}\n\n🏪 *${profile.store_name}*\n📅 ${new Date().toLocaleString('pt-BR')}`;
             
             const sendMsg = async (targetPhone: string, text: string) => {
               if (targetPhone.length >= 10) {
                 console.log(`[PAYMENT] Enviando WA para: ${targetPhone}`);
                 try {
                   await evoApi('POST', `/message/sendText/${profile.wa_instance_name}`, {
                     number: targetPhone,
                     options: { delay: 1200, presence: "composing" },
                     textMessage: { text },
                     text: text
                   });
                   await supabase.from('whatsapp_logs').insert({
                     workspace_id: workspaceId,
                     phone: targetPhone,
                     message: text,
                     status: 'SENT'
                   });
                   console.log(`[PAYMENT] WA enviado com sucesso para ${targetPhone}`);
                 } catch (evoErr: any) {
                   console.error(`[PAYMENT] Erro EvoApi ao enviar msg para ${targetPhone}:`, evoErr.message || evoErr);
                 }
               } else {
                 console.warn(`[PAYMENT] Telefone inválido para envio: ${targetPhone}`);
               }
             };

             if (storePhone) await sendMsg(storePhone, messageStore);

             // Enviar para o cliente
             if (customerName) {
                console.log(`[PAYMENT] Buscando telefone do cliente: ${customerName}`);
                const { data: customerData } = await supabase
                  .from('customers')
                  .select('phone')
                  .eq('workspace_id', workspaceId)
                  .ilike('name', customerName)
                  .limit(1)
                  .maybeSingle();

                console.log(`[PAYMENT] Dados do cliente no DB:`, customerData);

                if (customerData?.phone) {
                  const customerPhone = formatPhone(customerData.phone);
                  const messageClient = `🧾 *COMPROVANTE DE PAGAMENTO*\n\nSeu pagamento de *R$ ${payment.transaction_amount}* foi confirmado e sua nota quitada!\nObrigado pela preferência!\n\n🏪 *${profile.store_name}*\n📅 ${new Date().toLocaleString('pt-BR')}`;
                  if (customerPhone) {
                    await sendMsg(customerPhone, messageClient);
                  }
                } else {
                  console.log(`[PAYMENT] Cliente não tem telefone cadastrado no banco.`);
                }
             }

           } catch (waErr) {
             console.error("[WA Sync Error]:", waErr);
           }
         } else {
           console.log(`[PAYMENT] Store não tem WA ativo, configurado ou notificação habilitada.`);
         }
       } else {
         console.error("[RPC Error]:", rpcError);
       }
    }

    // 2. ASSINATURAS (SUBSCRIPTION)
    if (extRef.startsWith("SUBSCRIPTION|")) {
      const [_, userId, planId] = extRef.split("|");
      const { data: userProfile } = await supabase
        .from('users')
        .select('workspace_id')
        .eq('id', userId)
        .limit(1);
      
      const workspaceId = userProfile?.[0]?.workspace_id;
      const now = new Date();
        const expires = new Date(now.getFullYear(), now.getMonth() + 1, now.getDate()).toISOString();
        await supabase.from('users').update({ pro_expires_at: expires, ad_free_expires_at: expires, active_plan_id: planId, advertiser_expires_at: expires }).eq('id', userId);

    }

    // 3. ANÚNCIOS (AD_BOOST)
    if (extRef.startsWith("AD_BOOST|")) {
      const [_, userId, adId] = extRef.split("|");
      console.log(`[PAYMENT] Ativando pagamento do anúncio ${adId} para usuário ${userId}`);
      
      try {
        // Tentativa de update completo (com novas colunas se existirem)
        const { error: updErr } = await supabase.from('app_banners').update({ 
          payment_status: 'PAID',
          mp_payment_id: String(resourceId), 
          is_approved: false 
        }).eq('id', adId);

        if (updErr && updErr.message.includes('mp_payment_id')) {
           console.warn("[PAYMENT] Coluna mp_payment_id ausente, tentando update simplificado...");
           await supabase.from('app_banners').update({ 
             payment_status: 'PAID',
             is_approved: false 
           }).eq('id', adId);
        } else if (updErr) {
           throw updErr;
        }
      } catch (e: any) {
        console.error("[PAYMENT] Falha ao atualizar anúncio:", e.message || e);
        // Fallback final
        await supabase.from('app_banners').update({ 
          payment_status: 'PAID',
          is_approved: false 
        }).eq('id', adId);
      }
    }
  }

  // ROIAS PARA OAUTH MERCADO PAGO
  app.get("/api/mercadopago/auth-url", (req, res) => {
    const workspaceId = req.query.workspaceId;

    if (!workspaceId) return res.status(400).json({ error: "Missing workspaceId" });

    const clientId = process.env.MP_CLIENT_ID;
    
    // Default fallback
    let baseUrl = process.env.APP_URL || '';
    if (!baseUrl) {
      const host = req.headers['x-forwarded-host'] || req.get('host');
      baseUrl = `https://${host}`;
      if (host?.includes('localhost') || host?.includes('127.0.0.1')) {
        baseUrl = `http://${host}`;
      }
    }
    
    // Normalize to ensure valid url
    try {
        const parsedBase = new URL(baseUrl);
        baseUrl = parsedBase.origin; // e.g. https://domain.com without trailing slashes
    } catch (e) {
        // Remove trailing slash if present
        baseUrl = baseUrl.replace(/\/+$/, '');
    }
    
    const redirectUri = `${baseUrl}/api/mercadopago/callback`;
    
    // Embed the baseUrl securely in the state parameters
    // Mercado Pago allows strings, we will use a separator '|'
    const state = `${workspaceId}|${encodeURIComponent(baseUrl)}`;
    
    const authUrl = `https://auth.mercadopago.com.br/authorization?client_id=${clientId}&response_type=code&platform_id=mp&state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}`;
    
    res.json({ url: authUrl });
  });

  app.get("/api/mercadopago/callback", async (req, res) => {
    const { code, state } = req.query;

    if (!code || !state) {
      return res.status(400).send(`
        <html>
          <body style="font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; background: #f8fafc;">
            <div style="text-align: center; padding: 2rem; background: white; border-radius: 1.5rem; shadow: 0 10px 15px -3px rgba(0,0,0,0.1); border: 2px solid #fee2e2;">
              <h2 style="color: #e11d48;">Erro na Conexão</h2>
              <p>Código de autorização ou Estado não fornecidos pelo Mercado Pago.</p>
              <p style="font-size: 12px; color: #64748b; margin-bottom: 2rem;">A conexão foi cancelada ou estruturada incorretamente.</p>
              <a href="/" style="background: #e11d48; color: white; padding: 10px 20px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">Voltar para o Painel</a>
            </div>
          </body>
        </html>
      `);
    }

    const stateStr = String(state);
    const parts = stateStr.split('|');
    const workspaceId = parts[0];

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) {
         return res.status(500).send("Serviço de banco de dados não configurado.");
      }

      const oauth = new OAuth(getMPClient()!);
      
      let baseUrl = '';
      if (parts.length > 1) {
        baseUrl = decodeURIComponent(parts[1]);
      } else {
        baseUrl = process.env.APP_URL || '';
        if (!baseUrl) {
          const host = req.headers['x-forwarded-host'] || req.get('host');
          baseUrl = `https://${host}`;
          if (host?.includes('localhost') || host?.includes('127.0.0.1')) {
            baseUrl = `http://${host}`;
          }
        }
      }
      
      try {
          const parsedBase = new URL(baseUrl);
          baseUrl = parsedBase.origin;
      } catch (e) {
          baseUrl = baseUrl.replace(/\/+$/, '');
      }
      
      const redirectUri = `${baseUrl}/api/mercadopago/callback`;

      const response = await oauth.create({
        body: {
          client_id: process.env.MP_CLIENT_ID || '',
          client_secret: process.env.MP_CLIENT_SECRET || '',
          code: String(code),
          redirect_uri: redirectUri
        }
      });

      // Atualizar o store_profile com os novos tokens
      // Usamos upsert para o caso de o perfil não ter sido criado corretamente no registro
      const { error } = await supabase
        .from('store_profiles')
        .upsert({
          workspace_id: workspaceId,
          mp_access_token: response.access_token,
          mp_refresh_token: response.refresh_token,
          mp_user_id: String(response.user_id),
          mp_public_key: response.public_key,
          active: true // Forçamos ativação ao conectar pagamento
        }, { onConflict: 'workspace_id' });

      // Pode falhar silenciosamente se o servidor não tiver a SERVICE_ROLE_KEY
      if (error) console.error("Database update error:", error);

      res.send(`
        <html>
          <body style="font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; background: #f8fafc;">
            <div style="text-align: center; padding: 2rem; background: white; border-radius: 1.5rem; shadow: 0 10px 15px -3px rgba(0,0,0,0.1);">
              <h2 style="color: #059669;">Conectado com Sucesso!</h2>
              <p>Sua loja agora está integrada ao Mercado Pago.</p>
              <p>Concluindo configuração... Aguarde.</p>
              <script>
                setTimeout(() => {
                  const payloadRaw = encodeURIComponent(JSON.stringify({
                       mpAccessToken: "${response.access_token}",
                       mpRefreshToken: "${response.refresh_token}",
                       mpUserId: "${response.user_id}",
                       mpPublicKey: "${response.public_key}"
                  }));
                  
                  try {
                    if (window.opener && !window.opener.closed) {
                      window.opener.postMessage({ 
                         type: 'MP_AUTH_SUCCESS', 
                         payload: {
                           mpAccessToken: "${response.access_token}",
                           mpRefreshToken: "${response.refresh_token}",
                           mpUserId: "${response.user_id}",
                           mpPublicKey: "${response.public_key}"
                         }
                      }, '*');
                      window.close();
                    }
                  } catch (e) {
                    console.error("Erro no proxy client-side", e);
                  }
                  
                  // Fallback visual caso window.close() falhe (cross origin isolado) ou aba tenha sido aberta em webview
                  setTimeout(() => {
                     window.location.href = '/?mp_auth=' + payloadRaw;
                  }, 1000);
                  
                }, 500);
              </script>
            </div>
          </body>
        </html>
      `);
    } catch (error: any) {
      console.error("[MP OAuth Error]:", error);
      res.status(500).send(`
        <html>
          <body style="font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; background: #f8fafc;">
            <div style="text-align: center; padding: 2rem; background: white; border-radius: 1.5rem; shadow: 0 10px 15px -3px rgba(0,0,0,0.1); border: 2px solid #fee2e2;">
              <h2 style="color: #e11d48;">Erro na Conexão</h2>
              <p>Ocorreu um erro ao processar a autorização do Mercado Pago.</p>
              <p style="font-size: 14px; color: #334155; margin-bottom: 1rem; text-align: left; background: #f1f5f9; padding: 1rem; border-radius: 8px;">
                <strong>Atenção:</strong> Se você está no celular e houve recarregamento da página, a autorização expirou. Tente novamente.<br/><br/>
                Se o erro persistir, significa que o painel do Mercado Pago não reconheceu a URL de redirecionamento deste dispositivo.<br/>
                Certifique-se de acessar a aba <strong>Sistema &rarr; Vitrine</strong> e adicionar <strong>OBRIGATORIAMENTE</strong> o link exato gerado lá.
              </p>
              <p style="font-size: 12px; color: #64748b; margin-bottom: 2rem;">Ou verifique suas chaves (Client ID e Secret).</p>
              <a href="/" style="background: #e11d48; color: white; padding: 10px 20px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">Voltar para o Painel</a>
            </div>
          </body>
        </html>
      `);
    }
  });

  // ==========================================
  // LINKS DE TURNO PARA FUNCIONÁRIOS (WHATSAPP)
  // ==========================================

  const isMissingTableError = (err: any) => {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return code === '42P01' || code === 'PGRST205' || msg.includes('could not find the table') || msg.includes('does not exist');
  };

  const verifyWorkspaceCaller = async (req: any, res: any, expectedWorkspaceId: string) => {
    let supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(500).json({ error: "Banco de dados indisponível no servidor." });
      return null;
    }

    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: "Sessão não autenticada. Faça login novamente." });
      return null;
    }

    let { data: authData, error: authError } = await supabase.auth.getUser(token);
    const errLower = String(authError?.message || '').toLowerCase();
    if (
      authError &&
      (errLower.includes('invalid api key') ||
        errLower.includes('invalid path') ||
        errLower.includes('unexpected') ||
        errLower.includes('fetch failed'))
    ) {
      const fallbackAdmin = createClient(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_SERVICE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const retry = await fallbackAdmin.auth.getUser(token);
      if (!retry.error && retry.data?.user) {
        authData = retry.data;
        authError = null;
        supabase = fallbackAdmin;
      }
    }

    if (authError || !authData?.user) {
      const reason = authError?.message ? ` (${authError.message})` : '';
      console.warn("[ShiftLink Auth] getUser falhou:", authError?.message || "Usuário ausente para token");
      res.status(401).json({ error: `Token de sessão inválido ou expirado.${reason}` });
      return null;
    }

    const authUser = authData.user;
    const isSuperAdmin = ['hacker3d22@gmail.com', 'brasilanonymous66@gmail.com'].includes((authUser.email || '').toLowerCase());
    const cleanTargetWs = String(expectedWorkspaceId || '').trim().toLowerCase();

    const candidates: any[] = [];
    const { data: byAuthId } = await supabase
      .from('users')
      .select('id, workspace_id, role, name, assigned_section_id, email')
      .eq('auth_id', authUser.id);
    if (Array.isArray(byAuthId)) candidates.push(...byAuthId);

    if (authUser.email) {
      const { data: byEmail } = await supabase
        .from('users')
        .select('id, workspace_id, role, name, assigned_section_id, email')
        .eq('email', authUser.email.toLowerCase());
      if (Array.isArray(byEmail)) {
        for (const row of byEmail) {
          if (!candidates.some(c => String(c.id) === String(row.id))) candidates.push(row);
        }
      }
    }

    const roleScore = (u: any) => {
      const wsMatch = cleanTargetWs && String(u.workspace_id || '').trim().toLowerCase() === cleanTargetWs ? 10 : 0;
      if (u.role === 'OWNER') return wsMatch + 4;
      if (String(u.role || '').includes('MANAGER')) return wsMatch + 3;
      if (u.role !== 'CUSTOMER') return wsMatch + 2;
      return wsMatch + 1;
    };
    candidates.sort((a, b) => roleScore(b) - roleScore(a));
    const callerProfile: any = candidates[0] || null;

    if (!callerProfile && !isSuperAdmin) {
      res.status(403).json({ error: "Perfil de usuário não autorizado." });
      return null;
    }

    const callerWs = String(callerProfile?.workspace_id || '').trim().toLowerCase();

    if (!isSuperAdmin && (!cleanTargetWs || callerWs !== cleanTargetWs)) {
      res.status(403).json({ error: "Acesso negado para este workspace." });
      return null;
    }

    if (!isSuperAdmin && callerProfile?.role === 'CUSTOMER') {
      res.status(403).json({ error: "Clientes não podem gerenciar links de turno." });
      return null;
    }

    return { supabase, caller: callerProfile, isSuperAdmin };
  };

  const mapShiftLinkRecord = (row: any) => ({
    id: String(row.id),
    workspaceId: String(row.workspace_id || '').trim().toLowerCase(),
    managerId: String(row.manager_id || ''),
    managerName: row.manager_name || undefined,
    sectionId: String(row.section_id || ''),
    sectionName: row.section_name || undefined,
    token: String(row.token || ''),
    isActive: !!row.is_active,
    createdAt: row.created_at,
    revokedAt: row.revoked_at || undefined
  });

  const mapShiftReportRecord = (row: any) => ({
    id: String(row.id),
    workspaceId: String(row.workspace_id || '').trim().toLowerCase(),
    linkId: String(row.link_id || ''),
    managerId: String(row.manager_id || ''),
    sectionId: String(row.section_id || ''),
    sectionName: row.section_name || undefined,
    staffName: String(row.staff_name || 'Funcionário'),
    needsNotes: String(row.needs_notes || ''),
    wasteItems: Array.isArray(row.waste_items) ? row.waste_items : [],
    leftoverItems: Array.isArray(row.leftover_items) ? row.leftover_items : [],
    status: row.status || 'PENDING',
    appliedBy: row.applied_by || undefined,
    appliedAt: row.applied_at || undefined,
    createdAt: row.created_at
  });

  // Fallback helpers using `notes` table when SQL migration hasn't been executed yet
  const fetchFallbackLinks = async (supabase: any, filter: { workspaceId?: string; token?: string }) => {
    let q = supabase.from('notes').select('*').eq('created_by_id', '__SHIFT_LINK__').order('created_at', { ascending: false }).limit(200);
    if (filter.workspaceId) q = q.eq('workspace_id', filter.workspaceId);
    const { data, error } = await q;
    if (error || !data) return [];
    const parsed = data.map((n: any) => {
      try {
        const obj = JSON.parse(n.content);
        return { ...obj, id: obj.id || String(n.id), _noteId: String(n.id), created_at: obj.created_at || n.created_at };
      } catch {
        return null;
      }
    }).filter(Boolean);
    if (filter.token) return parsed.filter((l: any) => l.token === filter.token);
    return parsed;
  };

  const fetchFallbackReports = async (supabase: any, workspaceId: string) => {
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('workspace_id', workspaceId)
      .eq('created_by_id', '__SHIFT_REPORT__')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error || !data) return [];
    return data.map((n: any) => {
      try {
        const obj = JSON.parse(n.content);
        return { ...obj, id: obj.id || String(n.id), _noteId: String(n.id), created_at: obj.created_at || n.created_at };
      } catch {
        return null;
      }
    }).filter(Boolean);
  };

  // Authenticated: Get or create active shift link for a manager + section
  app.post("/api/shift-links/get-or-create", async (req, res) => {
    const { workspaceId, managerId, sectionId, regenerate } = req.body || {};
    const cleanWs = String(workspaceId || '').trim().toLowerCase();
    const cleanManagerId = String(managerId || '').trim();
    const cleanSectionId = String(sectionId || '').trim();

    if (!cleanWs || !cleanManagerId || !cleanSectionId) {
      return res.status(400).json({ error: "workspaceId, managerId e sectionId são obrigatórios." });
    }

    try {
      const authCtx = await verifyWorkspaceCaller(req, res, cleanWs);
      if (!authCtx) return;
      const { supabase, caller, isSuperAdmin } = authCtx;

      // Managers can only generate/regenerate links for themselves and sections assigned to them
      if (!isSuperAdmin && caller?.role !== 'OWNER') {
        if (String(caller.id) !== cleanManagerId) {
          return res.status(403).json({ error: "Gerentes só podem gerenciar o próprio link." });
        }
        const rawAssigned = caller.assigned_section_id;
        const assignedList: string[] = Array.isArray(rawAssigned)
          ? rawAssigned.map(String)
          : (typeof rawAssigned === 'string' && rawAssigned.trim() ? rawAssigned.split(',').map((s: string) => s.trim()) : []);
        if (!assignedList.includes(cleanSectionId)) {
          return res.status(403).json({ error: "Esta aba não está vinculada à sua conta." });
        }
      }

      const [{ data: mgrRow }, { data: secRow }] = await Promise.all([
        supabase.from('users').select('id, name, workspace_id').eq('id', cleanManagerId).maybeSingle(),
        supabase.from('app_config').select('id, name, workspace_id').eq('id', cleanSectionId).maybeSingle()
      ]);

      if (!mgrRow || String(mgrRow.workspace_id || '').trim().toLowerCase() !== cleanWs) {
        return res.status(404).json({ error: "Gerente não encontrado neste workspace." });
      }
      if (!secRow || String(secRow.workspace_id || '').trim().toLowerCase() !== cleanWs) {
        return res.status(404).json({ error: "Aba/Seção não encontrada neste workspace." });
      }

      // Check existing table
      const { data: existingLinks, error: selErr } = await supabase
        .from('manager_shift_links')
        .select('*')
        .eq('workspace_id', cleanWs)
        .eq('manager_id', cleanManagerId)
        .eq('section_id', cleanSectionId)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(1);

      if (!selErr) {
        if (existingLinks && existingLinks.length > 0 && !regenerate) {
          return res.json({ link: mapShiftLinkRecord(existingLinks[0]) });
        }

        if (regenerate) {
          await supabase
            .from('manager_shift_links')
            .update({ is_active: false, revoked_at: new Date().toISOString() })
            .eq('workspace_id', cleanWs)
            .eq('manager_id', cleanManagerId)
            .eq('section_id', cleanSectionId)
            .eq('is_active', true);
        }

        const token = crypto.randomBytes(24).toString('hex');
        const { data: inserted, error: insErr } = await supabase
          .from('manager_shift_links')
          .insert([{
            workspace_id: cleanWs,
            manager_id: cleanManagerId,
            manager_name: mgrRow.name,
            section_id: cleanSectionId,
            section_name: secRow.name,
            token,
            is_active: true
          }])
          .select()
          .single();

        if (insErr) throw insErr;
        return res.json({ link: mapShiftLinkRecord(inserted) });
      }

      if (!isMissingTableError(selErr)) throw selErr;

      // Fallback via notes table
      const fbLinks = await fetchFallbackLinks(supabase, { workspaceId: cleanWs });
      const activeFb = fbLinks.find((l: any) => l.manager_id === cleanManagerId && l.section_id === cleanSectionId && l.is_active);
      if (activeFb && !regenerate) {
        return res.json({ link: mapShiftLinkRecord(activeFb) });
      }

      if (regenerate) {
        const toRevoke = fbLinks.filter((l: any) => l.manager_id === cleanManagerId && l.section_id === cleanSectionId && l.is_active);
        for (const oldLink of toRevoke) {
          const updatedPayload = { ...oldLink, is_active: false, revoked_at: new Date().toISOString() };
          delete updatedPayload._noteId;
          await supabase.from('notes').update({ content: JSON.stringify(updatedPayload) }).eq('id', oldLink._noteId);
        }
      }

      const newId = crypto.randomUUID();
      const token = crypto.randomBytes(24).toString('hex');
      const linkObj = {
        id: newId,
        workspace_id: cleanWs,
        manager_id: cleanManagerId,
        manager_name: mgrRow.name,
        section_id: cleanSectionId,
        section_name: secRow.name,
        token,
        is_active: true,
        created_at: new Date().toISOString()
      };

      const { error: fbInsErr } = await supabase.from('notes').insert([{
        workspace_id: cleanWs,
        created_by_id: '__SHIFT_LINK__',
        created_by_name: 'Sistema Turno',
        content: JSON.stringify(linkObj),
        type: 'LOG',
        is_read: true
      }]);
      if (fbInsErr) throw fbInsErr;

      return res.json({ link: mapShiftLinkRecord(linkObj) });
    } catch (e: any) {
      console.error("[ShiftLink get-or-create] Erro:", e);
      return res.status(500).json({ error: e.message || "Erro ao gerar link do turno." });
    }
  });

  // Public (token-protected): Load safe shift context & section products for employee
  app.get("/api/shift-link/:token", async (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{24,64}$/i.test(token)) {
      return res.status(400).json({ error: "Link inválido." });
    }

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) return res.status(500).json({ error: "Servidor indisponível." });

      let linkRow: any = null;
      const { data: dbLink, error: linkErr } = await supabase
        .from('manager_shift_links')
        .select('*')
        .eq('token', token)
        .eq('is_active', true)
        .maybeSingle();

      if (!linkErr) {
        linkRow = dbLink;
      } else if (isMissingTableError(linkErr)) {
        const fbLinks = await fetchFallbackLinks(supabase, { token });
        linkRow = fbLinks.find((l: any) => l.is_active) || null;
      } else {
        throw linkErr;
      }

      if (!linkRow) {
        return res.status(404).json({ error: "Link expirado ou desativado pelo gerente. Peça um novo link pelo WhatsApp." });
      }

      const [{ data: secData }, { data: storeData }] = await Promise.all([
        supabase.from('app_config').select('id, name, type, items').eq('id', linkRow.section_id).maybeSingle(),
        supabase.from('store_profiles').select('name, logo_url').eq('workspace_id', linkRow.workspace_id).limit(1).maybeSingle()
      ]);

      if (!secData) {
        return res.status(404).json({ error: "Aba vinculada a este link não foi encontrada." });
      }

      const rawItems = Array.isArray(secData.items) ? secData.items : [];
      // Expose strictly non-financial item fields (no prices, no costs)
      const safeItems = rawItems.map((it: any) => ({
        id: String(it.id),
        name: String(it.name || 'Item'),
        category: it.category ? String(it.category) : 'Geral',
        imageUrl: it.imageUrl || undefined
      }));

      return res.json({
        linkId: String(linkRow.id),
        sectionId: String(secData.id),
        sectionName: String(secData.name || linkRow.section_name || 'Barraca'),
        sectionType: String(secData.type || 'STALL_STYLE'),
        managerName: String(linkRow.manager_name || 'Gerente'),
        storeName: String(storeData?.name || 'Salgados Pro'),
        storeLogo: storeData?.logo_url || undefined,
        items: safeItems
      });
    } catch (e: any) {
      console.error("[ShiftLink GET] Erro:", e);
      return res.status(500).json({ error: "Erro ao carregar dados do turno." });
    }
  });

  // Public (token-protected): Submit shift report (needs + waste/used + leftovers)
  app.post("/api/shift-link/:token/submit", async (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{24,64}$/i.test(token)) {
      return res.status(400).json({ error: "Link inválido." });
    }

    const { staffName, needsNotes, wasteItems, leftoverItems } = req.body || {};
    const cleanStaffName = String(staffName || '').trim().slice(0, 80);
    const cleanNeedsNotes = String(needsNotes || '').trim().slice(0, 1000);

    if (!cleanStaffName) {
      return res.status(400).json({ error: "Informe seu nome antes de enviar." });
    }

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) return res.status(500).json({ error: "Servidor indisponível." });

      let linkRow: any = null;
      let usingFallback = false;

      const { data: dbLink, error: linkErr } = await supabase
        .from('manager_shift_links')
        .select('*')
        .eq('token', token)
        .eq('is_active', true)
        .maybeSingle();

      if (!linkErr) {
        linkRow = dbLink;
      } else if (isMissingTableError(linkErr)) {
        usingFallback = true;
        const fbLinks = await fetchFallbackLinks(supabase, { token });
        linkRow = fbLinks.find((l: any) => l.is_active) || null;
      } else {
        throw linkErr;
      }

      if (!linkRow) {
        return res.status(404).json({ error: "Este link não está mais ativo. Solicite um novo ao gerente." });
      }

      const { data: secData } = await supabase
        .from('app_config')
        .select('id, name, items')
        .eq('id', linkRow.section_id)
        .maybeSingle();

      if (!secData) {
        return res.status(404).json({ error: "Seção não encontrada." });
      }

      const validItemsMap = new Map<string, string>();
      (Array.isArray(secData.items) ? secData.items : []).forEach((it: any) => {
        validItemsMap.set(String(it.id), String(it.name || 'Item'));
      });

      const sanitizedWaste: Array<{ itemId: string; itemName: string; qty: number; kind: 'WASTE' | 'USED' }> = [];
      if (Array.isArray(wasteItems)) {
        for (const w of wasteItems) {
          const itemId = String(w?.itemId || '');
          const officialName = validItemsMap.get(itemId);
          const qty = Number(w?.qty);
          const kind = w?.kind === 'USED' ? 'USED' : 'WASTE';
          if (officialName && Number.isFinite(qty) && qty > 0 && qty <= 100000) {
            sanitizedWaste.push({ itemId, itemName: officialName, qty, kind });
          }
        }
      }

      const sanitizedLeftovers: Array<{ itemId: string; itemName: string; qty: number }> = [];
      if (Array.isArray(leftoverItems)) {
        for (const l of leftoverItems) {
          const itemId = String(l?.itemId || '');
          const officialName = validItemsMap.get(itemId);
          const qty = Number(l?.qty);
          if (officialName && Number.isFinite(qty) && qty >= 0 && qty <= 100000) {
            sanitizedLeftovers.push({ itemId, itemName: officialName, qty });
          }
        }
      }

      if (!cleanNeedsNotes && sanitizedWaste.length === 0 && sanitizedLeftovers.length === 0) {
        return res.status(400).json({ error: "Preencha pelo menos uma anotação, desperdício/uso ou sobra." });
      }

      if (!usingFallback) {
        const { data: inserted, error: insErr } = await supabase
          .from('staff_shift_reports')
          .insert([{
            workspace_id: linkRow.workspace_id,
            link_id: String(linkRow.id),
            manager_id: String(linkRow.manager_id),
            section_id: String(linkRow.section_id),
            section_name: String(secData.name || linkRow.section_name || ''),
            staff_name: cleanStaffName,
            needs_notes: cleanNeedsNotes,
            waste_items: sanitizedWaste,
            leftover_items: sanitizedLeftovers,
            status: 'PENDING'
          }])
          .select()
          .single();

        if (!insErr && inserted) {
          return res.json({ success: true, report: mapShiftReportRecord(inserted) });
        }
        if (insErr && !isMissingTableError(insErr)) throw insErr;
      }

      // Fallback storage in notes table
      const newReportObj = {
        id: crypto.randomUUID(),
        workspace_id: String(linkRow.workspace_id),
        link_id: String(linkRow.id),
        manager_id: String(linkRow.manager_id),
        section_id: String(linkRow.section_id),
        section_name: String(secData.name || linkRow.section_name || ''),
        staff_name: cleanStaffName,
        needs_notes: cleanNeedsNotes,
        waste_items: sanitizedWaste,
        leftover_items: sanitizedLeftovers,
        status: 'PENDING',
        created_at: new Date().toISOString()
      };

      const { error: fbInsErr } = await supabase.from('notes').insert([{
        workspace_id: linkRow.workspace_id,
        created_by_id: '__SHIFT_REPORT__',
        created_by_name: cleanStaffName,
        content: JSON.stringify(newReportObj),
        type: 'LOG',
        is_read: true
      }]);
      if (fbInsErr) throw fbInsErr;

      return res.json({ success: true, report: mapShiftReportRecord(newReportObj) });
    } catch (e: any) {
      console.error("[ShiftLink SUBMIT] Erro:", e);
      return res.status(500).json({ error: e.message || "Erro ao enviar anotação do turno." });
    }
  });

  // Authenticated: Fetch pending shift reports for a section/workspace
  app.get("/api/shift-reports/pending", async (req, res) => {
    const cleanWs = String(req.query.workspaceId || '').trim().toLowerCase();
    const cleanSectionId = String(req.query.sectionId || '').trim();

    if (!cleanWs || !cleanSectionId) {
      return res.status(400).json({ error: "workspaceId e sectionId são obrigatórios." });
    }

    try {
      const authCtx = await verifyWorkspaceCaller(req, res, cleanWs);
      if (!authCtx) return;
      const { supabase } = authCtx;

      const { data, error } = await supabase
        .from('staff_shift_reports')
        .select('*')
        .eq('workspace_id', cleanWs)
        .eq('section_id', cleanSectionId)
        .eq('status', 'PENDING')
        .order('created_at', { ascending: false });

      if (!error) {
        return res.json({ reports: (data || []).map(mapShiftReportRecord) });
      }
      if (!isMissingTableError(error)) throw error;

      const fbReports = await fetchFallbackReports(supabase, cleanWs);
      const pendingFb = fbReports.filter((r: any) => r.section_id === cleanSectionId && r.status === 'PENDING');
      return res.json({ reports: pendingFb.map(mapShiftReportRecord) });
    } catch (e: any) {
      console.error("[ShiftReports pending] Erro:", e);
      return res.status(500).json({ error: e.message || "Erro ao consultar contagens pendentes." });
    }
  });

  // Authenticated: Mark a shift report as APPLIED or DISMISSED
  app.post("/api/shift-reports/:id/resolve", async (req, res) => {
    const reportId = String(req.params.id || '').trim();
    const { workspaceId, status, appliedBy } = req.body || {};
    const cleanWs = String(workspaceId || '').trim().toLowerCase();
    const targetStatus = status === 'DISMISSED' ? 'DISMISSED' : 'APPLIED';

    if (!reportId || !cleanWs) {
      return res.status(400).json({ error: "ID do apontamento e workspaceId são obrigatórios." });
    }

    try {
      const authCtx = await verifyWorkspaceCaller(req, res, cleanWs);
      if (!authCtx) return;
      const { supabase, caller } = authCtx;

      const resolverName = String(appliedBy || caller?.name || 'Gerente');
      const nowIso = new Date().toISOString();

      const { data, error } = await supabase
        .from('staff_shift_reports')
        .update({ status: targetStatus, applied_by: resolverName, applied_at: nowIso })
        .eq('id', reportId)
        .eq('workspace_id', cleanWs)
        .select()
        .maybeSingle();

      if (!error && data) {
        return res.json({ success: true, report: mapShiftReportRecord(data) });
      }
      if (error && !isMissingTableError(error)) throw error;

      const fbReports = await fetchFallbackReports(supabase, cleanWs);
      const target = fbReports.find((r: any) => r.id === reportId);
      if (!target) return res.status(404).json({ error: "Apontamento não encontrado." });

      const updatedPayload = { ...target, status: targetStatus, applied_by: resolverName, applied_at: nowIso };
      delete updatedPayload._noteId;
      await supabase.from('notes').update({ content: JSON.stringify(updatedPayload) }).eq('id', target._noteId);

      return res.json({ success: true, report: mapShiftReportRecord(updatedPayload) });
    } catch (e: any) {
      console.error("[ShiftReports resolve] Erro:", e);
      return res.status(500).json({ error: e.message || "Erro ao atualizar apontamento." });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
