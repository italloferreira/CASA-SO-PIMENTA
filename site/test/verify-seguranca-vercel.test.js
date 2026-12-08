import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

/* Cabeçalhos de segurança da Vercel (vercel.json) e a Content-Security-Policy do site.
   A CSP começa em modo Report-Only (só avisa). Quando virar bloqueante, a chave passa a ser
   "Content-Security-Policy": estes testes valem para as duas formas. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const RAIZ = path.resolve(SITE_DIR, '..');
const SITE = 'https://www.casasopimenta.com.br';

const vercel = JSON.parse(readFileSync(path.join(RAIZ, 'vercel.json'), 'utf-8'));
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');

function arquivos(dir, extensoes) {
  const lista = [];
  for (const nome of readdirSync(dir)) {
    const caminho = path.join(dir, nome);
    if (statSync(caminho).isDirectory()) lista.push(...arquivos(caminho, extensoes));
    else if (extensoes.some((e) => nome.endsWith(e))) lista.push(caminho);
  }
  return lista;
}

const HTMLS = arquivos(path.join(SITE_DIR, 'pages'), ['.html']).map((f) => ({ rel: path.relative(SITE_DIR, f), texto: readFileSync(f, 'utf-8') }));
const JSS = arquivos(path.join(SITE_DIR, 'assets/js'), ['.js'])
  .concat(arquivos(path.join(SITE_DIR, 'pages'), ['.js']))
  .map((f) => ({ rel: path.relative(SITE_DIR, f), texto: readFileSync(f, 'utf-8') }));
const CSSS = arquivos(path.join(SITE_DIR, 'assets/css'), ['.css'])
  .concat(arquivos(path.join(SITE_DIR, 'pages'), ['.css']))
  .map((f) => ({ rel: path.relative(SITE_DIR, f), texto: readFileSync(f, 'utf-8') }));

function configJs() {
  const ctx = { location: { hostname: 'www.casasopimenta.com.br', origin: SITE, href: SITE + '/site/pages/index.html' } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler('assets/js/config.js'), ctx);
  return ctx;
}
const CONFIG = configJs();

/* ── cabeçalhos ── */

const regraGeral = (vercel.headers || []).find((r) => r.source === '/(.*)');

function cabecalho(nome) {
  const h = regraGeral && regraGeral.headers.find((x) => x.key.toLowerCase() === nome.toLowerCase());
  return h ? h.value : undefined;
}

function chaveDaCsp() {
  const chaves = regraGeral.headers.map((h) => h.key);
  const csp = chaves.filter((k) => /^Content-Security-Policy(-Report-Only)?$/.test(k));
  assert.equal(csp.length, 1, 'uma CSP só: Report-Only agora, Content-Security-Policy depois da troca');
  return csp[0];
}

/* ── CSP: leitura e comparação (mesmas regras do navegador para host-source) ── */

function lerCsp(valor) {
  const diretivas = {};
  valor.split(';').map((s) => s.trim()).filter(Boolean).forEach((parte) => {
    const [nome, ...fontes] = parte.split(/\s+/);
    assert.ok(!(nome.toLowerCase() in diretivas), 'diretiva repetida na CSP: ' + nome);
    diretivas[nome.toLowerCase()] = fontes;
  });
  return diretivas;
}

const CSP = regraGeral ? lerCsp(cabecalho(chaveDaCsp())) : {};

function fontesDe(diretiva) {
  if (CSP[diretiva]) return CSP[diretiva];
  if (diretiva === 'frame-src' && CSP['child-src']) return CSP['child-src'];
  return CSP['default-src'] || [];
}

function fonteCasa(fonte, url) {
  const site = new URL(SITE);
  if (fonte === "'self'") return url.origin === site.origin;
  if (fonte.startsWith("'")) return false;
  if (/^[a-z][a-z0-9+.-]*:$/i.test(fonte)) return url.protocol === fonte.toLowerCase();
  const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?(\/.*)?$/i.exec(fonte);
  if (!m) return false;
  const [, esquema, curinga, host, porta, caminho] = m;
  const esquemaEsperado = (esquema || site.protocol.slice(0, -1)).toLowerCase();
  if (url.protocol !== esquemaEsperado + ':' && !(esquemaEsperado === 'http' && url.protocol === 'https:')) return false;
  if (host !== '*') {
    if (curinga ? !url.hostname.endsWith('.' + host.toLowerCase()) : url.hostname !== host.toLowerCase()) return false;
  }
  if (porta !== '*') {
    const padrao = url.protocol === 'https:' ? '443' : '80';
    if ((url.port || padrao) !== (porta || padrao)) return false;
  }
  if (caminho) {
    if (caminho.endsWith('/') ? !url.pathname.startsWith(caminho) : url.pathname !== caminho) return false;
  }
  return true;
}

