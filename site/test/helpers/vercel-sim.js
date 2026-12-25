import http from 'http';
import fs from 'fs';
import path from 'path';

/* Simulador da Vercel para os testes: serve a pasta do projeto aplicando o vercel.json como a Vercel faz
   num site estático (sem build):
     1. headers: toda regra cujo "source" casa com o caminho acrescenta os cabeçalhos (a última vence);
     2. redirects: o primeiro que casa responde 308 (permanent) ou 307, levando a query string junto;
     3. arquivos: se o caminho é um arquivo do projeto, ele é servido (pasta -> index.html);
     4. rewrites: o primeiro que casa serve o destino sem mudar o endereço; destino externo (https://...)
        é buscado como proxy (destinosExternos troca a API de produção pela local);
     5. senão, 404.
   Os "source" seguem o path-to-regexp da Vercel (strict e sensível a maiúsculas): ":nome" casa um
   segmento (sem "/"), "(.*)" casa qualquer coisa. Outra sintaxe faz o simulador recusar o vercel.json,
   para nenhum teste passar com uma regra que ele não entende. */

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function escaparRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
}

/* "/produto/:slug" -> { regex: /^\/produto\/([^\/#\?]+?)$/, nomes: ['slug'] } */
export function compilarFonte(fonte) {
  if (typeof fonte !== 'string' || !fonte.startsWith('/')) throw new Error('source inválido: ' + fonte);
  const nomes = [];
  let regex = '';
  let i = 0;
  while (i < fonte.length) {
    const resto = fonte.slice(i);
    let m;
    if ((m = /^:([A-Za-z_]\w*)/.exec(resto))) {
      if (/^[*+?(]/.test(fonte.slice(i + m[0].length))) throw new Error('simulador não entende o modificador em ' + fonte);
      nomes.push(m[1]);
      regex += '([^\\/#\\?]+?)';
      i += m[0].length;
    } else if (resto.startsWith('(.*)')) {
      nomes.push(String(nomes.length));
      regex += '(.*)';
      i += 4;
    } else if (/^[*+?(){}[\]]/.test(resto)) {
      throw new Error('simulador não entende "' + resto[0] + '" em ' + fonte);
    } else {
      regex += escaparRegex(resto[0]);
      i += 1;
    }
  }
  return { regex: new RegExp('^' + regex + '$'), nomes };
}

function casar(regra, caminho) {
  const m = regra.compilada.regex.exec(caminho);
  if (!m) return null;
  const params = {};
  regra.compilada.nomes.forEach((nome, k) => { params[nome] = m[k + 1]; });
  return params;
}

function preencher(destino, params) {
  return destino.replace(/:([A-Za-z_]\w*)/g, (tudo, nome) => (nome in params ? params[nome] : tudo))
    .replace(/\$(\d+)/g, (tudo, n) => (params[String(Number(n) - 1)] !== undefined ? params[String(Number(n) - 1)] : tudo));
}

export function carregarRegras(vercel) {
  const comp = (lista) => (lista || []).map((r) => ({ ...r, compilada: compilarFonte(r.source) }));
  return { headers: comp(vercel.headers), redirects: comp(vercel.redirects), rewrites: comp(vercel.rewrites) };
}

/* raiz: pasta do projeto; vercel: conteúdo do vercel.json; destinosExternos: { 'https://api...': 'http://localhost:3440' };
   camadas: pastas olhadas ANTES da raiz (ex.: a saída do gerador de páginas prontas, que na Vercel é gravada
   por cima do projeto durante a publicação) */
export function criarSimuladorVercel({ raiz, vercel, destinosExternos = {}, camadas = [] }) {
  const regras = carregarRegras(vercel);
  const raizAbs = path.resolve(raiz);

  const raizes = camadas.map((c) => path.resolve(c)).concat([raizAbs]);

  function arquivoDe(caminho) {
    let rel;
    try { rel = decodeURIComponent(caminho); } catch { return null; }
    for (const base of raizes) {
      const alvo = path.resolve(base, '.' + rel);
      if (alvo !== base && !alvo.startsWith(base + path.sep)) return null;
      try {
        const st = fs.statSync(alvo);
        if (st.isFile()) return alvo;
        if (st.isDirectory()) {
          const indice = path.join(alvo, 'index.html');
          if (fs.existsSync(indice)) return indice;
        }
      } catch { /* não existe nesta camada */ }
    }
    return null;
  }

  function enviarArquivo(res, arquivo, cabecalhos, metodo) {
    const corpo = fs.readFileSync(arquivo);
    res.writeHead(200, { ...cabecalhos, 'Content-Type': TIPOS[path.extname(arquivo).toLowerCase()] || 'application/octet-stream', 'Content-Length': corpo.length });
    res.end(metodo === 'HEAD' ? undefined : corpo);
  }

  async function proxy(res, destino, cabecalhos, metodo) {
    let alvo = destino;
    for (const [de, para] of Object.entries(destinosExternos)) {
      if (alvo.startsWith(de)) alvo = para + alvo.slice(de.length);
    }
    try {
      const r = await fetch(alvo, { method: metodo, redirect: 'manual' });
      const corpo = Buffer.from(await r.arrayBuffer());
      res.writeHead(r.status, { ...cabecalhos, 'Content-Type': r.headers.get('content-type') || 'application/octet-stream', 'X-Simulador-Proxy': alvo });
      res.end(metodo === 'HEAD' ? undefined : corpo);
    } catch (err) {
      res.writeHead(502, { ...cabecalhos, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('proxy falhou: ' + err.message);
    }
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://simulador');
    const caminho = url.pathname;
    const metodo = req.method;

    const cabecalhos = {};
    for (const regra of regras.headers) {
      if (casar(regra, caminho)) for (const h of regra.headers) cabecalhos[h.key] = h.value;
    }

    for (const regra of regras.redirects) {
      const params = casar(regra, caminho);
      if (!params) continue;
      let destino = preencher(regra.destination, params);
      if (url.search && !destino.includes('?')) destino += url.search;
      res.writeHead(regra.permanent === false ? 307 : 308, { ...cabecalhos, Location: destino });
      res.end();
      return;
    }

    const arquivo = arquivoDe(caminho);
    if (arquivo) return enviarArquivo(res, arquivo, cabecalhos, metodo);

    for (const regra of regras.rewrites) {
      const params = casar(regra, caminho);
      if (!params) continue;
      const destino = preencher(regra.destination, params);
      if (/^https?:\/\//.test(destino)) return proxy(res, destino + (destino.includes('?') ? '' : url.search), cabecalhos, metodo);
      const alvo = arquivoDe(destino.split('?')[0]);
      if (alvo) return enviarArquivo(res, alvo, cabecalhos, metodo);
      break;
    }

    res.writeHead(404, { ...cabecalhos, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404: NOT_FOUND');
  });
}

/* sobe o simulador numa porta livre; devolve { url, fechar() } */
export function iniciarSimuladorVercel(opcoes) {
  const servidor = criarSimuladorVercel(opcoes);
  return new Promise((resolve) => {
    servidor.listen(opcoes.porta || 0, '127.0.0.1', () => {
      resolve({
        url: 'http://127.0.0.1:' + servidor.address().port,
        servidor,
        fechar: () => new Promise((r) => servidor.close(r))
      });
    });
  });
}
