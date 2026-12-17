import { pool } from '../database/connection.js';
import { selectBox } from '../config/boxes.js';
import { getAccessToken } from './melhorEnvioController.js';
import { calculateCartWeight } from '../utils/cartWeight.js';
import crypto from 'crypto';

/* Endereço da API do Melhor Envio. MELHOR_ENVIO_API_URL só existe para testes locais (simulador);
   sem ela, vale MELHOR_ENVIO_ENV (production = melhorenvio.com.br, senão o sandbox). */
const MELHOR_ENVIO_API = (process.env.MELHOR_ENVIO_API_URL || '').replace(/\/+$/, '') || (process.env.MELHOR_ENVIO_ENV === 'production'
  ? 'https://melhorenvio.com.br'
  : 'https://sandbox.melhorenvio.com.br');

const ORIGIN_CEP = (process.env.ORIGIN_CEP || '').replace(/\D/g, '');
const CACHE_DURATION_MS = 15 * 60 * 1000;
const CACHE_MAX_SIZE = 500;

const freightCache = new Map();

/* Cotação guardada por CEP + peso (em gramas): o preço dos Correios depende do peso, então dois
   carrinhos diferentes para o mesmo CEP não podem dividir a mesma cotação. */
export function chaveDaCotacao(cep, totalWeight) {
  return String(cep).replace(/\D/g, '') + ':' + Math.round(Math.max(Number(totalWeight) || 0, 0) * 1000);
}

function getFromCache(chave) {
  const entry = freightCache.get(chave);
  if (entry && Date.now() - entry.timestamp < CACHE_DURATION_MS) {
    return entry.data;
  }
  freightCache.delete(chave);
  return null;
}

function setCache(chave, data) {
  if (freightCache.size >= CACHE_MAX_SIZE) {
    const oldestKey = freightCache.keys().next().value;
    freightCache.delete(oldestKey);
  }
  freightCache.set(chave, { data, timestamp: Date.now() });
}

/* Resposta do Melhor Envio -> opções PAC e SEDEX (a mesma regra para a tela e para o pedido). */
export function servicosDosCorreios(meData) {
  const opcoes = [];
  for (const service of Array.isArray(meData) ? meData : []) {
    if (!service || service.error) continue;
    // pelo código do serviço no Melhor Envio (1 = PAC, 2 = SEDEX); sem código, pelo nome como palavra
    // inteira (".Package" da Jadlog não é PAC)
    const name = (service.name || '').toLowerCase();
    const id = Number(service.id);
    let tipo = null;
    if (id === 1) tipo = 'PAC';
    else if (id === 2) tipo = 'SEDEX';
    else if (!id && /\bpac\b/.test(name)) tipo = 'PAC';
    else if (!id && /\bsedex\b/.test(name)) tipo = 'SEDEX';
    if (!tipo) continue;
    const price = Number(service.price);
    if (!Number.isFinite(price) || price < 0) continue;
    opcoes.push({
      service: tipo,
      name: service.name || tipo,
      price,
      delivery_time: Number(service.delivery_time) || 0,
      company: service.company?.name || 'Correios'
    });
  }
  return opcoes;
}

/* Cota o frete de um peso para um CEP (com cache de 15 minutos por CEP + peso).
   Devolve { ok: true, services, box } ou { ok: false, status, message }. */
export async function cotarFrete(destCep, totalWeight) {
  const cep = String(destCep || '').replace(/\D/g, '');
  if (cep.length !== 8) return { ok: false, status: 400, message: 'CEP inválido.' };
  if (!ORIGIN_CEP || ORIGIN_CEP.length !== 8) return { ok: false, status: 500, message: 'CEP de origem não configurado.' };

  const box = selectBox(totalWeight);
  const chave = chaveDaCotacao(cep, totalWeight);
  const cached = getFromCache(chave);
  if (cached) return { ok: true, services: cached.services, box };

  const token = await getAccessToken();
  if (!token) return { ok: false, status: 500, message: 'Melhor Envio não conectado. Vincule a integração em Configurações.' };

  const meResponse = await fetch(`${MELHOR_ENVIO_API}/api/v2/me/shipment/calculate`, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      'User-Agent': 'CasaSoPimenta (casasopimenta@gmail.com)',
      'X-Request-Id': crypto.randomUUID()
    },
    body: JSON.stringify({
      from: { postal_code: ORIGIN_CEP },
      to: { postal_code: cep },
      package: {
        width: box.width,
        height: box.height,
        length: box.length,
        weight: Math.max(totalWeight, 0.1)
      },
      options: {
        receipt: false,
        own_hand: false
      },
      services: '1,2'
    })
  });

  if (!meResponse.ok) {
    const errData = await meResponse.json().catch(() => ({}));
    console.error('Melhor Envio error:', JSON.stringify(errData));
    if (meResponse.status === 422) return { ok: false, status: 400, message: 'CEP de destino não atendido pelos Correios.' };
    return { ok: false, status: 502, message: 'Erro ao consultar frete. Tente novamente.' };
  }

  const services = servicosDosCorreios(await meResponse.json());
  setCache(chave, { services });
  return { ok: true, services, box };
}

