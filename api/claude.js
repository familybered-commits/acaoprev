// api/claude.js — Função serverless da Vercel (AÇÃOPREV · Portal do Colaborador)
//
// Faz a ponte entre o portal e a API da Anthropic, guardando a chave no servidor.
// Configuração na Vercel: Project → Settings → Environment Variables
//   ANTHROPIC_API_KEY = sk-ant-...   (Production e Preview)
// Depois de criar a variável, faça um novo deploy.

const MODEL = 'claude-sonnet-5-5';
const MAX_TOKENS_LIMITE = 1000;
const PROMPT_LIMITE = 8000; // caracteres

// Supabase (a chave anon é pública; serve só para validar o token do colaborador)
const SUPABASE_URL = 'https://vzbqclzgfpcivmzzmiqc.supabase.co';
const SUPABASE_ANON = process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ6YnFjbHpnZnBjaXZtenptaXFjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIzMTM5NDIsImV4cCI6MjA5Nzg4OTk0Mn0.nN-BdluxFGDnf324cQon1TBOYVcymAwiWWgZL3sm41U';

// Confirma no Supabase que o token pertence a um usuário logado e cadastrado
async function colaboradorDoToken(token) {
  if (!token) return null;
  const h = { apikey: SUPABASE_ANON, Authorization: 'Bearer ' + token };
  const u = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: h });
  if (!u.ok) return null;
  const c = await fetch(SUPABASE_URL + '/rest/v1/colaboradores?select=user_key', { headers: h });
  if (!c.ok) return null;
  const linhas = await c.json().catch(() => []);
  return Array.isArray(linhas) && linhas[0] ? linhas[0].user_key : null;
}

const ORIGENS_PERMITIDAS = [
  'https://acaoprev.com',
  'https://www.acaoprev.com',
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método não permitido' });
  }

  // Aceita apenas chamadas vindas do próprio site (ou de previews *.vercel.app)
  const origem = req.headers.origin || '';
  if (origem && !ORIGENS_PERMITIDAS.includes(origem) && !/\.vercel\.app$/.test(origem)) {
    return res.status(403).json({ error: 'Origem não autorizada' });
  }

  // Só colaboradores logados no portal podem usar a IA
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  let colab = null;
  try { colab = await colaboradorDoToken(token); } catch { colab = null; }
  if (!colab) {
    return res.status(401).json({ error: 'Faça login no portal para usar a IA' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY não configurada na Vercel' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const prompt = String((body && body.prompt) || '').slice(0, PROMPT_LIMITE);
  const maxTokens = Math.min(Number(body && body.max_tokens) || 600, MAX_TOKENS_LIMITE);
  if (!prompt.trim()) {
    return res.status(400).json({ error: 'Prompt vazio' });
  }

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (d && d.error && d.error.message) || ('Anthropic HTTP ' + r.status);
      return res.status(502).json({ error: msg });
    }

    const text = (d.content || [])
      .filter(b => b.type === 'text')
      .map(b => b.text)
      .join('')
      .trim();

    return res.status(200).json({ text });
  } catch (e) {
    return res.status(502).json({ error: 'Falha ao contatar a IA: ' + (e.message || e) });
  }
}
