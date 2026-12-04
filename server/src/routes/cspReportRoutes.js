import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';

/* POST /api/csp-report — relatórios da Content-Security-Policy do site (vercel.json).

   O navegador do visitante manda um relatório quando alguma coisa da página fere a CSP
   (hoje em modo Report-Only: nada é bloqueado, só avisado). Aqui cada relatório vira UMA linha
   no log do Render, começando com "[csp-report]", por exemplo:
     [csp-report] modo=report diretiva=script-src-elem bloqueado=https://exemplo.com/x.js pagina=https://www.casasopimenta.com.br/site/pages/checkout/index.html
   Nada é gravado no banco e nenhum dado pessoal vai para o log: endereços sem "?..." e "#..."
   (que podem ter token, e-mail ou busca), sem IP, sem navegador, sem trecho de código.

   Formatos aceitos:
   - application/csp-report: diretiva report-uri (Firefox, Safari e Chrome antigo), { "csp-report": {...} }
   - application/reports+json: diretiva report-to (Chrome/Edge), lista [{ type: "csp-violation", body: {...} }]
   Limites: corpo de até 16 KB, 60 envios por minuto por IP, relatórios iguais repetidos em
   10 minutos viram um só e no máximo 300 linhas por minuto no total (o resto é só contado). */

const TIPOS_ACEITOS = ['application/csp-report', 'application/reports+json', 'application/json'];
const LIMITE_CORPO = '16kb';
const MAX_RELATORIOS_POR_ENVIO = 20;
const MAX_TEXTO = 200;
const PALAVRAS_CSP = /^(inline|eval|wasm-eval|self|data|blob|about|filesystem|mediastream|trusted-types-policy|trusted-types-sink)$/i;