function permite(diretiva, endereco) {
  const url = new URL(endereco, SITE);
  return fontesDe(diretiva).some((f) => fonteCasa(f, url));
}

function exigir(diretiva, endereco, motivo) {
  assert.ok(permite(diretiva, endereco), diretiva + ' da CSP não permite ' + endereco + (motivo ? ' (' + motivo + ')' : ''));
}

/* ── Testes ── */

test('vercel.json: uma regra para todas as páginas e arquivos, e a regra do admin continua', () => {
  assert.ok(regraGeral, 'falta a regra { "source": "/(.*)" } em headers');
  const admin = vercel.headers.find((r) => r.source === '/site/pages/admin/(.*)');
  assert.ok(admin, 'a regra do admin (X-Robots-Tag) não pode sumir');
  assert.deepEqual(admin.headers, [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]);
  // redirects e rewrites de antes continuam; os novos são só os dos endereços amigáveis (/produto/, /kit/)
  for (const fonte of ['/', '/site/pages/produtos/pimentas/index.html']) {
    assert.ok(vercel.redirects.some((r) => r.source === fonte), 'redirect ' + fonte + ' sumiu');
  }
  assert.ok(vercel.redirects.every((r) => ['/', '/site/pages/produtos/pimentas/index.html'].includes(r.source) || /^\/(produto|kit)\//.test(r.source)));
  assert.ok(vercel.rewrites.some((r) => r.source === '/catalogo'));
});

test('cabeçalhos: HSTS, nosniff, Referrer-Policy e proteção contra o site dentro de outro site', () => {
  const hsts = cabecalho('Strict-Transport-Security');
  assert.ok(hsts, 'falta Strict-Transport-Security');
  const maxAge = Number((/max-age=(\d+)/.exec(hsts) || [])[1]);
  assert.ok(maxAge >= 31536000, 'HSTS de pelo menos 1 ano');
  assert.ok(!/preload/i.test(hsts), 'sem preload por enquanto (é difícil de desfazer)');

  assert.equal(cabecalho('X-Content-Type-Options'), 'nosniff');
  assert.equal(cabecalho('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.ok(['DENY', 'SAMEORIGIN'].includes(cabecalho('X-Frame-Options')));
  const ancestrais = CSP['frame-ancestors'];
  assert.ok(ancestrais && ancestrais.every((f) => f === "'self'" || f === "'none'"), "frame-ancestors só 'self' ou 'none'");
});

test('Permissions-Policy: desliga câmera, microfone, localização etc. sem tirar nada de pagamento e login', () => {
  const valor = cabecalho('Permissions-Policy');
  assert.ok(valor, 'falta Permissions-Policy');
  const recursos = {};
  valor.split(',').map((s) => s.trim()).forEach((item) => {
    const [nome, regra] = item.split('=');
    recursos[nome] = regra;
  });
  for (const nome of ['camera', 'microphone', 'geolocation', 'usb', 'serial', 'hid', 'display-capture']) {
    assert.equal(recursos[nome], '()', nome + ' deve estar desligado');
  }
  // Mercado Pago (Payment Request, antifraude com sensores do celular), login com Google (FedCM),
  // copiar o código Pix e os anúncios (Privacy Sandbox) continuam com a regra padrão do navegador
  for (const nome of ['payment', 'publickey-credentials-get', 'identity-credentials-get', 'clipboard-write',
    'accelerometer', 'gyroscope', 'magnetometer', 'attribution-reporting', 'browsing-topics', 'fullscreen']) {
    assert.ok(!(nome in recursos), nome + ' não pode ser restringido');
  }
  // nome que o Chrome não conhece vira erro no console de todas as páginas (ex.: 'bluetooth' no Chrome 153)
  const conhecidos = ['camera', 'microphone', 'geolocation', 'usb', 'serial', 'hid', 'midi', 'display-capture',
    'xr-spatial-tracking', 'idle-detection', 'screen-wake-lock', 'local-fonts', 'window-management', 'otp-credentials', 'encrypted-media'];
  for (const nome of Object.keys(recursos)) assert.ok(conhecidos.includes(nome), 'recurso desconhecido no Permissions-Policy: ' + nome);
});

test('CSP: começa em Report-Only, com relatórios para a API (report-uri e report-to)', () => {
  const chave = chaveDaCsp();
  assert.ok(['Content-Security-Policy-Report-Only', 'Content-Security-Policy'].includes(chave));
  const endpoint = CONFIG.API_PRODUCAO_URL + '/api/csp-report';
  assert.deepEqual(CSP['report-uri'], [endpoint]);
  assert.deepEqual(CSP['report-to'], ['csp']);
  assert.equal(cabecalho('Reporting-Endpoints'), 'csp="' + endpoint + '"');
});

test('CSP: base segura (default-src self, object-src none, base-uri, form-action, sem eval)', () => {
  assert.deepEqual(CSP['default-src'], ["'self'"]);
  assert.deepEqual(CSP['object-src'], ["'none'"]);
  assert.deepEqual(CSP['base-uri'], ["'self'"]);
  assert.deepEqual(CSP['form-action'], ["'self'"]);
  for (const [nome, fontes] of Object.entries(CSP)) {
    assert.ok(!fontes.includes("'unsafe-eval'"), nome + ": sem 'unsafe-eval'");
    // nada de liberar qualquer site: "*", "https:" ou "https://*"
    for (const f of fontes) {
      assert.ok(!/^(\*|https?:|https?:\/\/\*|\*\.)$/i.test(f), nome + ': fonte aberta demais: ' + f);
    }
  }
  assert.ok(!permite('script-src', 'https://exemplo-malicioso.com/x.js'));
  assert.ok(!permite('connect-src', 'https://exemplo-malicioso.com/coleta'));
  assert.ok(!permite('frame-src', 'https://exemplo-malicioso.com/'));
});

test("CSP: 'unsafe-inline' continua enquanto as páginas tiverem onclick=, javascript: e <script> inline", () => {
  const handlers = HTMLS.some((h) => /\son[a-z]+="/.test(h.texto)) || JSS.some((j) => /\son(click|change|input|error|load)=/.test(j.texto));
  const linkJs = HTMLS.concat(JSS).some((a) => /href="javascript:/.test(a.texto));
  const scriptInline = HTMLS.some((h) => /<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/.test(h.texto));
  if (handlers || linkJs || scriptInline) {
    assert.ok(CSP['script-src'].includes("'unsafe-inline'"),
      "as páginas usam código inline: sem 'unsafe-inline' no script-src, botões e redirecionamentos param");
  }
  const estiloInline = HTMLS.some((h) => /\sstyle="|<style/.test(h.texto)) || JSS.some((j) => /style="/.test(j.texto));
  if (estiloInline) assert.ok(CSP['style-src'].includes("'unsafe-inline'"), "as páginas usam style=\"\" e <style>: precisa de 'unsafe-inline' no style-src");
});

test('CSP: todo script externo das páginas e do código está liberado no script-src', () => {
  const urls = new Set();
  for (const h of HTMLS) for (const m of h.texto.matchAll(/<script[^>]*\ssrc="(https?:\/\/[^"]+)"/g)) urls.add(m[1]);
  for (const j of JSS) {
    for (const m of j.texto.matchAll(/\.src\s*=\s*["'](https?:\/\/[^"']+)["']/g)) urls.add(m[1]);
    for (const m of j.texto.matchAll(/inserirScript\(\s*'(https?:\/\/[^']+)'/g)) urls.add(m[1]);
  }
  assert.ok(urls.size >= 5, 'deveria achar os scripts do Mercado Pago, Google, Meta e Clarity: ' + [...urls]);
  for (const u of urls) exigir('script-src', u);
});

test('CSP: chamadas fetch para fora, folhas de estilo e fontes externas estão liberadas', () => {
  const conexoes = new Set();
  for (const j of JSS) for (const m of j.texto.matchAll(/fetch\(\s*['"](https?:\/\/[^'"]+)['"]/g)) conexoes.add(m[1]);
  assert.ok([...conexoes].some((u) => u.includes('viacep.com.br')), 'busca de CEP');
  for (const u of conexoes) exigir('connect-src', u);

  const estilos = new Set();
  for (const h of HTMLS) {
    for (const m of h.texto.matchAll(/<link[^>]*>/g)) {
      const href = /href="(https?:\/\/[^"]+)"/.exec(m[0]);
      if (href && /rel="stylesheet"/.test(m[0])) estilos.add(href[1]);
    }
  }
  for (const c of CSSS) for (const m of c.texto.matchAll(/@import\s+url\(['"]?(https?:\/\/[^'")]+)/g)) estilos.add(m[1]);
  assert.ok(estilos.size >= 2, 'Google Fonts no CSS e na página de links');
  for (const u of estilos) exigir('style-src', u);
  exigir('font-src', 'https://fonts.gstatic.com/s/poppins/v22/pxiEyp8kv8JHgFVrJJfecg.woff2', 'arquivos do Google Fonts');
});

test('CSP: API de produção (e a de teste, se configurada) liberada para dados e imagens', () => {
  const apis = [CONFIG.API_PRODUCAO_URL];
  if (CONFIG.API_TESTE_URL) apis.push(CONFIG.API_TESTE_URL);
  for (const api of apis) {
    exigir('connect-src', api + '/api/products', 'API');
    exigir('img-src', api + '/uploads/foto.jpg', 'imgUrl() monta imagens na API');
  }
  exigir('connect-src', CONFIG.API_PRODUCAO_URL + '/api/csp-report');
});

test('CSP: origens que as ferramentas usam depois de carregar (Mercado Pago, Google, Meta, Clarity, Cloudinary)', () => {
  const usadas = [
    // Mercado Pago: SDK v2, antifraude (device id), campos seguros do cartão (iframes) e API
    ['script-src', 'https://sdk.mercadopago.com/js/v2'],
    ['script-src', 'https://www.mercadopago.com/v2/security.js'],
    ['script-src', 'https://http2.mlstatic.com/storage/sdk-js/chunk.js'],
    ['frame-src', 'https://secure-fields.mercadopago.com/v1/index.html'],
    ['frame-src', 'https://www.mercadopago.com.br/'],
    ['connect-src', 'https://api.mercadopago.com/v1/payment_methods/search'],
    ['connect-src', 'https://api-static.mercadopago.com/secure-fields/v1/tokens'],
    ['connect-src', 'https://secure-fields.mercadopago.com/v1/cards'],
    ['connect-src', 'https://api.mercadolibre.com/tracks'],
    ['img-src', 'https://http2.mlstatic.com/frontend-assets/bandeira.svg'],
    ['img-src', 'https://www.mercadopago.com.br/payments/1/ticket'],
    ['img-src', 'data:image/png;base64,iVBORw0KGgo='], // QR code do Pix
    // login com Google (Google Identity Services)
    ['script-src', 'https://accounts.google.com/gsi/client'],
    ['style-src', 'https://accounts.google.com/gsi/style'],
    ['frame-src', 'https://accounts.google.com/gsi/button?client_id=x'],
    ['connect-src', 'https://accounts.google.com/gsi/status'],
    // Meta Pixel
    ['script-src', 'https://connect.facebook.net/signals/config/165650165331755'],
    ['img-src', 'https://www.facebook.com/tr/?id=1&ev=PageView'],
    ['connect-src', 'https://www.facebook.com/tr/'],
    // Google tag / Google Analytics 4 (e Google Signals)
    ['connect-src', 'https://region1.google-analytics.com/g/collect'],
    ['connect-src', 'https://www.google-analytics.com/g/collect'],
    ['connect-src', 'https://region1.analytics.google.com/g/collect'],
    ['img-src', 'https://www.googletagmanager.com/a?id=G-RS6PFGM837'],
    ['img-src', 'https://www.google.com.br/ads/ga-audiences'],
    ['connect-src', 'https://stats.g.doubleclick.net/g/collect'],
    // Microsoft Clarity
    ['script-src', 'https://scripts.clarity.ms/0.8.0/clarity.js'],
    ['connect-src', 'https://k.clarity.ms/collect'],
    ['img-src', 'https://c.clarity.ms/c.gif'],
    ['img-src', 'https://c.bing.com/c.gif'],
    // fotos dos produtos e banners
    ['img-src', 'https://res.cloudinary.com/casa/image/upload/v1/casa-so-pimenta/foto.webp'],
    ['img-src', SITE + '/site/imgs/logo.png']
  ];
  for (const [diretiva, url] of usadas) exigir(diretiva, url);
});

test('CSP: Google Ads ligado no config.js exige as origens dele na CSP', () => {
  const r = CONFIG.RASTREAMENTO;
  const temAds = (r.googleTagIds || []).some((id) => /^AW-/i.test(id)) || !!r.googleAdsConversaoCompra;
  if (!temAds) return; // hoje só Google Analytics 4
  exigir('script-src', 'https://www.googleadservices.com/pagead/conversion_async.js', 'Google Ads');
  exigir('img-src', 'https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1/', 'Google Ads');
  exigir('connect-src', 'https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1/', 'Google Ads');
  exigir('frame-src', 'https://td.doubleclick.net/td/rul/1', 'Google Ads');
});

test('páginas: config.js é o primeiro script de cada página (o bloqueio do preview vale para todos)', () => {
  for (const { rel, texto } of HTMLS) {
    const srcs = [...texto.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
    if (!srcs.length) continue; // páginas de redirecionamento
    assert.equal(srcs[0], '/site/assets/js/config.js', rel + ': o config.js precisa vir antes de qualquer outro script');
  }
});
