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
- **JWT** com `JWT_SECRET` forte e único em produção; **trocar a senha derruba todos os logins anteriores** (veja [Recuperação de senha e sessões](#recuperação-de-senha-e-sessões))
- **Link de "esqueci a senha"** guardado só como hash (SHA-256), vale 1 hora e uma vez só
- **Cookies** com `secure: true`, `SameSite` adequado e `HttpOnly` em produção (atributos por variável: [API no subdomínio](#api-no-subdomínio-apicasasopimentacombr))
- **SDK do Mercado Pago** em versão fixa (`3.6.2`), com o webhook validado pela assinatura (`MP_WEBHOOK_SECRET`)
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

### Recuperação de senha e sessões

- **Link de "esqueci a senha":** o token do link (64 caracteres) não fica no banco; `password_resets.token_hash` guarda só o SHA-256 dele, e a busca é pelo hash. Quem lê o banco não consegue montar um link válido. O link vale 1 hora e uma vez só (dois envios ao mesmo tempo trocam a senha uma vez); trocar a senha invalida também os outros links ainda abertos do mesmo cliente.
- **Trocar a senha derruba as sessões antigas:** o token de login (JWT de 7 dias) leva a versão das sessões do cliente (`sv`); a troca de senha soma 1 em `users.session_version` e todo login anterior, em qualquer aparelho, passa a receber `401` com `session_expired` (o site volta para o login). Token emitido antes desta versão vale como versão 0: **ninguém é deslogado no deploy**.
- **Desempenho:** a versão de cada cliente fica guardada na memória da API por 30 s (uma consulta pela chave primária por cliente ativo). Com mais de uma instância da API no Render, as outras percebem a troca de senha em até 30 s. Banco fora do ar com token na requisição: `503` (não desloga ninguém).
- **No deploy desta mudança:** links de recuperação enviados **antes** do deploy deixam de funcionar (eram em texto puro e são apagados no boot; valiam só 1 hora): quem clicar vê "Token inválido ou expirado." e pede outro. O boot cria as colunas sozinho (`server/src/database/schema.js`); se falhar, o deploy falha e a versão anterior continua no ar.
- **Ainda não coberto:** trocar `ADMIN_PASSWORD` no Render não derruba as sessões do admin (o seed só regrava a senha), e usuário "desativado" pelo admin continua entrando. Para derrubar todos os logins de alguém na hora: `UPDATE users SET session_version = session_version + 1 WHERE email = '...';`.

### SDK do Mercado Pago

Versão fixa no `server/package.json` (sem `^`): hoje `3.6.2`, que corrige um path traversal em `Payment.get` (a consulta de status também só aceita ids no formato que o sistema gera). Antes de atualizar de novo, leia o changelog: entre a 3.1 e a 3.6 mudaram o formato dos erros (`causes` no lugar de `cause`; tratado em `detalheErroMP`, em `server/src/services/mercadoPago.js`), o validador do webhook (não põe mais o `data.id` em minúsculas; o sistema põe, como manda a documentação) e o tempo/retentativas padrão (60 s × 4 tentativas; o sistema fixa 10 s × 2, para caber na trava de 2 minutos do pedido). Os testes `server/test/api-pagamento-sdk.test.js` usam o SDK instalado de verdade (com o `fetch` simulado) e falham se algum desses pontos mudar.

Depois do deploy, confira no log do Render se não aparece `Webhook: assinatura inválida` quando um Pix for pago.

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

## ⚡ Páginas prontas (geradas na publicação da Vercel)

O site é estático e busca o catálogo na API (Render). Com a API dormindo, a primeira visita esperava ~30 s, e o WhatsApp/Instagram/Facebook (que não executam JavaScript) mostravam só "Kit | Casa Só Pimenta" e o logo no link compartilhado.

- **Gerador:** `scripts/gerar-paginas.mjs`, rodado pela Vercel em toda publicação (`vercel.json`: `buildCommand`, sem instalar dependências, servindo a própria pasta do projeto). Ele gera `/produto/<slug>/index.html` e `/kit/<slug>/index.html` (título, descrição, foto e preço nas etiquetas `og:*`, canonical, JSON-LD e os dados do item em `<script type="application/json" id="item-pronto">`), põe o catálogo do momento na home (`catalogo-pronto`) e nas categorias (`categoria-pronta`) e grava `/sitemap.xml`, `/merchant-feed.xml` e `/paginas-prontas.json` (resumo). As regras de endereço e de SEO são as do próprio site: o gerador roda o `config.js` e o `seo.js`.
- **No navegador:** a página desenha na hora com os dados embutidos e a API confere depois; só redesenha se mudou algo que o cliente vê (preço, estoque, fotos...). A Vercel serve o arquivo pronto antes do rewrite do `vercel.json`; produto sem página pronta (novo, slug fora do padrão) continua no modelo de sempre.
- **Preço:** a conferência de disponibilidade do carrinho (`/api/products/status`, `/api/kits/status`) traz o preço atual; o carrinho e o checkout passam a mostrar o valor que o pedido cobra e avisam o cliente.
- **API fora do ar na publicação:** na produção a publicação falha e a Vercel mantém o site anterior (com as páginas prontas dele); nos previews, publica sem páginas prontas. Para publicar mesmo assim, defina `GERAR_PAGINAS=0` nas variáveis da Vercel.
- **Atualização automática:** com `VERCEL_DEPLOY_HOOK_URL` no Render (Vercel > Settings > Git > Deploy Hooks > criar para a branch `main`), toda escrita do admin em produtos, kits, banners e categorias pede uma nova publicação 2 minutos depois da última mudança (`server/src/services/republicarSite.js`). O workflow `.github/workflows/republicar-site.yml` pede uma publicação a cada 6 horas (precisa do mesmo link no segredo `VERCEL_DEPLOY_HOOK_URL` do GitHub).
- **Rodar no computador:** `node scripts/gerar-paginas.mjs --api http://localhost:3333 --saida /tmp/paginas` (fora da Vercel, sem `--saida` ele não grava nada).
- **Testes:** `site/test/verify-paginas-prontas.test.js` (gerador, simulador da Vercel servindo a página pronta, API fora do ar) e `server/test/api-paginas-prontas.test.js` (republicação e preço na conferência).

## 🛒 Compra sem conta

- **Carrinho e checkout sem login:** frete pelo CEP no carrinho (`POST /api/orders/calculate-shipping`, sem login, com limite por IP), cupom sem login (a regra de 1 uso por pessoa usa e-mail, telefone e CPF).
- **Chave do pedido:** pedido sem login ganha um nonce (`orders.guest_access_nonce`); a chave é HMAC do id + nonce (`server/src/utils/acessoPedido.js`), nunca guardada no banco. Pagar, consultar o status e abrir `GET /api/orders/acompanhar/:id` exigem a chave no cabeçalho `X-Chave-Pedido`. No site, ela fica depois do `#` do link (`/site/pages/pedidos/detalhe/index.html?id=<id>#chave=<chave>`), que vai no e-mail e na confirmação.
- **Criar conta depois de comprar:** na confirmação e na página do pedido, "Crie sua conta: só falta a senha" (`POST /api/auth/conta-do-pedido`, com a chave). A conta usa nome, e-mail, telefone e endereço do pedido, recebe o pedido e já entra. E-mail que já tem conta: o cliente entra (o login volta para a página do pedido) e junta o pedido (`POST /api/orders/:id/vincular`, que exige a chave e o mesmo e-mail na conta). Pedidos antigos com o mesmo e-mail não são juntados sozinhos, porque o cadastro não confirma o e-mail. O link com a chave continua valendo depois que o pedido entra numa conta.
- **Cancelamento:** o cliente cancela pelo site só pedido pendente e não pago; com Pix gerado, o Pix é cancelado no Mercado Pago antes (`server/src/services/cancelamentoSeguro.js`). Pedido pago ou em análise: "fale com a loja".
- **E-mails:** no Pix, "Pedido recebido: falta pagar o Pix"; no cartão, nada antes da aprovação; com o pagamento aprovado, "Pagamento confirmado" (uma vez só, `orders.payment_confirmed_email_at`).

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
| `PIX_VENCIDO_INTERVALO_MINUTOS` | Opcional. De quantos em quantos minutos a rotina do Pix vencido roda (1 a 60; padrão `5`). Ela também roda no boot |
| `PIX_VENCIDO_ROTINA` | Opcional. `desligada` desliga a rotina do Pix vencido (ex.: num servidor só para testes) |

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

Utilizando o **Node.js Test Runner** (`node --test`), sem dependências extras. São dois grupos:

- **Site** (`site/test`): só precisam do Node.
- **API** (`server/test`): precisam de um PostgreSQL com as tabelas, do **catálogo de teste** e da **API rodando** (o endereço dela vai em `API_TEST_URL`).

```bash
npm run test:site                                  # só o site
API_TEST_URL=http://localhost:3333 npm test        # site + API (com a API no ar)
```

### Automático no GitHub (a cada push e pull request)

O workflow [`.github/workflows/testes.yml`](.github/workflows/testes.yml) roda a suíte inteira em todo push (qualquer branch) e em todo pull request: sobe um PostgreSQL 16 descartável, instala as dependências da API, sobe a API com `RUN_MIGRATIONS=true`, carrega o catálogo de teste e roda `npm test`. Leva uns 2 minutos.

- O resultado aparece na aba **Actions** do GitHub e como ✓/✗ ao lado de cada commit e no pull request. Se der ✗, abra a rodada: o passo que falhou mostra o teste quebrado e, logo abaixo, o log da API.
- Não usa nenhum segredo e não fala com serviços de verdade: as chaves são geradas na hora, o Mercado Pago recebe credenciais falsas e os endereços de Mercado Pago, e-mail, Cloudinary, Melhor Envio, Google, Sentry e da própria loja ficam bloqueados na máquina do teste.
- **Recomendado:** em **Settings → Branches → Add branch ruleset** (ou "Add rule") para a `main`, ligue "Require status checks to pass" e escolha **Suíte completa (site + API com Postgres 16)**. Assim nada entra na `main` com teste quebrado.
- Custo: grátis em repositório público; em repositório privado, a conta gratuita do GitHub inclui 2.000 minutos de Actions por mês (cada rodada usa ~2).

### No seu computador (os mesmos passos do GitHub)

Precisa de um PostgreSQL **com SSL ligado**, porque a API sempre conecta com SSL (o Supabase exige). No Ubuntu/Debian já vem ligado; se aparecer "The server does not support SSL connections", veja como o passo "Ligar SSL no Postgres" do workflow faz.

1. Crie um banco só para testes: `createdb casa_teste`
2. No `server/.env`: `SUPABASE_DB_URL=postgresql://postgres:postgres@localhost:5432/casa_teste`, `RUN_MIGRATIONS=true`, `NODE_ENV=development`, um `JWT_SECRET` qualquer, `ADMIN_EMAIL`/`ADMIN_PASSWORD` e `MP_ACCESS_TOKEN_TEST`/`MP_PUBLIC_KEY_TEST` (de teste ou inventados)
3. Suba a API (ela cria as tabelas, as categorias e o admin): `cd server && npm ci && npm start`
4. Em outro terminal, na raiz do projeto, carregue o catálogo de teste. **Ele apaga pedidos, carrinhos, produtos, kits e cupons do banco indicado: nunca aponte para o Supabase.**
   ```bash
   psql "postgresql://postgres:postgres@localhost:5432/casa_teste" -v ON_ERROR_STOP=1 \
     -c "SET casa.catalogo_teste = 'sim'" -f server/test/fixtures/catalogo-teste.sql
   ```
   Sem o `SET casa.catalogo_teste = 'sim'` o script para antes de apagar qualquer coisa.
5. Rode tudo: `API_TEST_URL=http://localhost:3333 npm test`

O catálogo de teste (`server/test/fixtures/catalogo-teste.sql`) tem 62 produtos, 5 kits e 3 cupons. As imagens são só endereços (os testes não as baixam; o padrão é um servidor local de imagens em `http://localhost:4000/`, troque com `-c "SET casa.catalogo_imagens = 'https://.../'"`). É SQL de propósito: o `node --test` executa qualquer `.js` que estiver dentro de `test/`.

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
9. Opcional (recomendado): `SENTRY_DSN` e `SENTRY_ENVIRONMENT` para o monitoramento de erros, e um monitor de queda em `/api/health` (veja [Operação](#-operação-queda-erros-e-backups))

Antes do deploy, confira se a rodada de testes do GitHub (aba **Actions**) do commit está ✓.

### API no subdomínio (`api.casasopimenta.com.br`)

Hoje o site (`www.casasopimenta.com.br`) e a API (`casa-so-pimenta-api.onrender.com`) são **sites diferentes**: o navegador não manda o cookie de login (`csp_admin_token`, HttpOnly) da API nas chamadas do site, e por isso o site guarda o token no `localStorage`. Com a API em `api.casasopimenta.com.br`, os dois ficam no mesmo site e o cookie passa a funcionar. O servidor e a CSP do site já estão prontos; falta a parte do domínio, que é feita pelo dono nos painéis.

**Etapa 1 — colocar a API no subdomínio (dono, nos painéis; o site continua igual):**

1. **Render:** abra o serviço da API de produção (`casa-so-pimenta-api`) → *Settings* → *Custom Domains* → *Add Custom Domain* → digite `api.casasopimenta.com.br` → *Save*. O Render mostra o registro DNS a criar (um `CNAME` de `api` para `casa-so-pimenta-api.onrender.com`).
2. **DNS** (onde o domínio é administrado: no Registro.br em *Domínios → casasopimenta.com.br → DNS → Editar zona*; ou na Vercel em *Domains → casasopimenta.com.br → DNS Records*, se os servidores DNS forem os da Vercel): crie o registro
   - Tipo: `CNAME` · Nome: `api` · Valor: `casa-so-pimenta-api.onrender.com` (no Registro.br, com ponto no fim se o painel pedir) · TTL: o padrão.
   Não mexa nos registros do `www` nem do domínio sem `www` (são do site na Vercel).
3. **Esperar:** volte ao Render e clique em *Verify*. A propagação do DNS leva de minutos a algumas horas; depois o Render emite o certificado HTTPS sozinho (aparece *Certificate Issued*/*Verified*). Se o domínio tiver registros `CAA`, eles precisam permitir `letsencrypt.org` e `pki.goog`.
4. **Conferir:** `https://api.casasopimenta.com.br/` deve responder `{"message":"API Casa Só Pimenta rodando!"}` com cadeado válido. O endereço `onrender.com` continua funcionando junto.
5. **Variáveis do serviço no Render** (*Environment*):
   - `ALLOWED_ORIGINS` = `https://www.casasopimenta.com.br,https://casasopimenta.com.br` (são os endereços do **site**, que não mudam; confira que estão lá);
   - `COOKIE_DOMAIN`: **deixe vazio** (o cookie fica só em `api.casasopimenta.com.br`, que é o que o site chama). Só preencha (`casasopimenta.com.br`) se algum dia outro subdomínio precisar do login;
   - `COOKIE_SAMESITE`: vazio (= `lax`). **Nunca** `none` em produção (o cookie iria em chamadas de qualquer site);
   - `COOKIE_SECURE`: vazio (em produção é sempre `Secure`);
   - `MP_NOTIFICATION_URL` e a URL do webhook no painel do Mercado Pago podem continuar no `onrender.com`; se quiser trocar, use `https://api.casasopimenta.com.br/api/payments/webhook` nos dois e mantenha o mesmo `MP_WEBHOOK_SECRET`.
   Depois de salvar, o Render faz um deploy novo; no log aparece `Sessão: cookie de sessão: só no host da API, SameSite=lax, Secure=sim, HttpOnly` (e `AVISO: ...` se alguma variável estiver errada).

**Etapa 2 — o site passa a usar o subdomínio (só depois da etapa 1 no ar, com o certificado emitido):**

1. `site/assets/js/config.js`: `var API_PRODUCAO_URL = 'https://api.casasopimenta.com.br';`
2. `vercel.json`: trocar o endereço da API em `report-uri` e `Reporting-Endpoints` (o teste confere com o `config.js`) e, se quiser, nos `rewrites` de `/catalogo`, `/sitemap.xml` e `/merchant-feed.xml`. **Manter** `https://casa-so-pimenta-api.onrender.com` no `connect-src` e no `img-src` por pelo menos uma semana (navegadores com o `config.js` antigo em cache).
3. `npm test`, deploy do site e teste uma compra. Para voltar atrás, basta desfazer o `config.js` (a API responde nos dois endereços).
4. A partir daqui, o login já grava o cookie no navegador e o site manda o cookie junto (as chamadas que precisam de login já usam `credentials: 'include'`). O token no `localStorage` continua sendo usado em paralelo.

**Etapa 3 — tirar o token do `localStorage` (mudança separada, depois da etapa 2 estável):**

- `login.js` deixa de guardar `data.token` (continua guardando nome/e-mail/papel, sem segredo, para o cabeçalho do site); os `getAuthHeaders()` deixam de mandar `Authorization` **na produção**. Durante 7 dias (validade do JWT), quem tiver token antigo no `localStorage` pode continuar mandando, para ninguém ser deslogado; depois, apague o campo.
- **Previews e API de teste não ganham o cookie** (`*.vercel.app` é outro site): no ambiente `teste` o site continua mandando o `Authorization` (ou a API de teste precisa de um subdomínio próprio).
- Saber se está logado: o JavaScript não lê o cookie (HttpOnly); use `GET /api/auth/me` (401 = deslogado) e trate `401`/`session_expired` em todas as páginas como logout (hoje a página "Minha conta" ainda mostra os dados guardados mesmo com a sessão vencida).
- Sair: o `POST /api/auth/logout` apaga o cookie (o site já chama). A API continua aceitando o cabeçalho `Authorization`; se as duas formas vierem, vale o cookie.
- Proteção contra CSRF com cookie: `SameSite=Lax`, CORS só com as origens do site e corpo JSON. Não coloque em `ALLOWED_ORIGINS` subdomínios que hospedem conteúdo de terceiros.

### Frontend (Estático)

Hospede em **Netlify**, **Vercel**, **GitHub Pages** ou **Cloudflare Pages**, ou sirva pelo Express em `/site/*`.

Ao hospedar separado, ajuste `API_PRODUCAO_URL` em `site/assets/js/config.js` para a URL real da API (e a mesma URL na CSP do `vercel.json`). Na Vercel, os cabeçalhos de segurança e a CSP vêm do `vercel.json`; os previews seguem as regras de [Ambientes](#-ambientes-produção-teste-e-local).

---

## 🩺 Operação: queda, erros e backups

### `GET /api/health`

Endereço para monitor de queda. Responde `200 {"status":"ok","banco":"ok"}` quando a API está no ar e o banco responde; `503 {"status":"erro","banco":"indisponivel"}` quando o banco falha ou demora mais de 3 segundos. É rápido, não mostra nada interno, não passa pelos limites de requisição (um monitor nunca é bloqueado) e não enche o log de acesso: o log só avisa quando o banco cai e quando volta.

### Monitor de queda (UptimeRobot ou Better Stack)

1. Crie uma conta grátis no [UptimeRobot](https://uptimerobot.com) ou no [Better Stack](https://betterstack.com/uptime). Confira se o plano gratuito permite uso comercial (os termos mudam de tempos em tempos).
2. Crie um monitor do tipo **HTTP(s)** (no Better Stack, "URL becomes unavailable"):
   - endereço: `https://casa-so-pimenta-api.onrender.com/api/health`
   - intervalo: **5 minutos**; tempo limite: 30 segundos
   - alerta: quando não responder `200` (os dois serviços já tratam 503 e "sem resposta" como fora do ar)
   - quem recebe: seu e-mail e o app no celular
3. Opcional: um segundo monitor para o site, `https://www.casasopimenta.com.br` (está na Vercel, não gasta nada do Render).
4. **Não** monitore a API de teste (veja abaixo).

**Por que só a produção, e o plano do Render.** No plano gratuito, o Render faz a API "dormir" depois de 15 minutos sem visitas; a próxima visita espera perto de 1 minuto para ela acordar. Para uma loja isso custa venda (o cliente desiste no carregamento) e avisos do Mercado Pago podem chegar com a API dormindo. Um monitor a cada 5 minutos mantém a API sempre acordada, mas um serviço gratuito acordado o mês inteiro gasta ~720 a 744 horas, quase todas as **750 horas grátis por mês**, que são **somadas** entre todos os serviços gratuitos (API de produção + API de teste). Quando as horas acabam, o Render suspende os serviços gratuitos até o mês seguinte. Por isso:

- **Recomendado:** passar só a API de produção para o plano pago mais simples do Render (Starter, perto de US$ 7/mês: Dashboard → serviço → Settings → Instance Type). Ela nunca dorme, não gasta as horas grátis, e o monitor a cada 5 minutos serve só para avisar de queda. A API de teste continua grátis e dormindo; acorda sozinha quando um preview a usa.
- **Tudo grátis:** monitorar a produção a cada 5 minutos (mantém acordada e gasta ~744 h) e **não** monitorar a API de teste. Sobram só umas 6 horas por mês para a API de teste: depois disso ela fica suspensa até o mês virar e os previews da Vercel mostram erro de API. Alternativa: criar a API de teste em outro workspace do Render (pela documentação atual, as horas grátis contam por workspace; confira em Billing).
- **Evite** um monitor com intervalo maior que 15 minutos "para economizar": a API dorme entre as checagens, cada checagem a acorda (gasta horas do mesmo jeito) e a demora para acordar dispara alarmes falsos.

### Monitoramento de erros (Sentry)

A API manda para o [Sentry](https://sentry.io) os erros que ninguém tratou (os que derrubariam o processo), os erros 5xx e falha do banco ao iniciar. Você recebe um e-mail com o erro, a rota e a linha do código. **Nenhum dado pessoal vai junto**: sem corpo do pedido, sem cabeçalhos/cookies, sem usuário/IP, e e-mail, CPF, telefone, CEP e tokens que apareçam numa mensagem viram `[email]`, `[cpf]`... Só o servidor usa o Sentry (o site não carrega nenhum script dele, então CSP e consentimento de cookies não mudam). Com `SENTRY_DSN` vazia ou ausente fica desligado e o pacote nem é carregado.

Dependência: `@sentry/node` (SDK oficial do Sentry para Node, linha 10, sem binários nativos).

Como ligar (uns 10 minutos):

1. Crie a conta em [sentry.io](https://sentry.io) (plano Developer, grátis: 1 usuário e alguns milhares de erros por mês). A região dos dados (EUA ou União Europeia) tanto faz, porque nada pessoal é enviado.
2. Crie **dois projetos**, plataforma **Node.js** (ou **Express**): `casa-so-pimenta-api` (produção) e `casa-so-pimenta-api-teste` (teste). Separados, um erro da API de teste nunca vira alarme da loja e um não gasta a cota do outro. Ignore as instruções de instalação que o Sentry mostra: o código já está pronto.
3. Em cada projeto, copie a **DSN**: Settings → Projects → (o projeto) → **Client Keys (DSN)**. Ela tem a cara de `https://abc123@o456.ingest.us.sentry.io/789`.
4. Ainda em cada projeto, Settings → **Security & Privacy**: deixe "Data Scrubber" e "Use Default Scrubbers" ligados e ligue **"Prevent Storing of IP Addresses"** (segunda camada de proteção).
5. No [Render](https://dashboard.render.com), serviço **casa-so-pimenta-api** → **Environment** → Add Environment Variable:
   - `SENTRY_DSN` = a DSN do projeto de **produção**
   - `SENTRY_ENVIRONMENT` = `producao`

   e **Save Changes** (o Render reinicia a API sozinho).
6. No serviço **casa-so-pimenta-api-teste**, o mesmo com a DSN do projeto de **teste** e `SENTRY_ENVIRONMENT` = `teste`.
7. Confira em **Logs** de cada serviço a linha `Monitoramento de erros (Sentry) ligado. Ambiente: producao, versão 1a2b3c4d5e6f.` A versão é o commit do deploy (o Render informa sozinho em `RENDER_GIT_COMMIT`), então cada erro mostra em qual deploy apareceu.
8. Avisos: o projeto já vem com alerta por e-mail para erro novo (Sentry → Alerts). Instale o app do Sentry no celular se quiser notificação.

Para desligar, apague `SENTRY_DSN` no Render (ou deixe vazia) e salve. Não coloque a DSN no código nem no `.env` do repositório.

### Backups do banco (Supabase)

**O que o plano oferece** (confira em Supabase → seu projeto → **Database → Backups**; os planos mudam):

- **Free:** não há backup automático que você consiga restaurar pelo painel. A cópia de segurança é a que você mesmo faz (abaixo).
- **Pro (perto de US$ 25/mês):** backup diário automático guardado por 7 dias, restaurável pelo painel (Database → Backups → Restore). Voltar a qualquer minuto (PITR) é um adicional pago.

Em qualquer plano, faça também o backup manual: é a cópia que fica com você se algo acontecer com a conta.

**Backup manual com `pg_dump`** (uma vez por semana e sempre antes de uma mudança grande):

1. Instale as ferramentas do PostgreSQL na mesma versão do seu Supabase ou mais nova (a versão aparece em Settings → Infrastructure): Windows, instalador do PostgreSQL marcando só "Command Line Tools"; Mac, `brew install libpq`; Linux, `sudo apt install postgresql-client`.
2. No Supabase, botão **Connect** → **Session pooler** (funciona em qualquer internet; a "Direct connection" exige IPv6). Copie o endereço e **tire a senha** dele.
3. Rode (a senha do banco é pedida na hora, assim ela não fica gravada no histórico do terminal):
   ```bash
   pg_dump "postgresql://postgres.SEU_PROJETO@aws-0-SUA_REGIAO.pooler.supabase.com:5432/postgres" \
     --schema=public --format=custom --no-owner --no-privileges \
     --file=casa-so-pimenta-2026-12-08.dump
   ```
   `--schema=public` pega as tabelas da loja (o resto do banco é interno do Supabase).
4. Confira que veio tudo: `pg_restore --list casa-so-pimenta-2026-12-08.dump | grep "TABLE DATA"` deve listar `orders`, `products`, `users`, `coupons`...
5. **Guarde com segurança: o arquivo tem nome, e-mail, telefone, CPF e endereço dos clientes (LGPD).**
   - Criptografe antes de guardar: `gpg --symmetric --cipher-algo AES256 casa-so-pimenta-2026-12-08.dump` (ou 7-Zip com senha e criptografia AES-256) e apague o `.dump` aberto. A senha vai num gerenciador de senhas.
   - Guarde em dois lugares seus (computador + HD externo ou nuvem pessoal). Nunca no GitHub, e-mail, WhatsApp ou pasta compartilhada.
   - Fique só com as últimas 4 cópias e apague as antigas.
   - Não automatize isso pelo GitHub Actions: o backup ficaria guardado fora do seu controle, com dados de clientes.

**Teste a restauração** (a cada 1 a 3 meses), num banco descartável no seu computador. Nunca restaure no Supabase de produção nem no de teste (o de teste é usado pelos previews da Vercel e não deve ter dados de clientes). Com o [Docker](https://www.docker.com) instalado:

```bash
gpg --output restauracao.dump --decrypt casa-so-pimenta-2026-12-08.dump.gpg
docker run --name restauracao -e POSTGRES_PASSWORD=teste -e POSTGRES_DB=restauracao -p 5433:5432 -d postgres:17
# espere uns 10 segundos o banco subir; a senha pedida é "teste"
pg_restore -h localhost -p 5433 -U postgres -d restauracao --no-owner --no-privileges restauracao.dump
psql -h localhost -p 5433 -U postgres -d restauracao \
  -c "SELECT (SELECT count(*) FROM orders) AS pedidos, (SELECT count(*) FROM products) AS produtos, (SELECT count(*) FROM users) AS contas"
```

Um aviso `schema "public" already exists` no `pg_restore` é normal. Compare os números com o painel admin. Deu certo? Apague tudo o que tem dado de cliente: `docker rm -f restauracao` e o arquivo `restauracao.dump`. Use `postgres:15` no lugar de `postgres:17` se o seu Supabase for da versão 15.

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
- **Pix vencido vira cancelado sozinho** (`server/src/services/pixVencido.js`): no boot do servidor e a cada `PIX_VENCIDO_INTERVALO_MINUTOS` (padrão 5), pedido pendente no Pix com o QR Code vencido há mais de 10 minutos é conferido no Mercado Pago: pago no último segundo é registrado como pago (não cancela); Pix ainda aberto lá é cancelado lá primeiro; vencido/cancelado lá vira pedido cancelado (`cancel_reason = 'pix_vencido'`). Sem resposta do Mercado Pago, tenta de novo na próxima rodada e só cancela sem confirmar depois de 24 h do vencimento (pagamento que chegar depois fica em conferência). Nunca cancela pedido pago, em conferência, com cartão em análise ou com um pagamento sendo processado; cada cancelamento repete todas as condições com o pedido travado (`FOR UPDATE`), então várias instâncias podem rodar juntas. Pedido de antes das colunas `pix_*` usa a validade antiga de 24 h. Nenhum e-mail sai nesse cancelamento e o estoque não muda
- **Uso do cupom volta no cancelamento** (`server/src/services/cancelamentoPedido.js`): o uso (`coupons.times_used`) sobe na criação do pedido e volta **uma vez só** quando o pedido passa a cancelado, por qualquer caminho (Pix vencido, aviso do Mercado Pago de cancelado/expirado/estornado, cliente ou admin), na mesma transação do cancelamento. `orders.coupon_use_returned_at` marca a devolução; `orders.cancelled_at` e `orders.cancel_reason` (`pix_vencido`, `pagamento_cancelado`, `pagamento_estornado`, `cliente`, `admin`) aparecem em "Meus pedidos" e no admin. Pedidos cancelados antes desta versão não são mexidos. Estoque não muda
- **Carrinho por tipo + id**: produto e kit têm ids independentes; no carrinho do navegador (`site/assets/js/carrinho.js`), no checkout e no `/api/cart` cada item é identificado por tipo + id (produto 11 e kit 11 são itens diferentes). Carrinho antigo salvo no navegador (itens sem `tipo`) é lido como produto

---

## 📄 Licença

ISC

---

## 👤 Autor

**Casa Só Pimenta** — projeto desenvolvido para fins comerciais.