// Endereço sem consulta (?...), fragmento (#...) nem usuário/senha; palavras da CSP ("inline", "eval") passam como estão
export function limparUrl(valor) {
  if (typeof valor !== 'string') return '';
  const texto = valor.trim();
  if (!texto) return '';
  if (PALAVRAS_CSP.test(texto)) return texto.toLowerCase();
  let limpo;
  try {
    const url = new URL(texto);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'wss:' || url.protocol === 'ws:') {
      limpo = url.protocol + '//' + url.host + url.pathname;
    } else {
      limpo = url.protocol; // data:, blob:, chrome-extension: ... sem o conteúdo
    }
  } catch {
    limpo = texto.split(/[?#]/)[0];
  }
  return seguro(limpo);
}

// uma linha do log nunca vira duas nem imita outra: sem espaços, quebras de linha e colchetes
function seguro(texto) {
  return String(texto).replace(/[^\x21-\x7e]/g, '').replace(/\[/g, '%5B').replace(/\]/g, '%5D').slice(0, MAX_TEXTO);
}

function numero(valor) {
  const n = Number(valor);
  return Number.isInteger(n) && n >= 0 && n < 1e7 ? n : null;
}

// Um relatório (qualquer dos dois formatos) -> resumo só com o que interessa, ou null
export function resumirRelatorio(bruto) {
  if (!bruto || typeof bruto !== 'object') return null;
  let r;
  let pagina;
  if (bruto['csp-report'] && typeof bruto['csp-report'] === 'object') {
    r = bruto['csp-report'];
    pagina = r['document-uri'];
    r = {
      diretiva: r['effective-directive'] || r['violated-directive'],
      bloqueado: r['blocked-uri'],
      arquivo: r['source-file'],
      linha: r['line-number'],
      coluna: r['column-number'],
      modo: r.disposition
    };
  } else if (bruto.type === 'csp-violation' && bruto.body && typeof bruto.body === 'object') {
    const b = bruto.body;
    pagina = b.documentURL || bruto.url;
    r = {
      diretiva: b.effectiveDirective || b.violatedDirective,
      bloqueado: b.blockedURL,
      arquivo: b.sourceFile,
      linha: b.lineNumber,
      coluna: b.columnNumber,
      modo: b.disposition
    };
  } else {
    return null;
  }

  const diretiva = typeof r.diretiva === 'string' ? r.diretiva.trim().split(/\s+/)[0] : '';
  if (!/^[a-z-]{3,40}$/i.test(diretiva)) return null;

  const resumo = {
    modo: /^(report|enforce)$/.test(r.modo) ? r.modo : '',
    diretiva: diretiva.toLowerCase(),
    bloqueado: limparUrl(r.bloqueado) || '(vazio)',
    pagina: limparUrl(pagina) || '(desconhecida)'
  };
  const arquivo = limparUrl(r.arquivo);
  if (arquivo) {
    const linha = numero(r.linha);
    const coluna = numero(r.coluna);
    resumo.origem = arquivo + (linha !== null ? ':' + linha + (coluna !== null ? ':' + coluna : '') : '');
  }
  return resumo;
}

export function linhaDoLog(resumo, repetidos) {
  let linha = '[csp-report]';
  if (resumo.modo) linha += ' modo=' + resumo.modo;
  linha += ' diretiva=' + resumo.diretiva + ' bloqueado=' + resumo.bloqueado + ' pagina=' + resumo.pagina;
  if (resumo.origem) linha += ' origem=' + resumo.origem;
  if (repetidos > 0) linha += ' (+' + repetidos + ' iguais nos últimos minutos)';
  return linha;
}

function corsAberto(req, res, next) {
  // relatório não lê nem devolve dados: qualquer página pode mandar (inclusive os previews)
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Cache-Control', 'no-store');
  next();
}

export function criarRotaCspReport(opcoes = {}) {
  const registrar = opcoes.registrar || ((linha) => console.warn(linha));
  const limitePorMinuto = opcoes.limitePorMinuto || 60;
  const linhasPorMinuto = opcoes.linhasPorMinuto || 300;
  const janelaRepetidosMs = opcoes.janelaRepetidosMs || 10 * 60 * 1000;
  const agora = opcoes.agora || (() => Date.now());

  const vistos = new Map(); // chave do relatório -> { ate, repetidos }
  let minutoAtual = 0;
  let linhasNoMinuto = 0;
  let descartadosNoMinuto = 0;

  function registrarResumo(resumo) {
    const t = agora();
    const minuto = Math.floor(t / 60000);
    if (minuto !== minutoAtual) {
      if (descartadosNoMinuto > 0) registrar('[csp-report] ' + descartadosNoMinuto + ' relatórios não registrados (limite de ' + linhasPorMinuto + ' linhas por minuto)');
      minutoAtual = minuto;
      linhasNoMinuto = 0;
      descartadosNoMinuto = 0;
    }

    const chave = [resumo.modo, resumo.diretiva, resumo.bloqueado, resumo.pagina, resumo.origem || ''].join('|');
    const visto = vistos.get(chave);
    if (visto && visto.ate > t) {
      visto.repetidos++;
      return;
    }
    if (linhasNoMinuto >= linhasPorMinuto) {
      descartadosNoMinuto++;
      return;
    }
    linhasNoMinuto++;
    registrar(linhaDoLog(resumo, visto ? visto.repetidos : 0));
    if (vistos.size >= 1000) vistos.clear(); // memória limitada mesmo com relatórios inventados
    vistos.set(chave, { ate: t + janelaRepetidosMs, repetidos: 0 });
  }

  const router = Router();

  const limitador = rateLimit({
    windowMs: 60 * 1000,
    limit: limitePorMinuto,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).end()
  });

  router.use(corsAberto);

  // pré-requisição CORS do report-to (Chrome): libera o POST com Content-Type próprio
  router.options('/', (req, res) => {
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Max-Age', '86400');
    res.status(204).end();
  });

  router.post('/', limitador, express.json({ type: TIPOS_ACEITOS, limit: LIMITE_CORPO }), (req, res) => {
    if (!req.is(TIPOS_ACEITOS)) return res.status(415).end();
    const corpo = req.body;
    const lista = Array.isArray(corpo) ? corpo.slice(0, MAX_RELATORIOS_POR_ENVIO) : [corpo];
    for (const item of lista) {
      const resumo = resumirRelatorio(item);
      if (resumo) registrarResumo(resumo);
    }
    res.status(204).end();
  });

  // corpo grande demais, JSON quebrado etc.: responde e segue a vida, sem pilha de erro no log
  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    const status = err && Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 400;
    res.status(status).end();
  });

  return router;
}

export default criarRotaCspReport();
