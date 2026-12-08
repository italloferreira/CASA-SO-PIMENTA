import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

/* API no subdomínio (api.casasopimenta.com.br), primeira etapa: a CSP do site já aceita o endereço
   novo, para a troca do config.js (segunda etapa, README "API no subdomínio") não depender de mexer
   no vercel.json no mesmo deploy. O endereço antigo continua liberado enquanto o site usar ele. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(__dirname, '..', '..');
const API_SUBDOMINIO = 'https://api.casasopimenta.com.br';
const API_RENDER = 'https://casa-so-pimenta-api.onrender.com';

const vercel = JSON.parse(readFileSync(path.join(RAIZ, 'vercel.json'), 'utf-8'));
const regraGeral = vercel.headers.find((r) => r.source === '/(.*)');
const cabecalhoCsp = regraGeral.headers.find((h) => /^Content-Security-Policy(-Report-Only)?$/.test(h.key));

function diretivas() {
  const d = {};
  cabecalhoCsp.value.split(';').map((s) => s.trim()).filter(Boolean).forEach((parte) => {
    const [nome, ...fontes] = parte.split(/\s+/);
    d[nome.toLowerCase()] = fontes;
  });
  return d;
}

function apiDoConfig() {
  const SITE = 'https://www.casasopimenta.com.br';
  const ctx = { location: { hostname: 'www.casasopimenta.com.br', origin: SITE, href: SITE + '/site/pages/index.html' } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(path.join(RAIZ, 'site/assets/js/config.js'), 'utf-8'), ctx);
  return ctx.API_PRODUCAO_URL;
}

test('CSP: a API no subdomínio já está liberada para chamadas (connect-src) e imagens (img-src)', () => {
  const csp = diretivas();
  for (const nome of ['connect-src', 'img-src']) {
    assert.ok(csp[nome].includes(API_SUBDOMINIO), nome + ' sem ' + API_SUBDOMINIO);
    // só o host da API: nada de curinga para todos os subdomínios
    assert.ok(!csp[nome].some((f) => /\*\.casasopimenta\.com\.br/i.test(f)), nome + ' com curinga em casasopimenta.com.br');
  }
});

test('CSP: enquanto o site usar o endereço do Render, ele continua liberado', () => {
  const csp = diretivas();
  if (apiDoConfig() === API_RENDER) {
    assert.ok(csp['connect-src'].includes(API_RENDER));
    assert.ok(csp['img-src'].includes(API_RENDER));
  }
});
