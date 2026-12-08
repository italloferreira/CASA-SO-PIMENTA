import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import express from 'express';
import jwt from 'jsonwebtoken';

/* Upload de imagens do admin (POST /api/uploads): multer em memória + cloudinary.uploader.upload_stream.
   Roda sem API nem banco: sobe só a rota num Express local e simula o uploader do Cloudinary. */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste';

const { cloudinary } = await import('../src/config/cloudinary.js');
const uploadRoutes = (await import('../src/routes/uploadRoutes.js')).default;
// sem banco: a versão da sessão (authMiddleware) é simulada; todo usuário existe, na versão 0
const { usarConsultaDeSessaoSimulada } = await import('../src/middlewares/authMiddleware.js');
usarConsultaDeSessaoSimulada(async () => 0);

const PARAMS_ESPERADOS = {
  folder: 'casa-so-pimenta',
  allowed_formats: ['jpeg', 'jpg', 'png', 'webp'],
  max_file_size: 2 * 1024 * 1024,
  transformation: [{ quality: 'auto', fetch_format: 'auto' }]
};
const MB2 = 2 * 1024 * 1024;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let servidor;
let base;
const admin = () => jwt.sign({ id: 1, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '5m' });
const cliente = () => jwt.sign({ id: 2, role: 'customer' }, process.env.JWT_SECRET, { expiresIn: '5m' });

before(async () => {
  const app = express();
  app.use('/api/uploads', uploadRoutes);
  servidor = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = 'http://127.0.0.1:' + servidor.address().port + '/api/uploads';
});

after(() => servidor.close());

// Cloudinary simulado: grava o que recebeu e responde como o real (ou com o erro pedido)
let envios;
let resposta;
beforeEach(() => {
  mock.restoreAll();
  envios = [];
  resposta = { erro: null };
  cloudinary.config({ cloud_name: 'nuvem-teste', api_key: '123', api_secret: 'abc' });
  mock.method(cloudinary.uploader, 'upload_stream', (opcoes, callback) => {
    const partes = [];
    return new Writable({
      write(parte, _enc, next) { partes.push(parte); next(); },
      final(done) {
        const dados = Buffer.concat(partes);
        envios.push({ opcoes, dados });
        if (resposta.erro) callback(resposta.erro);
        else {
          const id = opcoes.folder + '/img' + envios.length;
          callback(undefined, {
            public_id: id,
            bytes: dados.length,
            secure_url: 'https://res.cloudinary.com/nuvem-teste/image/upload/v1/' + id + '.png',
            url: 'http://res.cloudinary.com/nuvem-teste/image/upload/v1/' + id + '.png'
          });
        }
        done();
      }
    });
  });
});

async function enviar(arquivos, token = admin()) {
  const fd = new FormData();
  for (const [campo, nome, tipo, dados] of arquivos) fd.append(campo, new Blob([dados], { type: tipo }), nome);
  const res = await fetch(base, { method: 'POST', headers: token ? { Authorization: 'Bearer ' + token } : {}, body: fd });
  return { status: res.status, body: await res.json() };
}

test('upload: imagem vai ao Cloudinary com a pasta, os formatos e a transformação de sempre; o admin recebe a secure_url', async () => {
  const r = await enviar([['image', 'foto.png', 'image/png', PNG]]);
  assert.equal(r.status, 201);
  assert.deepEqual(r.body, {
    message: 'Imagem enviada com sucesso.',
    image_url: 'https://res.cloudinary.com/nuvem-teste/image/upload/v1/casa-so-pimenta/img1.png'
  });
  assert.equal(envios.length, 1);
  assert.deepEqual(envios[0].opcoes, PARAMS_ESPERADOS);
  assert.deepEqual(envios[0].dados, PNG, 'o arquivo chega inteiro, byte a byte');
});

test('upload: jpeg, jpg e webp seguem para o Cloudinary (quem recusa outros formatos é o allowed_formats)', async () => {
  for (const [nome, tipo] of [['a.jpeg', 'image/jpeg'], ['b.jpg', 'image/jpeg'], ['c.webp', 'image/webp']]) {
    const r = await enviar([['image', nome, tipo, Buffer.from('conteudo ' + nome)]]);
    assert.equal(r.status, 201, nome);
  }
  assert.equal(envios.length, 3);
  for (const e of envios) assert.deepEqual(e.opcoes.allowed_formats, ['jpeg', 'jpg', 'png', 'webp']);
});

test('upload: erro do Cloudinary (ex.: formato não permitido) vira 400 com a mensagem dele', async () => {
  resposta.erro = { message: 'Image file format gif not allowed', http_code: 400 };
  const r = await enviar([['image', 'anim.gif', 'image/gif', Buffer.from('GIF89a')]]);
  assert.equal(r.status, 400);
  assert.deepEqual(r.body, { message: 'Image file format gif not allowed' });
});

test('upload: acima de 2 MB é recusado antes de chegar ao Cloudinary; exatamente 2 MB passa', async () => {
  const grande = await enviar([['image', 'grande.png', 'image/png', Buffer.alloc(MB2 + 1, 1)]]);
  assert.equal(grande.status, 400);
  assert.deepEqual(grande.body, { message: 'Arquivo muito grande. Máximo permitido: 2 MB.' });
  assert.equal(envios.length, 0, 'nada vai ao Cloudinary');

  const limite = await enviar([['image', 'limite.png', 'image/png', Buffer.alloc(MB2, 1)]]);
  assert.equal(limite.status, 201);
  assert.equal(envios.length, 1);
  assert.equal(envios[0].dados.length, MB2);
});

test('upload: sem arquivo, campo errado ou dois arquivos dão 400 sem enviar nada', async () => {
  const sem = await enviar([]);
  assert.equal(sem.status, 400);
  assert.deepEqual(sem.body, { message: 'Nenhuma imagem enviada.' });

  const campo = await enviar([['foto', 'foto.png', 'image/png', PNG]]);
  assert.equal(campo.status, 400);
  assert.ok(campo.body.message, 'mensagem do multer');

  const dois = await enviar([['image', 'a.png', 'image/png', PNG], ['image', 'b.png', 'image/png', PNG]]);
  assert.equal(dois.status, 400);
  assert.equal(envios.length, 0);
});

test('upload: só admin (401 sem token, 403 para cliente) e nada é enviado', async () => {
  const semToken = await enviar([['image', 'foto.png', 'image/png', PNG]], null);
  assert.equal(semToken.status, 401);
  const deCliente = await enviar([['image', 'foto.png', 'image/png', PNG]], cliente());
  assert.equal(deCliente.status, 403);
  assert.equal(envios.length, 0);
});

test('upload: sem Cloudinary configurado responde 400 e não grava nada (não há fallback local)', async () => {
  mock.restoreAll(); // uploader real do SDK, sem credenciais
  cloudinary.config({ cloud_name: undefined, api_key: undefined, api_secret: undefined });
  const r = await enviar([['image', 'foto.png', 'image/png', PNG]]);
  assert.equal(r.status, 400);
  assert.match(r.body.message, /^Must supply /);
});
