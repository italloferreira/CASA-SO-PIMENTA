import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');

const DETALHE_JS = 'assets/js/detalhe.js';
const CONFIG_JS = 'assets/js/config.js';
const PRODUTOS_CSS = 'assets/css/produtos.css';

const GRANEL = ['farinhas', 'castanhas', 'chas', 'sementes', 'liofilizados', 'aveias', 'desidratados', 'cocos', 'graos', 'temperos', 'farofas', 'produtos-de-limpeza', 'sal', 'tira-gostos', 'granjeados', 'acucares'];

function iterateJs(dir) {
  let files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      files = files.concat(iterateJs(path.join(dir, entry.name)));
    } else if (entry.name.endsWith('.js')) {
      files.push(path.join(dir, entry.name));
    }
  }
  return files;
}

test('detalhe.js usa a lista de categorias granel e so renderiza 100g condicionalmente', () => {
  const source = readFileSync(path.join(SITE_DIR, DETALHE_JS), 'utf-8');
  const configSource = readFileSync(path.join(SITE_DIR, CONFIG_JS), 'utf-8');

  assert.ok(source.includes('CATEGORIAS_COM_MEDIDA_100G'), 'detalhe.js deve definir a constante de categorias granel');
  assert.ok(source.includes('window.CATEGORIAS_GRANEL_100G'), 'detalhe.js deve usar a lista granel definida no config.js');
  assert.ok(configSource.includes('window.CATEGORIAS_GRANEL_100G'), 'config.js deve definir a lista granel');
  for (const slug of GRANEL) {
    assert.ok(configSource.includes("'" + slug + "'"), 'config.js deve incluir a categoria granel ' + slug);
  }

  const ocorrencias100g = source.match(/100g/g) || [];
  assert.equal(ocorrencias100g.length, 1, '100g deve aparecer exatamente 1 vez em detalhe.js (veio ' + ocorrencias100g.length + ')');
  assert.ok(source.includes("? '<p class=\"unidade-de-medida\">100g</p>' : ''"),
    '100g deve estar dentro do ternario de renderização condicional');
  assert.ok(!source.includes('<p class="unidade-de-medida"> 100g </p>'),
    'não pode existir 100g hardcoded como paragrafo incondicional');
});

test('produtos.css estiliza a badge de medida no desktop e no mobile', () => {
  const css = readFileSync(path.join(SITE_DIR, PRODUTOS_CSS), 'utf-8');

  assert.ok(css.includes('.cartao p.unidade-de-medida'), 'CSS deve ter a regra da badge de medida');
  assert.ok(css.includes('height: 5%'), 'badge deve ter altura compacta (height: 5%)');

  const blocosBadge = css.match(/\.cartao p\.unidade-de-medida\s*\{[\s\S]*?\}/g) || [];
  assert.ok(blocosBadge.length >= 2, 'badge deve ter regra no desktop e no media query mobile (veio ' + blocosBadge.length + ')');

  assert.ok(blocosBadge.some(function (b) { return /font-size:\s*15px/.test(b); }), 'badge desktop deve ter font-size 15px');
  assert.ok(blocosBadge.some(function (b) { return /font-size:\s*12px/.test(b); }), 'badge mobile deve ter font-size 12px');
});

/* Kits são sempre montados com pacotes de 100g: os scripts que desenham kits (home, página de kits e
   detalhe do kit) definem esse selo uma única vez, numa constante. Fora dela, vale a regra de sempre. */
const SELO_KIT = "var SELO_PACOTES_KIT = '<p class=\"unidade-de-medida\">Pacotes de 100g</p>';";
const SCRIPTS_COM_KIT = ['assets/js/home.js', 'assets/js/produtos.js', 'assets/js/detalhe-kit.js'];

test('scripts que desenham kits definem o selo "Pacotes de 100g" uma vez e o usam', () => {
  for (const rel of SCRIPTS_COM_KIT) {
    const source = readFileSync(path.join(SITE_DIR, rel), 'utf-8');
    assert.equal(source.split(SELO_KIT).length - 1, 1, rel + ' deve definir SELO_PACOTES_KIT exatamente uma vez');
    assert.ok((source.match(/SELO_PACOTES_KIT/g) || []).length >= 2, rel + ' deve usar o SELO_PACOTES_KIT');
    assert.equal((source.match(/Pacotes de 100g/g) || []).length, 1, rel + ': o texto do selo fica só na constante');
  }
});

test('nenhum outro script do site hardcoda 100g', () => {
  const jsFiles = iterateJs(path.join(SITE_DIR, 'assets/js'));
  for (const file of jsFiles) {
    const norm = file.replace(/\\/g, '/');
    if (norm.endsWith(DETALHE_JS)) continue;

    let source = readFileSync(file, 'utf-8');
    // o selo dos kits é a única exceção permitida (conferido no teste acima)
    if (SCRIPTS_COM_KIT.some((f) => norm.endsWith(f))) source = source.replace(SELO_KIT, '');

    if (norm.endsWith(CONFIG_JS)) {
      assert.ok(source.includes('window.CATEGORIAS_GRANEL_100G'), CONFIG_JS + ' deve definir a lista granel');
      assert.ok(!source.includes('unidade-de-medida'), CONFIG_JS + ' não deve renderizar a badge de medida');
      continue;
    }

    // listagens de cards (categoria e marca) seguem a mesma regra da badge
    const listagem = ['assets/js/produtos.js', 'assets/js/marca.js'].find((f) => norm.endsWith(f));
    if (listagem) {
      const nome = listagem.split('/').pop();
      assert.ok(source.includes('window.CATEGORIAS_GRANEL_100G'), nome + ' deve usar a lista granel do config.js');
      const ocorrencias100g = source.match(/100g/g) || [];
      assert.equal(ocorrencias100g.length, 1, nome + ' deve conter "100g" apenas na badge condicional (veio ' + ocorrencias100g.length + ')');
      assert.ok(source.includes("? '<p class=\"unidade-de-medida\">100g</p>' : ''"),
        nome + ' deve renderizar a badge apenas no ternario condicional');
      continue;
    }

    assert.ok(!source.includes('100g'), norm + ' contém "100g" hardcoded');
  }
});