import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

/* Trecho do config.js com os endereços de produto/kit (linkProduto, linkKit, caminhoDetalhe) e as fotos
   no tamanho certo (imgUrl, imgSrcset, imgAtributos). Os testes que rodam home.js, produtos.js, marca.js
   e os detalhes num contexto falso usam este trecho, e não o config.js inteiro (que mexe em fetch e no DOM
   conforme o ambiente). */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_JS = readFileSync(path.resolve(__dirname, '../../assets/js/config.js'), 'utf-8');
const INICIO = '/* ===== Endereços das páginas de produto e de kit';

if (CONFIG_JS.indexOf(INICIO) === -1) throw new Error('config.js sem o bloco "' + INICIO + '"');

export const TRECHO_LINKS_E_FOTOS = CONFIG_JS.slice(CONFIG_JS.indexOf(INICIO));

/* Instala o trecho no contexto (ctx.window = ctx). Se o teste já tinha um imgUrl falso, ele continua valendo
   (imgAtributos o usa); a escolha entre endereço amigável e antigo segue ctx.AMBIENTE e ctx.location. */
export function instalarLinksEFotos(ctx) {
  const imgUrlFalso = ctx.imgUrl;
  vm.runInContext(TRECHO_LINKS_E_FOTOS, ctx);
  if (imgUrlFalso) ctx.imgUrl = imgUrlFalso;
  return ctx;
}
