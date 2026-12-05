import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from 'pg';
import dotenv from 'dotenv';
import { copiarCatalogoSeVazio } from '../src/database/copiarCatalogo.js';

/* Ambiente de teste: cópia do catálogo público para um banco vazio.
   Cria um banco temporário, monta as tabelas com o schema.js de verdade, copia da API local
   (API_TEST_URL) e confere. Se o usuário do banco não puder criar bancos, os testes são pulados. */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(SERVER_DIR, '.env'), quiet: true });

const { Client, Pool } = pkg;
const API_BASE = process.env.API_TEST_URL || 'http://localhost:3333';
const NOME = 'copia_catalogo_teste_' + process.pid;

let urlTemp = null;
let pool = null;
let pularMotivo = null;

function urlCom(banco) {
  const u = new URL(process.env.SUPABASE_DB_URL);
  u.pathname = '/' + banco;
  return u.toString();
}

async function admin(sql) {
  const c = new Client({ connectionString: urlCom('postgres'), ssl: { rejectUnauthorized: false } });
  await c.connect();
  try { await c.query(sql); } finally { await c.end(); }
}

before(async () => {
  try {
    await admin('CREATE DATABASE ' + NOME);
  } catch (err) {
    pularMotivo = 'sem permissão para criar banco temporário (' + err.message + ')';
    return;
  }
  urlTemp = urlCom(NOME);
  // tabelas e categorias do seed, exatamente como no boot da API
  const r = spawnSync(process.execPath, ['--input-type=module', '-e',
    "const s = await import('./src/database/schema.js'); const d = await import('./src/database/seed.js');" +
    " await s.createTables(); await d.seedDatabase(); process.exit(0);"],
  { cwd: SERVER_DIR, env: { ...process.env, SUPABASE_DB_URL: urlTemp }, encoding: 'utf-8' });
  assert.equal(r.status, 0, 'schema no banco temporário: ' + r.stderr);
  pool = new Pool({ connectionString: urlTemp, ssl: { rejectUnauthorized: false } });
});

after(async () => {
  if (pool) await pool.end();
  if (urlTemp) await admin('DROP DATABASE IF EXISTS ' + NOME + ' WITH (FORCE)');
});

const contar = async (tabela) => (await pool.query('SELECT COUNT(*)::int AS n FROM ' + tabela)).rows[0].n;

test('falha no meio da leitura: nada é gravado (transação) e a API não cai', async (t) => {
  if (pularMotivo) return t.skip(pularMotivo);
  const fetchQuebrado = async (url, opcoes) => {
    if (url.includes('/api/kits')) return { ok: false, status: 503, json: async () => ({}) };
    return fetch(url, opcoes);
  };
  const r = await copiarCatalogoSeVazio(pool, API_BASE, fetchQuebrado);
  assert.equal(r.copiado, false);
  assert.equal(r.motivo, 'erro');
  assert.equal(await contar('products'), 0);
  assert.equal(await contar('kits'), 0);
});

test('banco vazio: copia produtos (com imagens extras), kits (com itens) e categorias da API de origem', async (t) => {
  if (pularMotivo) return t.skip(pularMotivo);
  const origem = await (await fetch(API_BASE + '/api/products?limit=1000')).json();
  const kitsOrigem = await (await fetch(API_BASE + '/api/kits?active=true')).json();

  const r = await copiarCatalogoSeVazio(pool, API_BASE);
  assert.equal(r.copiado, true, JSON.stringify(r));
  assert.equal(await contar('products'), origem.total);
  assert.equal(await contar('kits'), kitsOrigem.length);
  const itensOrigem = kitsOrigem.reduce((s, k) => s + (k.items || []).length, 0);
  assert.equal(await contar('kit_items'), itensOrigem);
  const imagensOrigem = origem.products.reduce((s, p) => s + (p.images || []).length, 0);
  assert.equal(await contar('product_images'), imagensOrigem);

  // um produto qualquer: mesmos dados e mesma categoria (pelo slug)
  const p = origem.products.find((x) => x.compare_price) || origem.products[0];
  const copia = (await pool.query(`
    SELECT p.*, c.slug AS category_slug FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.slug = $1
  `, [p.slug])).rows[0];
  for (const campo of ['name', 'description', 'ingredients', 'image_url', 'stock', 'is_featured', 'category_slug']) {
    assert.deepEqual(copia[campo], p[campo], campo);
  }
  for (const campo of ['price', 'compare_price', 'weight']) {
    assert.equal(copia[campo] === null ? null : Number(copia[campo]), p[campo] === null ? null : Number(p[campo]), campo);
  }
});

test('rodar de novo (novo boot) não duplica nada: o banco já tem produtos', async (t) => {
  if (pularMotivo) return t.skip(pularMotivo);
  const antes = await contar('products');
  const r = await copiarCatalogoSeVazio(pool, API_BASE);
  assert.deepEqual(r, { copiado: false, motivo: 'banco_com_produtos' });
  assert.equal(await contar('products'), antes);
});

test('desligado sem a variável; origem que não é https é recusada sem tocar o banco', async (t) => {
  if (pularMotivo) return t.skip(pularMotivo);
  assert.deepEqual(await copiarCatalogoSeVazio(pool, ''), { copiado: false, motivo: 'desligado' });
  assert.equal((await copiarCatalogoSeVazio(pool, 'http://exemplo.com')).motivo, 'origem_invalida');
  assert.equal((await copiarCatalogoSeVazio(pool, 'ftp://x')).motivo, 'origem_invalida');
  assert.equal((await copiarCatalogoSeVazio(pool, 'não é url')).motivo, 'origem_invalida');
});
