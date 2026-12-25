import { pool } from './connection.js';

export async function createTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      color TEXT,
      is_active SMALLINT NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      category_id INTEGER,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT,
      ingredients TEXT,
      price NUMERIC(10,2) NOT NULL,
      compare_price NUMERIC(10,2),
      stock BOOLEAN NOT NULL DEFAULT false,
      image_url TEXT,
      is_active SMALLINT NOT NULL DEFAULT 1,
      is_featured SMALLINT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (category_id) REFERENCES categories(id)
    );

    CREATE TABLE IF NOT EXISTS product_images (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL,
      image_url TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS banners (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT,
      image_url TEXT NOT NULL,
      link_url TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      is_active SMALLINT NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS kits (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT,
      price NUMERIC(10,2) NOT NULL,
      stock BOOLEAN NOT NULL DEFAULT false,
      image_url TEXT,
      is_active SMALLINT NOT NULL DEFAULT 1,
      is_featured SMALLINT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS kit_items (
      id SERIAL PRIMARY KEY,
      kit_id INTEGER NOT NULL,
      product_id INTEGER,
      custom_name TEXT,
      quantity NUMERIC(10,2),
      unit TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (kit_id) REFERENCES kits(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      phone TEXT,
      cep TEXT,
      address TEXT,
      city TEXT,
      state TEXT,
      role TEXT NOT NULL DEFAULT 'customer',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS carts (
      id SERIAL PRIMARY KEY,
      user_id INTEGER,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id SERIAL PRIMARY KEY,
      cart_id INTEGER NOT NULL,
      product_id INTEGER,
      kit_id INTEGER,
      quantity INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (kit_id) REFERENCES kits(id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      user_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_email TEXT,
      customer_phone TEXT NOT NULL,
      cep TEXT,
      address TEXT,
      city TEXT,
      state TEXT,
      subtotal NUMERIC(10,2) NOT NULL DEFAULT 0,
      delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
      total NUMERIC(10,2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      payment_status TEXT NOT NULL DEFAULT 'pending',
      notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      kit_id INTEGER,
      item_name TEXT NOT NULL,
      unit_price NUMERIC(10,2) NOT NULL,
      quantity INTEGER NOT NULL,
      total NUMERIC(10,2) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (kit_id) REFERENCES kits(id)
    );
  `);

  await pool.query(`
    ALTER TABLE kits ADD COLUMN IF NOT EXISTS stock BOOLEAN NOT NULL DEFAULT false;
  `);

  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT 'pix';
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_external_id TEXT;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS cpf TEXT;
  `);

  await pool.query(`
    ALTER TABLE products ADD COLUMN IF NOT EXISTS compare_price NUMERIC(10,2);
  `);

  await pool.query(`
    ALTER TABLE products ADD COLUMN IF NOT EXISTS weight NUMERIC(10,3) NOT NULL DEFAULT 0;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_type TEXT NOT NULL DEFAULT 'delivery';
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS number TEXT;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS neighborhood TEXT;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS complement TEXT;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS total_weight NUMERIC(10,3);
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS selected_box TEXT;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_service TEXT;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_amount NUMERIC(10,2);
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS box_amount NUMERIC(10,2);
  `);

  await pool.query(`
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS color TEXT;
  `);

  await pool.query(`
    UPDATE categories
    SET name = 'Molhos', slug = 'molhos', updated_at = CURRENT_TIMESTAMP
    WHERE slug = 'pimentas'
      AND NOT EXISTS (SELECT 1 FROM categories WHERE slug = 'molhos');
  `);

  await pool.query(`
    DELETE FROM categories
    WHERE slug IN ('pimentas', 'melados')
      AND NOT EXISTS (SELECT 1 FROM products WHERE products.category_id = categories.id);
  `);

  await pool.query(`
    INSERT INTO categories (name, slug)
    VALUES
      ('Conservas', 'conservas'),
      ('Pequi', 'pequi'),
      ('Azeites', 'azeites'),
      ('Vinagres', 'vinagres'),
      ('Produtos de limpeza', 'produtos-de-limpeza'),
      ('Geleias', 'geleias'),
      ('Pastosas', 'pastosas'),
      ('Sementes', 'sementes'),
      ('Liofilizados', 'liofilizados'),
      ('Aveias', 'aveias'),
      ('Desidratados', 'desidratados'),
      ('Mantegas', 'mantegas'),
      ('Sal', 'sal'),
      ('Farofas', 'farofas'),
      ('Mel', 'mel'),
      ('Tira gostos', 'tira-gostos'),
      ('Cocos', 'cocos'),
      ('Grãos', 'graos'),
      ('Granjeados', 'granjeados'),
      ('Açúcares', 'acucares')
    ON CONFLICT (slug) DO NOTHING;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_code TEXT UNIQUE;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_code_generated_at TIMESTAMP;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMP;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_code TEXT;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_url TEXT;
  `);

  await pool.query(`
    ALTER TABLE carts ADD COLUMN IF NOT EXISTS cart_token TEXT;
  `);

  try {
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_cart_token ON carts(cart_token) WHERE cart_token IS NOT NULL`);
  } catch (err) {
    console.error('Aviso: erro ao criar indice cart_token:', err.message);
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS password_resets (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        token TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMP NOT NULL,
        used SMALLINT NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);
  } catch (err) {
    console.error('Aviso: tabela password_resets já existe ou não pôde ser criada:', err.message);
  }

  /* Autenticação: senha e sessões.
     - password_resets guarda só o hash (SHA-256) do token do link de "esqueci a senha", em
       token_hash. A coluna token (texto puro, de antes) fica vazia nas linhas novas e as linhas
       antigas são apagadas: link enviado antes desta versão deixa de valer (valia só 1 hora).
     - users.session_version: versão das sessões do usuário. Vai dentro do token de login (sv);
       trocar a senha soma 1 e todo token anterior deixa de valer. Começa em 0, que é o valor de um
       token sem versão (emitido antes desta mudança): ninguém é deslogado no deploy.
     Sem try/catch de propósito: sem essas colunas o login e a troca de senha não funcionam, então o
     boot para com erro (no Render, o deploy falha e a versão anterior continua no ar). */
  await pool.query(`ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS token_hash TEXT`);
  await pool.query(`ALTER TABLE password_resets ALTER COLUMN token DROP NOT NULL`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_password_resets_token_hash ON password_resets(token_hash)`);
  await pool.query(`DELETE FROM password_resets WHERE token_hash IS NULL`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await pool.query(`
    INSERT INTO settings (key, value) VALUES
      ('store_name', 'Casa Só Pimenta'),
      ('store_description', ''),
      ('store_logo', '/site/imgs/logo.png'),
      ('contact_email', 'casasopimenta@gmail.com'),
      ('contact_phone', '(31) 98314-3902'),
      ('contact_address', 'Avenida Augusto de Lima, 744 M4 113, 117 - Centro, Belo Horizonte - MG, 30190-922'),
      ('social_instagram', 'casasopimenta'),
      ('social_facebook', 'casasopimenta'),
      ('payment_methods', 'PIX,Cartão de Crédito'),
      ('pix_key', ''),
      ('pix_key_type', 'CPF'),
      ('pix_recipient_name', ''),
      ('free_shipping_from', ''),
      ('store_hours', 'Seg a Sab: 08h-18h | Dom: 08h-13h'),
      ('pix_discount_percent', '5'),
      ('social_tiktok', 'casa.so.pimenta')
    ON CONFLICT (key) DO NOTHING;
  `);

  await pool.query(`
    UPDATE settings SET value = '/site/imgs/logo.png'
    WHERE key = 'store_logo' AND value LIKE '%logo.jpe%';
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS coupons (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL DEFAULT 'fixed' CHECK (discount_type IN ('fixed', 'percentage')),
      discount_value NUMERIC(10,2) NOT NULL,
      min_order_amount NUMERIC(10,2),
      max_uses INTEGER,
      times_used INTEGER NOT NULL DEFAULT 0,
      expires_at TIMESTAMP,
      is_active SMALLINT NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // formas de pagamento em que o cupom vale (mesmos valores de orders.payment_method).
  // Ao criar a coluna, os cupons que já existem ficam só no Pix; o admin libera o cartão por cupom.
  await pool.query(`
    ALTER TABLE coupons ADD COLUMN IF NOT EXISTS allowed_payment_methods TEXT[] NOT NULL
      DEFAULT ARRAY['pix']::TEXT[]
      CHECK (cardinality(allowed_payment_methods) > 0);
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_id INTEGER REFERENCES coupons(id);
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code TEXT;
  `);

  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_discount NUMERIC(10,2) NOT NULL DEFAULT 0;
  `);

  // Travas contra cobrança duplicada (server/src/controllers/paymentController.js).
  //   payment_lock_*        trava "processando pagamento": uma requisição por vez chega ao Mercado Pago;
  //                         expira sozinha se o processo cair no meio
  //   payment_attempt_key   tentativa no cartão ainda sem resposta definitiva do Mercado Pago
  //   payment_mp_status     último status informado pelo Mercado Pago (in_process = cartão em análise)
  //   pix_*                 o Pix atual do pedido (QR Code, valor e vencimento), devolvido de novo
  //                         enquanto valer; pix_seq muda a cada QR Code novo do mesmo pedido
  //   payment_review*       pagamento recebido que o admin precisa conferir (valor diferente do
  //                         pedido, pagamento duplicado ou em pedido cancelado): id, valor e quando
  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_lock_token TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_lock_until TIMESTAMPTZ;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_attempt_key TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_mp_status TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pix_order_id TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pix_payment_id TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pix_qr_code TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pix_qr_code_base64 TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pix_ticket_url TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pix_amount NUMERIC(10,2);
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pix_expires_at TIMESTAMPTZ;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pix_seq INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_review TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_review_external_id TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_review_amount NUMERIC(10,2);
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_review_at TIMESTAMPTZ;
  `);

  // Pedido cancelado (server/src/services/cancelamentoPedido.js e pixVencido.js).
  //   cancelled_at / cancel_reason   quando e por quê (pix_vencido, pagamento_cancelado,
  //                                  pagamento_estornado, cliente, admin); vazios nos cancelados antes desta versão
  //   coupon_use_returned_at         o uso do cupom já voltou (coupons.times_used - 1): nunca devolve duas vezes
  await pool.query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_use_returned_at TIMESTAMPTZ;
  `);

  // rotina do Pix vencido: acha rápido os pedidos pendentes no Pix pelo vencimento
  try {
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_orders_pix_pendente ON orders(pix_expires_at) WHERE status = 'pending' AND payment_method = 'pix'`);
  } catch (err) {
    console.error('Aviso: erro ao criar índice do Pix vencido:', err.message);
  }

  // consulta de status do pagamento (polling do Pix) acha o pedido pelo id do Mercado Pago
  try {
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_orders_pix_order_id ON orders(pix_order_id) WHERE pix_order_id IS NOT NULL`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_orders_payment_external_id ON orders(payment_external_id) WHERE payment_external_id IS NOT NULL`);
  } catch (err) {
    console.error('Aviso: erro ao criar índices de pagamento:', err.message);
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS login_attempts (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL,
        attempted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_login_attempts_email ON login_attempts(email, attempted_at);
    `);
  } catch (err) {
    console.error('Aviso: tabela login_attempts já existe ou não pôde ser criada:', err.message);
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS integrations (
        provider TEXT PRIMARY KEY,
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        expires_at TIMESTAMP,
        token_type TEXT DEFAULT 'Bearer',
        scopes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
  } catch (err) {
    console.error('Aviso: tabela integrations já existe ou não pôde ser criada:', err.message);
  }

  // e-mail "Pagamento confirmado": marca quando saiu (sai uma vez só, mesmo com avisos repetidos do Mercado Pago)
  try {
    await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_confirmed_email_at TIMESTAMP');
  } catch (err) {
    console.error('Aviso: coluna orders.payment_confirmed_email_at não pôde ser criada:', err.message);
  }

  // compra sem conta: nonce do pedido de visitante (a chave de acesso é derivada dele, utils/acessoPedido.js)
  try {
    await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS guest_access_nonce TEXT');
  } catch (err) {
    console.error('Aviso: coluna orders.guest_access_nonce não pôde ser criada:', err.message);
  }

  // endereços antigos de produtos e kits: /produto/<slug antigo> e /kit/<slug antigo> continuam
  // levando ao item depois que o admin troca o endereço (utils/slugs.js). Sem chave estrangeira:
  // item apagado faz o endereço antigo responder "não encontrado", como qualquer endereço inexistente.
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS slugs_antigos (
        tipo TEXT NOT NULL CHECK (tipo IN ('produto', 'kit')),
        slug TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (tipo, slug)
      );
    `);
  } catch (err) {
    console.error('Aviso: tabela slugs_antigos já existe ou não pôde ser criada:', err.message);
  }

  try {
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_orders_coupon_id ON orders(coupon_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON product_images(product_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_products_is_active ON products(is_active)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_products_is_featured ON products(is_featured)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items(product_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id ON cart_items(cart_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_password_resets_token ON password_resets(token)`);
  } catch (err) {
    console.error('Aviso: Erro ao criar índices:', err.message);
  }
}
