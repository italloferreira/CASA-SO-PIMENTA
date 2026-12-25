import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/* Fotos inteiras nas miniaturas do carrinho (a gaveta se repete no CSS de várias páginas) e do resumo
   do checkout: object-fit: contain com fundo branco, nunca cover (que cortava a embalagem). */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSS_DIR = path.resolve(__dirname, '../assets/css');

function regras(css, seletor) {
  const rx = new RegExp(seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'g');
  return [...css.matchAll(rx)].map((m) => m[1]);
}

test('miniaturas do carrinho e do resumo: foto inteira (contain) em todos os arquivos de estilo', () => {
  let encontradas = 0;
  for (const arquivo of readdirSync(CSS_DIR).filter((f) => f.endsWith('.css'))) {
    const css = readFileSync(path.join(CSS_DIR, arquivo), 'utf-8');
    for (const seletor of ['.item-carrinho-img img', '.resumo-item-img']) {
      for (const corpo of regras(css, seletor)) {
        if (!/object-fit/.test(corpo)) continue;
        encontradas++;
        assert.match(corpo, /object-fit:\s*contain/, arquivo + ' ' + seletor + ' deve mostrar a foto inteira');
        assert.ok(!/object-fit:\s*cover/.test(corpo), arquivo + ' ' + seletor + ' não pode cortar a foto');
        assert.match(corpo, /background:\s*#fff/, arquivo + ' ' + seletor + ' com fundo branco atrás da foto');
      }
    }
  }
  assert.ok(encontradas >= 9, 'gaveta do carrinho em 8 arquivos + resumo do checkout (achadas: ' + encontradas + ')');
});
