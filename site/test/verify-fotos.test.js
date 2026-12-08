import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { TRECHO_LINKS_E_FOTOS } from './helpers/config-links.js';

/* Fotos no tamanho de cada lugar: imgUrl/imgSrcset/imgAtributos (config.js) pedem ao Cloudinary
   f_auto,q_auto,c_limit,w_<largura> e não mexem em nenhuma outra URL. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const ler = (rel) => readFileSync(path.join(SITE_DIR, rel), 'utf-8');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function contexto(extra = {}) {
  const ctx = { location: { hostname: 'localhost' }, AMBIENTE: 'local', API_BASE_URL: 'http://localhost:3333', ...extra };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(TRECHO_LINKS_E_FOTOS, ctx);
  return ctx;
}

const C = contexto();
const NUVEM = 'https://res.cloudinary.com/casasopimenta/image/upload/';
const FOTO = NUVEM + 'v1712345678/casa-so-pimenta/abc123.jpg';
const T = (w) => 'f_auto,q_auto,c_limit,w_' + w;

test('fotoCloudinary: a transformação entra antes da versão (formato das fotos enviadas pelo admin)', () => {
  assert.equal(C.fotoCloudinary(FOTO, 400), NUVEM + T(400) + '/v1712345678/casa-so-pimenta/abc123.jpg');
  // sem versão: antes da pasta
  assert.equal(C.fotoCloudinary(NUVEM + 'casa-so-pimenta/abc.png', 300), NUVEM + T(300) + '/casa-so-pimenta/abc.png');
  assert.equal(C.fotoCloudinary(NUVEM + 'abc.webp', 300), NUVEM + T(300) + '/abc.webp');
  // http e query string são mantidos
  assert.equal(C.fotoCloudinary('http://res.cloudinary.com/x/image/upload/v1/a.jpg?_a=BAMAK', 200), 'http://res.cloudinary.com/x/image/upload/' + T(200) + '/v1/a.jpg?_a=BAMAK');
});

test('fotoCloudinary: transformações que já vierem na URL continuam valendo; a nossa entra depois e não duplica', () => {
  assert.equal(C.fotoCloudinary(NUVEM + 'c_crop,x_10,y_20,w_500,h_500/v9/p/a.jpg', 400), NUVEM + 'c_crop,x_10,y_20,w_500,h_500/' + T(400) + '/v9/p/a.jpg');
  assert.equal(C.fotoCloudinary(NUVEM + 'e_sharpen/a_90/p/a.jpg', 400), NUVEM + 'e_sharpen/a_90/' + T(400) + '/p/a.jpg');
  const uma = C.fotoCloudinary(FOTO, 800);
  assert.equal(C.fotoCloudinary(uma, 200), NUVEM + T(200) + '/v1712345678/casa-so-pimenta/abc123.jpg', 'pedir de novo só troca a largura');
  // pasta com "_" depois da versão não é confundida com transformação
  assert.equal(C.fotoCloudinary(NUVEM + 'v3/minha_pasta/a.jpg', 200), NUVEM + T(200) + '/v3/minha_pasta/a.jpg');
});

test('fotoCloudinary: qualquer outra URL volta exatamente igual', () => {
  for (const url of [
    'http://localhost:4000/quadrada.png',
    'https://casa-so-pimenta-api.onrender.com/uploads/foto.jpg',
    '/site/imgs/logo.png',
    'https://res.cloudinary.com/x/video/upload/v1/a.mp4',
    'https://res.cloudinary.com/x/image/fetch/https://exemplo.com/a.jpg',
    'https://exemplo.com/res.cloudinary.com/x/image/upload/a.jpg',
    'https://res.cloudinary.com.exemplo.com/x/image/upload/a.jpg',
    '', null, undefined
  ]) {
    assert.equal(C.fotoCloudinary(url, 400), url, String(url));
  }
});

test('imgUrl: sem lugar devolve a foto original (como antes); com lugar, a largura padrão do lugar', () => {
  assert.equal(C.imgUrl(FOTO), FOTO);
  assert.equal(C.imgUrl(null), '/site/imgs/logo.png');
  assert.equal(C.imgUrl(''), '/site/imgs/logo.png');
  assert.equal(C.imgUrl('/uploads/x.jpg'), 'http://localhost:3333/uploads/x.jpg');
  assert.equal(C.imgUrl('/uploads/x.jpg', 'card'), 'http://localhost:3333/uploads/x.jpg', 'upload local não muda');
  assert.equal(C.imgUrl('http://localhost:4000/retrato.png', 'detalhe'), 'http://localhost:4000/retrato.png', 'imagem de teste não muda');
  const esperado = { card: 400, detalhe: 960, miniatura: 160, semelhante: 300, carrinho: 200, banner: 1280 };
  for (const [lugar, largura] of Object.entries(esperado)) {
    assert.equal(C.imgUrl(FOTO, lugar), C.fotoCloudinary(FOTO, largura), lugar);
    assert.equal(C.TAMANHOS_FOTO[lugar].padrao, largura);
    assert.ok(C.TAMANHOS_FOTO[lugar].larguras.includes(largura), lugar + ': padrão faz parte das larguras');
  }
  assert.equal(C.imgUrl(FOTO, 'lugar-que-nao-existe'), FOTO);
});

test('imgSrcset/imgAtributos: srcset com todas as larguras e sizes do lugar; nada disso fora do Cloudinary', () => {
  assert.equal(C.imgSrcset(FOTO, 'card'), [200, 300, 400, 600, 800].map((w) => C.fotoCloudinary(FOTO, w) + ' ' + w + 'w').join(', '));
  assert.equal(C.imgSrcset(FOTO, 'miniatura'), '', 'lugar de uma largura só não precisa de srcset');
  assert.equal(C.imgSrcset('http://localhost:4000/quadrada.png', 'card'), '');
  assert.equal(C.imgSrcset(null, 'card'), '');

  const attrs = C.imgAtributos(FOTO, 'detalhe');
  assert.equal(attrs, ' src="' + C.fotoCloudinary(FOTO, 960) + '" srcset="' + C.imgSrcset(FOTO, 'detalhe') + '" sizes="(max-width: 900px) 90vw, 480px"');
  assert.equal(C.imgAtributos('http://localhost:4000/q.png', 'card'), ' src="http://localhost:4000/q.png"');
  assert.equal(C.imgAtributos(null, 'card'), ' src="/site/imgs/logo.png"');
  // URL vinda da API com aspas não sai do atributo
  assert.equal(C.imgAtributos('/a.jpg" onerror="alert(1)', 'card'), ' src="http://localhost:3333/a.jpg&quot; onerror=&quot;alert(1)"');
});

test('cada lugar do site pede o tamanho certo', () => {
  const usos = {
    'assets/js/home.js': ["imgAtributos(prod.image_url, 'card')", "imgAtributos(kit.image_url, 'card')", "imgAtributos(banner.image_url, 'banner')", "imgUrl(prod.image_url, 'carrinho')", "imgUrl(kit.image_url, 'carrinho')"],
    'assets/js/produtos.js': ["imgAtributos(produto.image_url, 'card')", "imgAtributos(kit.image_url, 'card')", "imgUrl(produto.image_url, 'carrinho')", "imgUrl(kit.image_url, 'carrinho')"],
    'assets/js/marca.js': ["imgAtributos(produto.image_url, 'card')", "imgUrl(produto.image_url, 'carrinho')"],
    'assets/js/detalhe.js': ["imgAtributos(produto.image_url, 'detalhe')", "imgAtributos(url, 'miniatura')", "imgAtributos(p.image_url, 'semelhante')", "imgUrl(produto.image_url, 'carrinho')", "imgSrcset(imagens[index], 'detalhe')", "imgUrl(imagens[index], 'detalhe')"],
    'assets/js/detalhe-kit.js': ["imgAtributos(kit.image_url, 'detalhe')", "imgAtributos(k.image_url, 'semelhante')", "imgUrl(kit.image_url, 'carrinho')"]
  };
  for (const [arquivo, trechos] of Object.entries(usos)) {
    const codigo = ler(arquivo);
    for (const t of trechos) assert.ok(codigo.includes(t), arquivo + ' deveria ter ' + t);
    // nenhuma foto de produto/kit/banner sai sem tamanho
    assert.ok(!/imgUrl\((?:prod|produto|kit|k|p|banner)\.image_url\)/.test(codigo), arquivo + ' tem imgUrl sem lugar');
  }
});

test('CSP do vercel.json libera as fotos do Cloudinary (img-src) sem nada novo', () => {
  const vercel = JSON.parse(readFileSync(path.resolve(SITE_DIR, '../vercel.json'), 'utf-8'));
  const csp = vercel.headers.find((r) => r.source === '/(.*)').headers.find((h) => /^Content-Security-Policy/.test(h.key)).value;
  const imgSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('img-src '));
  assert.ok(imgSrc.split(/\s+/).includes('https://res.cloudinary.com'));
});

test('detalhe: trocar a miniatura troca src e srcset da foto grande (o srcset vale mais que o src)', async () => {
  const fotos = [FOTO, NUVEM + 'v2/casa-so-pimenta/b.jpg', 'http://localhost:4000/paisagem.png'];
  const botoes = fotos.map(() => {
    const b = { ouvintes: {}, classList: { add() {}, remove() {} }, addEventListener(t, fn) { this.ouvintes[t] = fn; } };
    return b;
  });
  const principal = {
    attrs: {}, src: '',
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; }
  };
  const container = {
    innerHTML: '',
    querySelectorAll: (sel) => (sel === '.produto-miniatura' ? botoes : [])
  };
  let pronto = null;
  const ctx = contexto({
    document: {
      addEventListener(t, fn) { if (t === 'DOMContentLoaded') pronto = fn; },
      getElementById: (id) => (id === 'produto-detalhe' ? container : id === 'produtoImagemPrincipal' ? principal : null)
    },
    location: { hostname: 'localhost', pathname: '/site/pages/produtos/detalhe/index.html', search: '?id=5' },
    URLSearchParams,
    localStorage: { getItem: () => null, setItem() {} },
    fetch: (url) => Promise.resolve({
      ok: !url.includes('similar'), status: url.includes('similar') ? 500 : 200,
      json: () => Promise.resolve({ id: 5, slug: 'x', name: 'Molho', price: '10', stock: true, image_url: FOTO, images: fotos })
    }),
    CATEGORIAS_GRANEL_100G: [],
    console
  });
  vm.runInContext(ler('assets/js/detalhe.js'), ctx);
  pronto();
  await esperar(5);

  assert.ok(container.innerHTML.includes('id="produtoImagemPrincipal" src="' + C.fotoCloudinary(FOTO, 960) + '" srcset="'), 'foto grande com srcset');
  assert.ok(container.innerHTML.includes('fetchpriority="high"'));
  assert.ok(container.innerHTML.includes('<img src="' + C.fotoCloudinary(fotos[1], 160) + '"'), 'miniatura pequena');

  botoes[1].ouvintes.click();
  assert.equal(principal.src, C.fotoCloudinary(fotos[1], 960));
  assert.equal(principal.attrs.srcset, C.imgSrcset(fotos[1], 'detalhe'));
  assert.equal(principal.attrs.sizes, C.TAMANHOS_FOTO.detalhe.sizes);

  botoes[2].ouvintes.click();
  assert.equal(principal.src, fotos[2]);
  assert.ok(!('srcset' in principal.attrs) && !('sizes' in principal.attrs), 'foto fora do Cloudinary: sem srcset sobrando da anterior');
});