/* Frete do pedido: o valor do serviço que o cliente escolheu na tela (PAC ou SEDEX), cotado como na
   tela (mesmo peso, mesma caixa, mesmo cache). Sem serviço informado (site antigo), o mais barato.
   Devolve { valor, servico } ou { erro } (mensagem para o cliente). */
export async function freteDoPedido(items, destCep, servicoEscolhido, db) {
  const totalWeight = await calculateCartWeight(db || pool, items);
  let cotacao;
  try {
    cotacao = await cotarFrete(destCep, totalWeight);
  } catch (err) {
    console.error('Erro ao recalcular frete:', err.message);
    return { erro: 'Não foi possível calcular o frete. Tente novamente.' };
  }
  if (!cotacao.ok || cotacao.services.length === 0) {
    return { erro: cotacao.ok ? 'Nenhuma opção de frete disponível para este CEP.' : (cotacao.status === 400 ? cotacao.message : 'Não foi possível calcular o frete. Tente novamente.') };
  }
  const pedido = String(servicoEscolhido || '').toUpperCase();
  if (pedido === 'PAC' || pedido === 'SEDEX') {
    const escolhido = cotacao.services.find((s) => s.service === pedido);
    if (!escolhido) return { erro: 'O frete escolhido (' + pedido + ') não está mais disponível para este CEP. Calcule o frete de novo.' };
    return { valor: escolhido.price, servico: escolhido.service };
  }
  const maisBarato = cotacao.services.reduce((a, b) => (b.price < a.price ? b : a));
  return { valor: maisBarato.price, servico: maisBarato.service };
}

export async function calculateShipping(req, res) {
  try {
    const { cep: rawCep, cart } = req.body || {};

    if (!rawCep || typeof rawCep !== 'string') {
      return res.status(400).json({ message: 'CEP é obrigatório.' });
    }

    const destCep = rawCep.replace(/\D/g, '');
    if (destCep.length !== 8) {
      return res.status(400).json({ message: 'CEP inválido.' });
    }

    // carrinho de visitante também chega aqui: no máximo 50 itens, cada um com produto ou kit
    if (cart !== undefined && (!Array.isArray(cart) || cart.length > 50)) {
      return res.status(400).json({ message: 'Carrinho inválido.' });
    }

    // só ids inteiros e quantidades de 1 a 999 (o resto é ignorado)
    const itens = (cart || []).map(function (i) {
      const id = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 1e9 ? Number(v) : null);
      const quantidade = Math.trunc(Number(i && i.quantity));
      return {
        product_id: i && i.kit_id ? null : id(i && i.product_id),
        kit_id: id(i && i.kit_id),
        quantity: quantidade >= 1 && quantidade <= 999 ? quantidade : 0
      };
    }).filter(function (i) { return (i.product_id || i.kit_id) && i.quantity > 0; });

    let totalWeight = 0;
    if (itens.length > 0) {
      totalWeight = await calculateCartWeight(pool, itens);
    }

    const cotacao = await cotarFrete(destCep, totalWeight);
    if (!cotacao.ok) {
      return res.status(cotacao.status).json({ message: cotacao.message });
    }

    const box = cotacao.box;
    res.json({
      success: true,
      services: cotacao.services,
      selected_box: { name: box.name || box.id, price: 0 },
      box_id: box.id,
      box_price: 0,
      box_width: box.width,
      box_height: box.height,
      box_length: box.length,
      total_weight: totalWeight
    });
  } catch (err) {
    console.error('Erro calculateShipping:', err);
    res.status(500).json({ message: 'Erro ao calcular frete.' });
  }
}
