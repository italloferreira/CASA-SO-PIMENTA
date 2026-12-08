import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* Imagens dos cards (home, listagens de categoria/kits/marca e "semelhantes" do detalhe): a moldura
   tem tamanho fixo (cards com a mesma altura) e a foto aparece INTEIRA dentro dela (contain), sem
   esticar nem cortar, sobre fundo neutro. Antes: sem object-fit (foto esticada até 4x) nos cards e
   cover (foto cortada) nos semelhantes. A prova no navegador (desktop e celular, imagens de várias
   proporções) fica no relatório; aqui as regras do CSS ficam travadas. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ler = (rel) => readFileSync(path.resolve(__dirname, '..', rel), 'utf-8');

function regras(css, seletor) {
  const esc = seletor.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&').replace(/\s+/g, '\\s*');
  return css.match(new RegExp('(^|\\n|})\\s*' + esc + '\\s*\\{[^}]*\\}', 'g')) || [];
}

function blocoUnico(css, seletor) {
  const r = regras(css, seletor);
  assert.ok(r.length >= 1, 'regra ' + seletor + ' não encontrada');
  return r.join('\n');
}

test('home: foto do card inteira na moldura fixa (contain, sem esticar), fundo neutro', () => {
  const css = ler('assets/css/home.css');
  const r = blocoUnico(css, '.cartao-img');
  assert.match(r, /object-fit: contain/);
  assert.match(r, /width: 100%/);
  assert.match(r, /height: 50%/, 'moldura fixa: a altura não depende da foto');
  assert.match(r, /background-color: var\(--cor-branco\)/);
  assert.doesNotMatch(css, /\.cartao-img\s*\{[^}]*object-fit: (cover|fill)/);
});

test('listagens: a foto do card usa contain; o ícone do botão do carrinho fica de fora (sem fundo)', () => {
  const css = ler('assets/css/produtos.css');
  const r = blocoUnico(css, '.cartao img:not(button img)');
  assert.match(r, /object-fit: contain/);
  assert.match(r, /background-color: var\(--cor-branco\)/);
  assert.match(blocoUnico(css, '.cartao img'), /height: 60%/, 'moldura fixa');
  assert.doesNotMatch(blocoUnico(css, '.cartao button img'), /background/);
  assert.doesNotMatch(css, /\.cartao img[^{]*\{[^}]*object-fit: (cover|fill)/);
});

test('semelhantes do detalhe: moldura quadrada fixa com a foto inteira (contain, não cover)', () => {
  const css = ler('assets/css/detalhe.css');
  const r = blocoUnico(css, '.semelhante-card img');
  assert.match(r, /aspect-ratio: 1 \/ 1/);
  assert.match(r, /object-fit: contain/);
  assert.match(r, /padding: 8px/, 'pontas da foto longe dos cantos arredondados');
  assert.match(r, /background: var\(--cor-branco\)/);
  assert.doesNotMatch(r, /object-fit: cover/);
  // o skeleton tem a mesma moldura (sem pular o layout quando a foto chega)
  assert.match(blocoUnico(css, '.semelhante-skeleton .skeleton-semelhante-img'), /aspect-ratio: 1 \/ 1/);
});
