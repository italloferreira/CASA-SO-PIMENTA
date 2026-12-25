/* =============================================
   REPUBLICAR O SITE QUANDO O CATÁLOGO MUDA (páginas prontas, scripts/gerar-paginas.mjs)
   As páginas de produto/kit, a home e as categorias são geradas na publicação da Vercel. Quando o admin
   cria, edita ou apaga produto, kit, banner ou categoria, a API chama o "Deploy Hook" da Vercel para
   publicar de novo com o catálogo atualizado.
   - VERCEL_DEPLOY_HOOK_URL (variável de ambiente no Render): o link do Deploy Hook (Vercel > Settings >
     Git > Deploy Hooks). Sem ela, nada acontece (o site continua funcionando: a página confere com a API).
   - Espera ESPERA_MS depois da ÚLTIMA mudança: várias edições seguidas viram uma publicação só.
   - Só aceita link https://api.vercel.com/... (nunca chama outro endereço).
   ============================================= */

let ESPERA_MS = 2 * 60 * 1000;
let enviar = (url) => fetch(url, { method: 'POST', signal: AbortSignal.timeout(20000) });
let timer = null;
let motivos = [];

const ROTAS_DO_CATALOGO = /^\/api\/(products|kits|banners|categories)(\/|$|\?)/;
const METODOS_DE_ESCRITA = ['POST', 'PUT', 'PATCH', 'DELETE'];

// testes: espera menor e envio simulado
export function configurarRepublicacao({ esperaMs, envio } = {}) {
  if (esperaMs !== undefined) ESPERA_MS = esperaMs;
  if (envio !== undefined) enviar = envio;
}

export function linkDoDeployHook(env = process.env) {
  const url = String(env.VERCEL_DEPLOY_HOOK_URL || '').trim();
  return /^https:\/\/api\.vercel\.com\/[^\s]+$/.test(url) ? url : null;
}

export function agendarRepublicacao(motivo) {
  const url = linkDoDeployHook();
  if (!url) return false;
  motivos.push(motivo);
  if (timer) clearTimeout(timer);
  timer = setTimeout(async function () {
    timer = null;
    const lista = motivos.splice(0);
    try {
      const r = await enviar(url);
      console.log('Páginas prontas: publicação pedida à Vercel (' + (r && r.status) + ') depois de ' + lista.length + ' mudança(s) no catálogo.');
    } catch (err) {
      console.error('Páginas prontas: não foi possível pedir a publicação à Vercel:', err.message);
    }
  }, ESPERA_MS);
  if (timer.unref) timer.unref();
  return true;
}

/* Middleware: depois de uma escrita do admin bem-sucedida nas rotas do catálogo, agenda a republicação. */
export function republicarAoMudarCatalogo(req, res, next) {
  if (METODOS_DE_ESCRITA.includes(req.method) && ROTAS_DO_CATALOGO.test(req.originalUrl || '')) {
    res.on('finish', function () {
      if (res.statusCode >= 200 && res.statusCode < 300 && req.user && req.user.role === 'admin') {
        agendarRepublicacao(req.method + ' ' + String(req.originalUrl).split('?')[0]);
      }
    });
  }
  next();
}
