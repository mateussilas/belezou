// Belezou · acesso ao painel: senha com PBKDF2, sessão em cookie HttpOnly e limite de tentativas
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));
const b64url = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export const ITERACOES = 60000;
export const COOKIE = '__Host-belezou';
const DURACAO = 7 * 24 * 3600; // 7 dias

export async function derivar(senha, salHex, iteracoes) {
  const chave = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  const sal = Uint8Array.from(salHex.match(/../g).map(h => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteracoes }, chave, 256));
}

// comparação em tempo constante
const iguais = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

export const ip = req => req.headers.get('CF-Connecting-IP') || 'desconhecido';

export async function bloqueado(env, req) {
  const agora = Date.now();
  await env.DB.prepare('DELETE FROM tentativas WHERE quando < ?').bind(agora - 3600e3).run();
  const r = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS n FROM tentativas WHERE ip = ? AND quando > ?').bind(ip(req), agora - 15 * 60e3),
    env.DB.prepare('SELECT COUNT(*) AS n FROM tentativas WHERE quando > ?').bind(agora - 3600e3)
  ]);
  return r[0].results[0].n >= 5 || r[1].results[0].n >= 30;
}
export const falhou = (env, req) => env.DB.prepare('INSERT INTO tentativas VALUES (?, ?)').bind(ip(req), Date.now()).run();

export const temAdmin = async env => !!(await env.DB.prepare('SELECT 1 FROM admin WHERE id = 1').first());
export const cadastroAberto = env => !!env.ADMIN_CADASTRO_ATE && Date.now() < Date.parse(env.ADMIN_CADASTRO_ATE);

export async function criarAdmin(env, senha) {
  const sal = hex(aleatorio(16));
  const h = await derivar(senha, sal, ITERACOES);
  await env.DB.prepare('INSERT INTO admin (id, hash, sal, iteracoes, criado_em) VALUES (1, ?, ?, ?, ?)').bind(h, sal, ITERACOES, new Date().toISOString()).run();
}

export async function confereSenha(env, senha) {
  const a = await env.DB.prepare('SELECT hash, sal, iteracoes FROM admin WHERE id = 1').first();
  if (!a) return false;
  return iguais(await derivar(senha, a.sal, a.iteracoes), a.hash);
}

export async function abrirSessao(env) {
  const token = b64url(aleatorio(32));
  const agora = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessoes WHERE expira_em < ?').bind(new Date(agora).toISOString()),
    env.DB.prepare('INSERT INTO sessoes VALUES (?, ?, ?)').bind(await sha256(token), new Date(agora).toISOString(), new Date(agora + DURACAO * 1000).toISOString())
  ]);
  return `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${DURACAO}`;
}

const lerCookie = req => { const m = (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{20,})`)); return m ? m[1] : null; };

export async function sessaoValida(env, req) {
  const t = lerCookie(req); if (!t) return false;
  return !!(await env.DB.prepare('SELECT 1 FROM sessoes WHERE token_hash = ? AND expira_em > ?').bind(await sha256(t), new Date().toISOString()).first());
}

export async function fecharSessao(env, req) {
  const t = lerCookie(req); if (t) await env.DB.prepare('DELETE FROM sessoes WHERE token_hash = ?').bind(await sha256(t)).run();
  return `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
}

// pedidos que mudam dados precisam vir do próprio site
export const mesmaOrigem = req => { const o = req.headers.get('Origin'); return !!o && o === new URL(req.url).origin; };
