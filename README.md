<div align="center">

# 🌶️ Casa Só Pimenta — E-commerce

**E-commerce completo desenvolvido com HTML, CSS, JavaScript Vanilla e Node.js**  
Projeto fullstack com catálogo de produtos e kits, carrinho, autenticação, painel administrativo, pagamentos via Mercado Pago e cálculo de frete com Melhor Envio.

<img src="site/imgs/logo.png" alt="Logo Casa Só Pimenta" width="180">

![Status](https://img.shields.io/badge/status-em%20desenvolvimento-yellow)
![HTML](https://img.shields.io/badge/HTML-5-orange)
![CSS](https://img.shields.io/badge/CSS-3-blue)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6-yellow)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-green)
![Express](https://img.shields.io/badge/Express-5-blue)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-3372-blue)
![License](https://img.shields.io/badge/license-ISC-lightgrey)

</div>

---

## 📌 Sobre o projeto

O **Casa Só Pimenta — E-commerce** é uma aplicação fullstack que digitaliza o processo de vendas da Casa Só Pimenta, uma loja de temperos, pimentas e produtos artesanais.

A aplicação foi desenvolvida com **frontend estático** (HTML, CSS e JavaScript puro, sem frameworks) e **backend em Node.js + Express + PostgreSQL**, contemplando:

- catálogo de produtos com filtros, busca e variações por peso;
- carrinho de compras persistente (autenticado ou anônimo);
- finalização de pedido com frete e pagamento online;
- painel administrativo completo (produtos, kits, pedidos, cupons, banners e usuários);
- integrações com **Mercado Pago**, **Melhor Envio**, **SendGrid** e **Cloudinary**.

---

## 🎯 Objetivo

Este projeto demonstra minha capacidade de desenvolver uma aplicação e-commerce funcional de ponta a ponta, com foco em:

- arquitetura organizada de frontend e backend;
- API REST com autenticação JWT e boas práticas de segurança;
- manipulação do DOM e renderização dinâmica sem frameworks;
- integrações reais de pagamento, frete, e-mail e armazenamento de imagens;
- testes automatizados com o runner nativo do Node.js.

Mais do que uma loja virtual, o projeto funciona como uma base completa para vendas online da Casa Só Pimenta.

---

## 🌐 Acesso ao projeto

**Projeto online:**  
[https://www.casasopimenta.com.br](https://www.casasopimenta.com.br)

---

## ✨ Funcionalidades

### 🛍️ Área do Cliente

- [x] **Catálogo de produtos** com filtros por categoria, destaque e busca
- [x] **Detalhes do produto** com imagens, descrição, ingredientes e variações por peso (produtos a granel)
- [x] **Kits promocionais** com composição detalhada (pacotes de 100g), página de detalhe na mesma organização do produto e lista em `/site/pages/produtos/kits/`
- [x] **Produtos semelhantes** na página do produto (mesma categoria, palavras do nome, marca e faixa de preço; só itens em estoque)
- [x] **Kits semelhantes** na página do kit (mesma pontuação, entre kits ativos e em estoque)
- [x] **Carrinho de compras** com persistência (autenticado ou anônimo)
- [x] **Autenticação** (cadastro, login, recuperação de senha)
- [x] **Finalização de pedido** com cálculo automático de frete
- [x] **Meios de pagamento** via **Mercado Pago (Pix/Checkout)**
- [x] **Acompanhamento de pedidos** (histórico e detalhes)
- [x] **Minha conta** (dados cadastrais e endereço), com **baixar meus dados** e **excluir minha conta** (LGPD)
- [x] **Endereços amigáveis** `/produto/<slug>` e `/kit/<slug>` (o antigo `?id=` continua valendo)
- [x] **Fotos no tamanho certo** de cada lugar, pedidas ao Cloudinary (WebP/AVIF, largura por tela)
- [x] **Cupom de desconto** integrado ao checkout, valendo só nas formas de pagamento escolhidas para cada cupom (padrão: só Pix); cada cliente usa cada cupom uma única vez

### ⚙️ Área Administrativa

- [x] **Dashboard** com métricas de vendas, pedidos e produtos
- [x] **Gerenciamento de produtos** (CRUD, imagens, estoque, preços, peso)
- [x] **Gerenciamento de kits** (composição, preço, estoque, destaque)
- [x] **Gerenciamento de categorias** com cores personalizadas
- [x] **Gerenciamento de banners** para a homepage
- [x] **Gerenciamento de pedidos** com fluxo de status
- [x] **Gerenciamento de usuários** (clientes e administradores)
- [x] **Gerenciamento de cupons** (código, desconto, validade, limite de uso, formas de pagamento aceitas)
- [x] **Configurações do site** (informações, banners, etc.)
- [x] **Upload de imagens** localmente ou via **Cloudinary**

### 🔌 Integrações & Extras

- [x] **Cálculo de frete** com Melhor Envio (PAC/SEDEX)
- [x] **Envio de e-mails** (confirmação de pedido, recuperação de senha) via **SendGrid** ou **Nodemailer**
- [x] **Rate limiting** e **Helmet** para segurança básica
- [x] **CORS configurado** com origens permitidas
- [x] **Compressão** de respostas HTTP
- [x] **Logs** com Morgan
- [x] **Criação automática do admin** na primeira execução
- [x] **Máquina de estados** para status de pedidos
- [x] **Cálculo de peso do carrinho** para otimizar envio

---

## 🛠️ Tecnologias Utilizadas

### Frontend

| Tecnologia | Uso |
|---|---|
| **HTML5** | Estrutura semântica |
| **CSS3** | Estilização com variáveis CSS |
| **JavaScript (Vanilla)** | Sem frameworks, focado em performance |
| **Fetch API** | Comunicação com o backend |

### Backend

| Tecnologia | Uso |
|---|---|
| **Node.js** (>=18) + **Express 5** | API REST |
| **PostgreSQL** (via `pg`) | Banco relacional |
| **JWT** (`jsonwebtoken`) | Autenticação stateless |
| **bcryptjs** | Hash de senhas |
| **cookie-parser** | Cookies HTTP-only |
| **helmet** | Headers de segurança |
| **cors** | Controle de origens |
| **express-rate-limit** | Proteção contra brute force |
| **compression** | Otimização de resposta |
| **morgan** | Logging HTTP |

### Uploads, E-mail e Pagamentos

| Tecnologia | Uso |
|---|---|
| **Cloudinary** + **multer-storage-cloudinary** | Upload de imagens em CDN |
| **Multer** | Upload local (fallback) |
| **SendGrid** / **Nodemailer** | Envio transacional de e-mails |
| **Mercado Pago SDK** | Pagamentos online |
| **Melhor Envio API** | Cálculo e integração de frete |

### Dev & Testes

- **nodemon** — hot reload em desenvolvimento
- **node:test** — testes nativos (sem dependências extras)
- **dotenv** — gerenciamento de variáveis de ambiente

---

## 🏗️ Arquitetura

```
CASA-SO-PIMENTA-E-COMMERCE/
├── site/                      # Frontend estático (HTML/CSS/JS)
│   ├── assets/                # CSS, JS e imagens gerais
│   ├── imgs/                  # Imagens do site
│   ├── pages/                 # Páginas HTML organizadas por rota
│   │   ├── admin/
│   │   ├── checkout/
│   │   ├── conta/
│   │   ├── kits/
│   │   ├── login/
│   │   ├── pedidos/
│   │   ├── produtos/
│   │   └── ...
│   └── test/                  # Testes do frontend (node --test)
├── server/                    # Backend API (Node.js + Express)
│   ├── src/
│   │   ├── config/            # Configurações (boxes, cloudinary, orderStatusMachine)
│   │   ├── controllers/       # Lógica de negócio
│   │   ├── database/          # Conexão, schema, seed, migrations
│   │   ├── middlewares/       # Auth, rate limiter
│   │   ├── routes/            # Rotas da API REST
│   │   ├── uploads/           # Uploads locais (fallback)
│   │   ├── utils/             # Utilitários (peso, templates de e-mail)
│   │   └── server.js          # Entrada da aplicação
│   ├── data/                  # Arquivos auxiliares
│   ├── test/                  # Testes do backend (node --test)
│   ├── .env.example           # Exemplo de variáveis de ambiente
│   └── package.json
├── package.json               # Scripts raiz (testes)
└── README.md
```

---

## 🔐 Segurança

> ⚠️ Este repositório **não deve** conter credenciais reais.

- **Nunca commite o arquivo `.env`** — utilize sempre `.env.example` como modelo
- **Senhas hasheadas** com `bcryptjs` (salt 10) antes do armazenamento
- **JWT** com `JWT_SECRET` forte e único em produção
- **Cookies** com `secure: true`, `SameSite` adequado e `HttpOnly` em produção
- **Rate limiting** aplicado em rotas sensíveis
- **Helmet** habilitado (XSS, HSTS, CSP e outros)
- **CORS** restrito por `ALLOWED_ORIGINS`
- **Validações** em pedidos, login e cadastro
- **Bloqueio temporário** após tentativas falhas de login (anti-brute-force)
- **Prepared statements** (`$1,$2,...`) via `pg` (proteção contra SQL Injection)
- **Upload seguro** com Multer/Cloudinary
- **Cabeçalhos de segurança do site** na Vercel (`vercel.json`) e **CSP** em modo Report-Only (veja abaixo)
- **Preview nunca escreve na produção** (veja [Ambientes](#-ambientes-produção-teste-e-local))

### Cabeçalhos do site (Vercel)

O `vercel.json` manda, em todas as páginas e arquivos (`"source": "/(.*)"`):

| Cabeçalho | Valor | Para quê |
|---|---|---|
| `Strict-Transport-Security` | `max-age=63072000` | navegador só usa HTTPS por 2 anos. Sem `includeSubDomains` (algum subdomínio do e-mail/SendGrid pode ser só HTTP) e sem `preload` por enquanto |
| `X-Content-Type-Options` | `nosniff` | o navegador não "adivinha" o tipo dos arquivos |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | outros sites só veem o domínio de onde o cliente veio, nunca o caminho e a busca |
| `X-Frame-Options` + `frame-ancestors 'self'` | `SAMEORIGIN` | o site não pode ser exibido dentro de outro site (golpe de clique escondido) |
| `Permissions-Policy` | câmera, microfone, localização, USB, serial, HID, MIDI, captura de tela, VR e ociosidade desligados | o que o site não usa fica desligado. Pagamento, sensores, login federado (FedCM), área de transferência (Pix copia e cola) e anúncios ficam livres para Mercado Pago, Google e pixels |
| `Content-Security-Policy-Report-Only` | lista de origens abaixo | **não bloqueia nada**: só avisa (relatório) quando a página usa algo fora da lista |
| `Reporting-Endpoints` | `csp="…/api/csp-report"` | endereço dos relatórios da CSP (`report-to`) |

**Origens liberadas na CSP** (e por quê):

| Diretiva | Origens | Motivo |
|---|---|---|
| `default-src` | `'self'` | o resto, só o próprio site |
| `script-src` | `'self' 'unsafe-inline'`, `*.mercadopago.com`, `*.mlstatic.com`, `accounts.google.com/gsi/client`, `connect.facebook.net`, `*.googletagmanager.com`, `*.clarity.ms` | scripts do site; SDK v2 e antifraude do Mercado Pago (o SDK também injeta um script inline); login com Google; Meta Pixel; Google tag; Clarity |
| `style-src` | `'self' 'unsafe-inline'`, `fonts.googleapis.com`, `accounts.google.com/gsi/style` | CSS do site, `style=""` das páginas, Google Fonts, botão do Google |
| `font-src` | `'self'`, `fonts.gstatic.com` | arquivos do Google Fonts |
| `img-src` | `'self' data:`, `res.cloudinary.com`, a API, `*.mercadopago.com`, `*.mercadopago.com.br`, `*.mlstatic.com`, `www.facebook.com`, `*.google-analytics.com`, `*.googletagmanager.com`, `*.g.doubleclick.net`, `www.google.com`, `www.google.com.br`, `*.clarity.ms`, `c.bing.com` | fotos (Cloudinary), QR code do Pix (`data:`), bandeiras do Mercado Pago, pixels de medição (Meta, GA4 com Google Signals, Clarity) |
| `connect-src` | `'self'`, a API, `viacep.com.br`, `*.mercadopago.com`, `*.mercadolibre.com`, `accounts.google.com/gsi/`, `www.facebook.com`, `*.google-analytics.com`, `*.analytics.google.com`, `*.googletagmanager.com`, `*.g.doubleclick.net`, `www.google.com`, `www.google.com.br`, `*.clarity.ms`, `c.bing.com` | API da loja, busca de CEP, API/campos seguros/antifraude do Mercado Pago, login com Google, envio dos eventos dos pixels |
| `frame-src` | `*.mercadopago.com`, `*.mercadopago.com.br`, `*.mercadolibre.com`, `accounts.google.com/gsi/` | campos seguros do cartão (iframes do Mercado Pago) e botão do Google |
| `object-src` / `base-uri` / `form-action` / `frame-ancestors` | `'none'` / `'self'` / `'self'` / `'self'` | sem plugins, sem trocar a base dos links, formulários só para o próprio site, sem iframe de outro site |

Por que `'unsafe-inline'`: as páginas usam `onclick="..."`, links `javascript:` e alguns `<script>` e `style=""` no próprio HTML. Sem ele, botões e redirecionamentos parariam. O JSON-LD (`<script type="application/ld+json">`) não é executado e não precisa de liberação. Para tirar o `'unsafe-inline'` um dia, é preciso trocar esses `onclick` por `addEventListener` (um teste em `site/test/verify-seguranca-vercel.test.js` lembra disso). O Mercado Pago não publica uma lista oficial de domínios; por isso as origens dele estão com `*.` (só domínios do próprio Mercado Pago).

Ao ligar o **Google Ads** (`AW-...` no `config.js`), acrescente na CSP `https://www.googleadservices.com` (script), `https://googleads.g.doubleclick.net` (img, connect) e `https://td.doubleclick.net` (frame); o teste avisa.

### Relatórios da CSP (`POST /api/csp-report`)

O navegador do cliente manda um relatório quando algo na página foge da lista. A API (`server/src/routes/cspReportRoutes.js`) só escreve **uma linha no log**, sem nada no banco:

```
[csp-report] modo=report diretiva=connect-src bloqueado=https://exemplo.com/coleta pagina=https://www.casasopimenta.com.br/site/pages/checkout/index.html origem=https://sdk.mercadopago.com/js/v2:1:5000
```

Sem dados pessoais: endereços sem `?...` e `#...`, sem IP, sem navegador, sem trecho de código. Limites: 16 KB por envio, 60 envios por minuto por IP, relatórios iguais em 10 minutos viram uma linha (a próxima diz `(+N iguais nos últimos minutos)`), no máximo 300 linhas por minuto.

**Ver os relatórios no Render:** Dashboard → serviço da API (`casa-so-pimenta-api`) → **Logs** → no campo de busca digite `[csp-report]`. Para ver só a loja de verdade, busque `pagina=https://www.casasopimenta.com.br` (previews aparecem com `*.vercel.app`). O Render guarda os logs por poucos dias: olhe ao menos a cada 2 ou 3 dias durante a semana de observação.

### Como trocar a CSP para bloqueante (depois de ~1 semana)

1. **Leia os relatórios** da produção. Para cada endereço `bloqueado=` diferente:
   - origem legítima (ex.: um domínio novo do Mercado Pago, do Google ou da Meta) → acrescente no `vercel.json`, na diretiva da linha (`diretiva=`);
   - `chrome-extension:`, `moz-extension:`, `safari-web-extension:` ou sites estranhos → extensões e programas no computador do cliente: **ignore**;
   - `bloqueado=eval` → algum script usa `eval`; descubra qual pela `origem=` antes de decidir (não libere `'unsafe-eval'` sem necessidade);
   - `bloqueado=inline` → já liberado hoje; se aparecer, é de outro lugar (extensão).
2. **Teste num preview**: no `vercel.json`, troque a chave `"Content-Security-Policy-Report-Only"` por `"Content-Security-Policy"` (mesmo valor). Abra o preview e passe por home, categoria, produto, kit, carrinho, login com Google, conta, pedidos, checkout Pix e cartão (com a API de teste), admin, links e políticas. No console do navegador (F12) não pode aparecer `Refused to ...`.
3. **Publique** e acompanhe os logs nos primeiros dias: agora as linhas vêm com `modo=enforce` (isso **foi bloqueado** para o cliente). Qualquer coisa importante (checkout, login): volte a chave para `-Report-Only` num commit (ou use *Instant Rollback* na Vercel) e corrija a lista.
4. Opcional, depois: `upgrade-insecure-requests`, `includeSubDomains` no HSTS (só depois de conferir que todo subdomínio tem HTTPS) e `preload`.

Os testes (`site/test/verify-seguranca-vercel.test.js`) valem para as duas formas da CSP. A barra de comentários da Vercel (`vercel.live`) só existe nos previews e deixa de funcionar com a CSP bloqueante; a loja não é afetada.

---

## 🧭 Ambientes (produção, teste e local)

O `site/assets/js/config.js` descobre o ambiente pelo endereço da página (`window.AMBIENTE`):

| Endereço | Ambiente | API | Pixels (Meta, Google, Clarity) |
|---|---|---|---|
| `casasopimenta.com.br`, `www.casasopimenta.com.br` | produção | `https://casa-so-pimenta-api.onrender.com` | sim (depois do "Aceitar") |
| `localhost`, `127.0.0.1`, `*.lhr.life` | local | `http://localhost:3333` (ou o próprio túnel) | não |
| qualquer outro (previews `*.vercel.app`, IP da rede...) | teste | `API_TESTE_URL`, se preenchida; senão a de produção **só para leitura** | não |

No ambiente de teste aparece uma faixa discreta no topo. **Sem `API_TESTE_URL`**, o preview mostra o catálogo de verdade, mas toda requisição que não seja GET/HEAD para a API de produção é bloqueada no próprio navegador (pedido, pagamento, carrinho, login, cupom, admin), com a mensagem "Ambiente de teste: compras e alterações estão desativadas neste endereço". O bloqueio vale para `fetch`, `XMLHttpRequest`, `sendBeacon` e formulários, em todas as páginas (o `config.js` é o primeiro script de cada uma).

**CORS da API em produção:** com `NODE_ENV=production`, a API só aceita as origens exatas de `ALLOWED_ORIGINS` (ou `FRONTEND_URL`). Um preview `*.vercel.app` que não esteja na lista recebe erro (500, "Origem não permitida pelo CORS" no log) e nem consegue ler o catálogo. Se você colocar o endereço de um preview em `ALLOWED_ORIGINS` para revisar o visual, o bloqueio do `config.js` garante que ele continue só lendo.

### Criar uma API de teste (para testar compras de verdade em modo teste)

1. **Banco de teste:** crie um projeto novo no Supabase (ex.: `casa-so-pimenta-teste`) e copie a *connection string* do Postgres.
2. **API de teste no Render:** *New → Web Service* com o mesmo repositório, pasta `server`, comando `npm start`. Nome sugerido: `casa-so-pimenta-api-teste`.
3. **Variáveis** do serviço de teste (copie as da produção e troque estas):
   - `SUPABASE_DB_URL` = banco de teste; `RUN_MIGRATIONS=true` (cria as tabelas); `NODE_ENV=production` (deixa o CORS fechado);
   - `JWT_SECRET` novo (diferente do da produção) e `ADMIN_EMAIL`/`ADMIN_PASSWORD` de teste;
   - **Mercado Pago em modo teste**: em `MP_ACCESS_TOKEN` e `MP_PUBLIC_KEY` coloque as credenciais **de teste** do painel do Mercado Pago (Suas integrações → Credenciais de teste), nunca as de produção; `MP_NOTIFICATION_URL` apontando para a API de teste e `MP_WEBHOOK_SECRET` da aplicação de teste;
   - `MELHOR_ENVIO_ENV=sandbox` (ou sem Melhor Envio) e e-mail de teste (ou sem chave de e-mail);
   - `ALLOWED_ORIGINS` = endereço do(s) preview(s), ex.: `https://casa-so-pimenta-git-NOME-DA-BRANCH-SEU-TIME.vercel.app` (o endereço fixo da branch fica em Vercel → Deployments); `FRONTEND_URL`/`SITE_URL` iguais a ele;
   - login com Google no preview: acrescente o endereço do preview em "Origens JavaScript autorizadas" do cliente OAuth no Google Cloud (ou use só e-mail e senha);
   - fotos enviadas pelo admin de teste vão para o mesmo Cloudinary (pasta `casa-so-pimenta`), se usar as mesmas chaves.
4. **Ligar no site:** em `site/assets/js/config.js`, preencha `var API_TESTE_URL = 'https://casa-so-pimenta-api-teste.onrender.com';` e coloque o mesmo endereço no `vercel.json`, na CSP, em `connect-src` e `img-src` (o teste confere).
5. Pronto: os previews passam a usar a API de teste (a faixa diz "usando a API de teste") e a produção continua igual.

---

## 🔗 Endereços amigáveis de produto e kit

- **Endereço:** `https://www.casasopimenta.com.br/produto/<slug>` e `/kit/<slug>` (o `slug` único de `products`/`kits`). No `vercel.json`, `rewrites` mostram neles as páginas de detalhe (o endereço não muda) e `redirects` tiram a barra do fim (`/produto/x/` → `/produto/x`, 308).
- **O detalhe** (`detalhe.js`, `detalhe-kit.js`) lê o slug do caminho e continua aceitando o endereço antigo `.../detalhe/index.html?id=<id>`. A API responde pelos dois (`GET /api/products/:id` e `/api/kits/:id`, e os `/similar`); id ou slug fora do formato responde 400, inexistente 404 (a página mostra "não encontrado" e marca `noindex`).
- **Quem usa o endereço novo:** todos os links do site (home, categorias, marcas, kits, semelhantes) via `linkProduto`/`linkKit` (`config.js`), o `canonical`/`og:url`/JSON-LD (`seo.js`), o `sitemap.xml` e o `link` do feed do Google Merchant (`seoController.js`). Os ids `P-<id>`/`KIT-<id>` do feed e dos pixels não mudaram. Quem chega pelo `?id=` vê a página normalmente, com o canonical apontando para o endereço novo.
- **Regra do slug "limpo"** (igual no site e na API — `server/src/utils/enderecosSite.js` e `caminhoDetalhe` no `config.js`, conferidas por teste): minúsculas, números e hífens, sem ser só números, até 200 caracteres. Slug fora disso (digitado à mão no admin) continua no endereço `?id=` em todo lugar.
- **Onde vale:** produção e previews `*.vercel.app` (têm os rewrites). Fora da Vercel (API local servindo `/site`, Live Server, túnel) os links continuam no `?id=`.
- **Kits novos** criados sem slug ganham o slug do nome (`kit-churrasco`, `kit-churrasco-2`...). Kits antigos podem ter slug com o horário no fim (`kit-churrasco-1733412345678`): funcionam, só ficam mais longos.
- **Atenção ao renomear produto no admin:** o campo Slug é refeito a partir do nome, e o endereço antigo deixa de abrir (o Google acha o novo pelo sitemap). Para manter o endereço, confira o campo Slug antes de salvar.
- **Ordem de deploy:** site (Vercel) e API (Render) podem ir em qualquer ordem. Com a API antiga, o detalhe procura o slug na lista de produtos/kits e os semelhantes vêm pelo id. Só o sitemap e o feed da API nova apontam para `/produto/...`: se a Vercel for revertida para antes desta versão, reverta a API também.
- **Teste:** `site/test/helpers/vercel-sim.js` é um simulador da Vercel (headers, redirects, arquivos e rewrites do `vercel.json`); `site/test/verify-urls-amigaveis.test.js` abre nele cada endereço do sitemap e do feed.

### Fotos no tamanho certo (Cloudinary)

`imgUrl(url, lugar)`, `imgSrcset` e `imgAtributos` (`config.js`) pedem ao Cloudinary `f_auto,q_auto,c_limit,w_<largura>` (WebP/AVIF conforme o navegador, qualidade automática, reduz até a largura e nunca aumenta) e montam `srcset`/`sizes` para o navegador escolher pela tela. Lugares (`TAMANHOS_FOTO`): `card` 200–800 px, `detalhe` 480–1200, `miniatura` 160, `semelhante` 200–600, `carrinho` 200 (a foto guardada no carrinho), `banner` 640–1920. URLs que não são `https://res.cloudinary.com/.../image/upload/...` (imagens do site, uploads locais, imagens de teste) ficam iguais; transformações que já estiverem na URL continuam valendo. A CSP já libera `res.cloudinary.com` em `img-src`. Medição com um Cloudinary simulado (fotos de exemplo de 77–84 KB e banner PNG de 2,3 MB): home de 5,2 MB para 0,3 MB no computador, página de categoria −78% (computador) e −42% (celular 3x), detalhe −80%/−52%; com fotos originais maiores a economia é maior.

## 🔒 LGPD na "Minha conta"

- **Baixar meus dados:** botão em "Seus dados e privacidade" gera `meus-dados-casa-so-pimenta-<data>.json` (`GET /api/users/me/dados`) com o cadastro, os pedidos da conta (com itens, endereço e CPF informado) e o carrinho guardado. Sem senha (hash), sem dados internos de pagamento.
- **Excluir minha conta** (`DELETE /api/users/me`): confirma com a senha; conta criada ou ligada pelo login com Google (sem senha conhecida) confirma digitando `EXCLUIR` (conta só com senha não pode usar o `EXCLUIR`). Apaga o cadastro (`users`: nome, e-mail, telefone, endereço, senha, `google_id`), o carrinho e os pedidos de troca de senha (`ON DELETE CASCADE`) e as tentativas de login do e-mail; apaga o cookie de sessão. Com as sessões revogáveis, token de usuário que não existe mais deixa de valer. Limite: 10 tentativas por conta a cada 15 minutos.
- **Os pedidos ficam** (nome, CPF, contato, endereço, itens, valores): obrigação fiscal de 5 anos (CTN arts. 173 e 195) e defesa do consumidor (CDC art. 27), como a LGPD permite (art. 16, I). Eles perdem o vínculo com a conta (`orders.user_id = NULL`): não aparecem em "Meus pedidos" e não servem para login. A regra de um uso por cupom continua valendo pelo CPF/e-mail/telefone dos pedidos.
- **Não exclui:** administrador (fale com o responsável) e conta com pedido em andamento (pago e não entregue/retirado, ou com Pix/cartão que ainda pode ser pago) — a exclusão espera o pedido terminar.
- **Sessão vencida ou revogada:** a "Minha conta" trata 401 como fim da sessão (limpa a sessão local e leva ao login).
- A Política de Privacidade (seções 2, 8 e 9) explica esses direitos e prazos.

---

## 🚀 Como Rodar Localmente

### Pré-requisitos

- [Node.js](https://nodejs.org/) **>= 18.0.0**
- [PostgreSQL](https://www.postgresql.org/) (local ou [Supabase](https://supabase.com/))
- [Git](https://git-scm.com/)

### 1️⃣ Clonar o repositório

```bash
git clone https://github.com/seu-usuario/casa-so-pimenta-ecommerce.git
cd casa-so-pimenta-ecommerce
```

### 2️⃣ Configurar o backend

```bash
cd server
cp .env.example .env
```

Edite o arquivo `.env` com suas credenciais. **Nunca compartilhe seu `.env`**.

**Principais variáveis:**

| Variável | Descrição |
|---|---|
| `PORT` | Porta da API (padrão: `3333`) |
| `FRONTEND_URL` / `ALLOWED_ORIGINS` | URLs permitidas pelo CORS |
| `JWT_SECRET` | Gere com: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` |
| `SUPABASE_DB_URL` / `DATABASE_URL` | String de conexão PostgreSQL |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Criação automática do primeiro admin |
| `MP_ACCESS_TOKEN` / `MP_PUBLIC_KEY` | Mercado Pago |
| `SENDGRID_API_KEY` | Envio de e-mails (ou configurar Nodemailer) |
| `CLOUDINARY_*` | Upload de imagens em CDN |
| `MELHOR_ENVIO_*` | Credenciais do Melhor Envio |

### 3️⃣ Instalar dependências

```bash
cd server
npm install
```

### 4️⃣ Inicializar o banco

O servidor executa `createTables()` e `seedDatabase()` automaticamente ao iniciar.

### 5️⃣ Rodar o backend

```bash
npm run dev    # desenvolvimento (nodemon)
npm start      # produção
```

API: `http://localhost:3333`

### 6️⃣ Rodar o frontend

Frontend estático — abra `site/pages/index.html` diretamente ou sirva via Express:

- `http://localhost:3333/site/pages/index.html`
- Ou com **Live Server** (VSCode): `http://127.0.0.1:5500/site/pages/index.html`

> A URL da API é definida em `site/assets/js/config.js` (detecta localhost automaticamente).

---

## 🧪 Testes

Utilizando o **Node.js Test Runner** (`node --test`).

### Frontend

```bash
npm run test:site
```

### Backend

```bash
cd server
npm test
```

### Todos

```bash
npm test   # site + server
```

---

## 🗄️ Banco de Dados

Principais entidades:

`users` · `categories` · `products` · `product_images` · `kits` · `kit_items` · `banners` · `carts` · `cart_items` · `orders` · `order_items` · `coupons` · `login_attempts` · `site_settings`

Detalhes do schema: `server/src/database/schema.js`

---

## 📡 Principais Rotas da API

| Método | Rota | Descrição | Auth |
|---|---|---|---|
| POST | `/api/auth/register` | Cadastro | Público |
| POST | `/api/auth/login` | Login | Público |
| POST | `/api/auth/forgot-password` | Recuperação de senha | Público |
| POST | `/api/auth/reset-password` | Redefinir senha | Público |
| GET | `/api/products` | Listar produtos | Público |
| GET | `/api/products/:id` | Detalhes do produto (`:id` = id ou slug) | Público |
| GET | `/api/products/:id/similar?limit=8` | Produtos semelhantes (máx. 12; id ou slug) | Público |
| GET | `/api/kits` | Listar kits | Público |
| GET | `/api/kits/:id` | Detalhes do kit (id ou slug) | Público |
| GET | `/api/kits/:id/similar?limit=8` | Kits semelhantes (máx. 12; id ou slug) | Público |
| GET | `/api/users/me/dados` | Baixar meus dados (JSON: cadastro, pedidos, carrinho) | Usuário |
| DELETE | `/api/users/me` | Excluir minha conta (`{ senha }` ou, conta do Google, `{ confirmacao: "EXCLUIR" }`) | Usuário |
| GET | `/api/categories` | Listar categorias | Público |
| GET/POST/PUT/DELETE | `/api/cart` | Carrinho | Opcional |
| POST | `/api/coupons/validate` | Validar cupom (devolve `allowed_payment_methods`; com `payment_method`, confere também a forma) | Usuário |
| POST | `/api/orders` | Criar pedido | Público/Opcional |
| GET | `/api/orders/:id` | Detalhes do pedido | Variável |
| POST | `/api/payments/process-card` | Pagar o pedido com cartão (Mercado Pago) | Usuário |
| POST | `/api/payments/process-pix` | Gerar (ou devolver o mesmo) Pix do pedido | Usuário |
| GET | `/api/payments/status/:paymentId` | Status do pagamento de um pedido do próprio cliente (id numérico do cartão ou `ORD...` do Pix) | Usuário |
| POST | `/api/payments/webhook` | Webhook Mercado Pago (assinatura obrigatória em produção) | Público |
| GET/POST/PUT/DELETE | `/api/admin/*` | Rotas administrativas | **Admin** |

> As rotas admin exigem `adminMiddleware`. Consulte `server/src/routes/`.

---

## 🔑 Acesso Administrativo

1. Acesse `/site/pages/login/`
2. Use `ADMIN_EMAIL` / `ADMIN_PASSWORD` **apenas na primeira execução**
3. Após o primeiro login, **altere a senha imediatamente**
4. O painel admin fica disponível nas rotas protegidas

---

## ☁️ Deploy

### Backend (Render / Railway / Heroku)

1. Configure as variáveis de ambiente (sem valores de desenvolvimento)
2. Defina `NODE_ENV=production`
3. Configure `ALLOWED_ORIGINS` com o domínio real
4. Gere um `JWT_SECRET` forte e único
5. Use `SUPABASE_DB_URL` do banco de produção
6. Configure chaves reais de `MP_*`, `SENDGRID_*` e `MELHOR_ENVIO_*`
7. Start: `npm start` (em `server/`)
8. `Procfile`: `web: node src/server.js`

### Frontend (Estático)

Hospede em **Netlify**, **Vercel**, **GitHub Pages** ou **Cloudflare Pages**, ou sirva pelo Express em `/site/*`.

Ao hospedar separado, ajuste `API_PRODUCAO_URL` em `site/assets/js/config.js` para a URL real da API (e a mesma URL na CSP do `vercel.json`). Na Vercel, os cabeçalhos de segurança e a CSP vêm do `vercel.json`; os previews seguem as regras de [Ambientes](#-ambientes-produção-teste-e-local).

---

## ✅ Checklist Antes de Tornar Público

- [ ] Remover credenciais reais
- [ ] Garantir que `.env` não será commitado (`.gitignore` já existe)
- [ ] Atualizar `.env.example` com apenas placeholders
- [ ] `npm test` passando
- [ ] Remover logs de debug
- [ ] CORS configurado para o domínio de produção
- [ ] Gerar novas chaves (JWT, Mercado Pago, DB, e-mail)

---

## 📝 Observações Técnicas

- **Sem ORM**: SQL puro via `pg` com prepared statements
- **Uploads locais**: `server/uploads/` contém exemplos — em produção, priorize o Cloudinary
- **Testes**: cobrem verificações básicas e podem ser expandidos
- **Frontend sem frameworks**: todo o JavaScript é vanilla, sem build step
- **Cupons por forma de pagamento**: cada cupom tem `allowed_payment_methods` (`pix`, `cartao`; padrão só Pix, marcado no admin). As regras de cupom (ativo, validade, limite de usos, pedido mínimo, forma de pagamento) ficam numa lista em `server/src/utils/cupom.js`: uma regra nova é só mais um item. O valor cobrado em cada forma sai de `server/src/utils/valorPagamento.js`, sempre de subtotal, frete e desconto do cupom (nunca de `orders.total`): no Pix, cupom ou desconto Pix (não acumulam); no cartão, cupom só se ele valer no cartão e nunca desconto Pix. Pedido ou pagamento com cupom que não vale na forma escolhida é recusado com "Este cupom é válido apenas para pagamento via Pix.", antes de chamar o Mercado Pago
- **Um uso por cliente (regra fixa, todo cupom)**: cada cliente usa cada cupom uma vez só. Mesmo cliente = mesma conta, CPF, e-mail ou telefone (normalizados) de um pedido **pago** com aquele código de cupom; Pix abandonado ou pagamento estornado não contam. Conferido ao validar o cupom, ao criar o pedido e de novo antes de cobrar (`clienteJaUsouCupom` em `server/src/utils/cupom.js`). Recusa: "Você já usou este cupom. Cada cupom pode ser usado uma vez por cliente." O limite total de usos (`max_uses`) continua valendo junto
- **Travas contra cobrança duplicada** (`server/src/controllers/paymentController.js`; o Mercado Pago fica só em `server/src/services/mercadoPago.js`, que os testes trocam por uma simulação e que recusa a troca em produção). Tudo é conferido **antes** de chamar o Mercado Pago:
  - pedido já pago responde `409 order_already_paid` (o checkout mostra a confirmação de pago); pedido cancelado, `409 order_cancelled`;
  - cartão em análise (`in_process`/`pending`) bloqueia nova cobrança no cartão e no Pix (`409 payment_in_review`) até o resultado sair; antes de recusar, o status é consultado no Mercado Pago (caso o webhook tenha se perdido);
  - uma requisição de pagamento por vez por pedido: trava atômica em `orders.payment_lock_*` (as outras recebem `409 payment_in_progress`), liberada no fim de toda requisição e com validade de 2 minutos caso o processo caia;
  - cartão: chave de idempotência = pedido + token do cartão (um reenvio da mesma tentativa devolve o mesmo pagamento). Tentativa sem resposta definitiva (tempo esgotado, rede, 5xx) fica marcada em `orders.payment_attempt_key` e a próxima cobrança do pedido procura os pagamentos dele no Mercado Pago antes de cobrar (sem resposta: `503 payment_check_unavailable`, nada é cobrado);
  - Pix: um QR Code por pedido. Pix pendente, válido e do mesmo valor é devolvido de novo (`reused: true`); vencido, a menos de 5 minutos de vencer ou de outro valor é cancelado no Mercado Pago antes de gerar outro. Vencimento de 1 hora (`transactions.payments[].expiration_time = "PT1H"`). Cartão num pedido com Pix valendo: `409 pix_pending`;
  - webhook: pagamento aprovado só vira "pago" se o valor conferir com `orders.total` (até R$ 0,01 de diferença). Valor diferente, segundo pagamento do mesmo pedido ou pagamento em pedido cancelado ficam em `orders.payment_review` (id, valor e data, com alerta no log) e aparecem no admin de pedidos ("Conferir pagamento" e o filtro "Pagamento a conferir"). "Pago" nunca volta atrás, aviso de tentativa antiga não mexe no pedido e falha ao processar o aviso responde 500 para o Mercado Pago reenviar

---

## 📄 Licença

ISC

---

## 👤 Autor

**Casa Só Pimenta** — projeto desenvolvido para fins comerciais.
