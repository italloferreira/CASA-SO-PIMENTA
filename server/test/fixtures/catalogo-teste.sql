-- Catálogo de TESTE da Casa Só Pimenta (usado pelos testes automáticos e pelo GitHub Actions).
-- NUNCA rode em produção: APAGA pedidos, carrinhos, produtos, kits e cupons do banco e recria
-- 62 produtos, 5 kits (13 itens) e 3 cupons de teste.
--
-- Pré-requisito: tabelas e categorias criadas pela API (suba a API uma vez com RUN_MIGRATIONS=true).
-- Uso (banco de teste local ou do CI):
--   psql "postgresql://postgres:postgres@localhost:5432/<banco>" -v ON_ERROR_STOP=1 \
--     -c "SET casa.catalogo_teste = 'sim'" -f server/test/fixtures/catalogo-teste.sql
-- Trava de segurança: sem o SET acima, o script para antes de apagar qualquer coisa.
--
-- Imagens: os testes não baixam as imagens, só conferem que são URLs. O padrão aponta para um
-- servidor local de imagens de teste (proporções variadas) em http://localhost:4000/; para outro
-- endereço, acrescente -c "SET casa.catalogo_imagens = 'https://exemplo.com/imagens/'" antes do -f.

BEGIN;

DO $$
DECLARE
  faltando TEXT;
BEGIN
  IF coalesce(current_setting('casa.catalogo_teste', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'Catálogo de teste: este script APAGA pedidos, produtos, kits e cupons. Rode só num banco de teste, com SET casa.catalogo_teste = ''sim'' antes (veja o cabeçalho do arquivo).';
  END IF;
  SELECT string_agg(s, ', ') INTO faltando
    FROM unnest(ARRAY['temperos', 'tira-gostos', 'molhos', 'vinagres', 'conservas', 'azeites', 'farinhas', 'castanhas', 'chas', 'sementes', 'sal', 'graos', 'desidratados', 'mel', 'geleias']) AS s
   WHERE NOT EXISTS (SELECT 1 FROM categories c WHERE c.slug = s);
  IF faltando IS NOT NULL THEN
    RAISE EXCEPTION 'Catálogo de teste: categorias ausentes (%). Suba a API com RUN_MIGRATIONS=true antes.', faltando;
  END IF;
END $$;

DELETE FROM order_items;
DELETE FROM orders;
DELETE FROM cart_items;
DELETE FROM kit_items;
DELETE FROM kits;
DELETE FROM product_images;
DELETE FROM products;
DELETE FROM coupons;

-- produtos: a ordem define os ids (o primeiro ativo e com estoque é o "Açúcar Temperado")
INSERT INTO products (category_id, name, slug, description, ingredients, price, compare_price, stock, image_url, is_active, is_featured, weight)
SELECT c.id, v.nome, v.slug, 'Produto de teste da Casa Só Pimenta.', v.ingredientes, v.preco, v.promo, v.estoque,
       coalesce(nullif(current_setting('casa.catalogo_imagens', true), ''), 'http://localhost:4000/') || v.imagem || '.png',
       1, v.destaque, 0.1
  FROM (VALUES
  (1, 'temperos', 'Açúcar Temperado - Brasileiríssimo', 'acucar-temperado-brasileirissimo-1', 'Sal, açúcar temperado, especiarias', 15, NULL, true, 'retrato', 0),
  (2, 'temperos', 'Vinagrete - Brasileiríssimo', 'vinagrete-brasileirissimo-2', 'Sal, vinagrete, especiarias', 8, NULL, true, 'paisagem', 0),
  (3, 'temperos', 'Lemon Pepper - Brasileiríssimo', 'lemon-pepper-brasileirissimo-3', 'Sal, lemon pepper, especiarias', 11, NULL, true, 'muito-alta', 0),
  (4, 'temperos', 'Chimichurri - Brasileiríssimo', 'chimichurri-brasileirissimo-4', 'Sal, chimichurri, especiarias', 10, NULL, true, 'muito-larga', 0),
  (5, 'temperos', 'Páprica Doce - Brasileiríssimo', 'paprica-doce-brasileirissimo-5', 'Sal, páprica doce, especiarias', 11, NULL, true, 'quadrada', 0),
  (6, 'temperos', 'Páprica Defumada - Brasileiríssimo', 'paprica-defumada-brasileirissimo-6', 'Sal, páprica defumada, especiarias', 15, NULL, true, 'retrato', 0),
  (7, 'temperos', 'Cominho em Pó - Brasileiríssimo', 'cominho-em-po-brasileirissimo-7', 'Sal, cominho em pó, especiarias', 12, NULL, true, 'paisagem', 0),
  (8, 'temperos', 'Orégano - Brasileiríssimo', 'oregano-brasileirissimo-8', 'Sal, orégano, especiarias', 15, NULL, true, 'muito-alta', 0),
  (9, 'temperos', 'Alho Desidratado - Brasileiríssimo', 'alho-desidratado-brasileirissimo-9', 'Sal, alho desidratado, especiarias', 15, NULL, true, 'muito-larga', 0),
  (10, 'temperos', 'Cebola Desidratada - Brasileiríssimo', 'cebola-desidratada-brasileirissimo-10', 'Sal, cebola desidratada, especiarias', 8, NULL, true, 'quadrada', 0),
  (11, 'temperos', 'Tempero Baiano - Brasileiríssimo', 'tempero-baiano-brasileirissimo-11', 'Sal, tempero baiano, especiarias', 13, NULL, true, 'retrato', 0),
  (12, 'temperos', 'Lemon Pepper Picante - Brasileiríssimo', 'lemon-pepper-picante-brasileirissimo-12', 'Sal, lemon pepper picante, especiarias', 10, NULL, true, 'paisagem', 0),
  (13, 'temperos', 'Curry - Brasileiríssimo', 'curry-brasileirissimo-13', 'Sal, curry, especiarias', 13, NULL, true, 'muito-alta', 0),
  (14, 'temperos', 'Açafrão da Terra - Brasileiríssimo', 'acafrao-da-terra-brasileirissimo-14', 'Sal, açafrão da terra, especiarias', 15, NULL, true, 'muito-larga', 0),
  (15, 'temperos', 'Pimenta do Reino - Brasileiríssimo', 'pimenta-do-reino-brasileirissimo-15', 'Sal, pimenta do reino, especiarias', 15, NULL, true, 'quadrada', 0),
  (16, 'temperos', 'Pimenta Calabresa - Brasileiríssimo', 'pimenta-calabresa-brasileirissimo-16', 'Sal, pimenta calabresa, especiarias', 16, NULL, true, 'retrato', 0),
  (17, 'temperos', 'Pimenta Síria - Brasileiríssimo', 'pimenta-siria-brasileirissimo-17', 'Sal, pimenta síria, especiarias', 12, NULL, true, 'paisagem', 0),
  (18, 'temperos', 'Ervas Finas - Brasileiríssimo', 'ervas-finas-brasileirissimo-18', 'Sal, ervas finas, especiarias', 10, NULL, true, 'muito-alta', 0),
  (19, 'temperos', 'Salsa Desidratada - Brasileiríssimo', 'salsa-desidratada-brasileirissimo-19', 'Sal, salsa desidratada, especiarias', 16, NULL, true, 'muito-larga', 0),
  (20, 'temperos', 'Tempero para Churrasco - Brasileiríssimo', 'tempero-para-churrasco-brasileirissimo-20', 'Sal, tempero para churrasco, especiarias', 12, NULL, true, 'quadrada', 0),
  (21, 'temperos', 'Tempero para Frango - Brasileiríssimo', 'tempero-para-frango-brasileirissimo-21', 'Sal, tempero para frango, especiarias', 9, NULL, true, 'retrato', 0),
  (22, 'temperos', 'Tempero para Peixe - Brasileiríssimo', 'tempero-para-peixe-brasileirissimo-22', 'Sal, tempero para peixe, especiarias', 8, NULL, true, 'paisagem', 0),
  (23, 'temperos', 'Noz Moscada - Brasileiríssimo', 'noz-moscada-brasileirissimo-23', 'Sal, noz moscada, especiarias', 10, NULL, true, 'muito-alta', 0),
  (24, 'temperos', 'Canela em Pó - Brasileiríssimo', 'canela-em-po-brasileirissimo-24', 'Sal, canela em pó, especiarias', 11, NULL, true, 'muito-larga', 0),
  (25, 'temperos', 'Cravo da Índia - Brasileiríssimo', 'cravo-da-india-brasileirissimo-25', 'Sal, cravo da índia, especiarias', 13, NULL, true, 'quadrada', 0),
  (26, 'temperos', 'Louro em Folhas - Brasileiríssimo', 'louro-em-folhas-brasileirissimo-26', 'Sal, louro em folhas, especiarias', 14, NULL, true, 'retrato', 0),
  (27, 'temperos', 'Tempero Sírio - Brasileiríssimo', 'tempero-sirio-brasileirissimo-27', 'Sal, tempero sírio, especiarias', 12, NULL, true, 'paisagem', 0),
  (28, 'temperos', 'Zaatar - Brasileiríssimo', 'zaatar-brasileirissimo-28', 'Sal, zaatar, especiarias', 14, NULL, true, 'muito-alta', 0),
  (29, 'tira-gostos', 'Amendoim Doce Açucarado', 'amendoim-doce-acucarado-29', NULL, 12.9, NULL, true, 'muito-larga', 0),
  (30, 'molhos', 'Molho de Pimenta Biquinho 150ml - Fogo Mineiro', 'molho-de-pimenta-biquinho-150ml-fogo-mineiro-30', 'Pimenta biquinho, vinagre, sal', 18.9, NULL, true, 'retrato', 1),
  (31, 'molhos', 'Molho de Pimenta Malagueta 150ml - Fogo Mineiro', 'molho-de-pimenta-malagueta-150ml-fogo-mineiro-31', NULL, 17.9, 15.9, true, 'muito-alta', 0),
  (32, 'molhos', 'Molho Mostarda e Mel 200ml - Nativa Alimentos', 'molho-mostarda-e-mel-200ml-nativa-alimentos-32', NULL, 21.5, NULL, true, 'quadrada', 0),
  (33, 'molhos', 'Mostarda Escura 200ml - Nativa Alimentos', 'mostarda-escura-200ml-nativa-alimentos-33', NULL, 19.9, NULL, false, 'muito-alta', 0),
  (34, 'vinagres', 'Vinagre de Maçã 500ml - Maria da Fé', 'vinagre-de-maca-500ml-maria-da-fe-34', NULL, 14.9, NULL, true, 'muito-larga', 0),
  (35, 'conservas', 'Pimenta Biquinho em Conserva 300g - Fogo Mineiro', 'pimenta-biquinho-em-conserva-300g-fogo-mineiro-35', NULL, 24.9, NULL, true, 'paisagem', 0),
  (36, 'azeites', 'Azeite Extra Virgem 500ml - Maria da Fé', 'azeite-extra-virgem-500ml-maria-da-fe-36', NULL, 89.9, 79.9, true, 'muito-alta', 0),
  (37, 'farinhas', 'Farinha de Mandioca', 'farinha-de-mandioca-37', NULL, 10, NULL, true, 'paisagem', 0),
  (38, 'farinhas', 'Farinha de Amêndoas', 'farinha-de-amendoas-38', NULL, 10, NULL, true, 'muito-alta', 0),
  (39, 'farinhas', 'Farinha de Coco', 'farinha-de-coco-39', NULL, 6, NULL, true, 'muito-larga', 0),
  (40, 'farinhas', 'Farinha de Aveia', 'farinha-de-aveia-40', NULL, 7, NULL, true, 'quadrada', 0),
  (41, 'castanhas', 'Castanha do Pará', 'castanha-do-para-41', NULL, 7, NULL, true, 'retrato', 0),
  (42, 'castanhas', 'Castanha de Caju', 'castanha-de-caju-42', NULL, 7, NULL, true, 'paisagem', 0),
  (43, 'castanhas', 'Castanha de Caju Torrada', 'castanha-de-caju-torrada-43', NULL, 15, NULL, true, 'muito-alta', 0),
  (44, 'castanhas', 'Mix de Castanhas', 'mix-de-castanhas-44', NULL, 7, NULL, true, 'muito-larga', 0),
  (45, 'chas', 'Chá de Camomila', 'cha-de-camomila-45', NULL, 6, NULL, true, 'quadrada', 0),
  (46, 'chas', 'Chá Verde', 'cha-verde-46', NULL, 15, NULL, true, 'retrato', 0),
  (47, 'chas', 'Chá de Hibisco', 'cha-de-hibisco-47', NULL, 20, NULL, true, 'paisagem', 0),
  (48, 'chas', 'Chá Mate', 'cha-mate-48', NULL, 14, NULL, true, 'muito-alta', 0),
  (49, 'sementes', 'Semente de Chia', 'semente-de-chia-49', NULL, 6, NULL, true, 'muito-larga', 0),
  (50, 'sementes', 'Semente de Linhaça', 'semente-de-linhaca-50', NULL, 9, NULL, true, 'quadrada', 0),
  (51, 'sementes', 'Semente de Girassol', 'semente-de-girassol-51', NULL, 10, NULL, true, 'retrato', 0),
  (52, 'sal', 'Sal Rosa do Himalaia', 'sal-rosa-do-himalaia-52', NULL, 11, NULL, true, 'paisagem', 0),
  (53, 'sal', 'Sal Grosso para Churrasco', 'sal-grosso-para-churrasco-53', NULL, 16, NULL, true, 'muito-alta', 0),
  (54, 'sal', 'Sal de Parrilla', 'sal-de-parrilla-54', NULL, 6, NULL, true, 'muito-larga', 0),
  (55, 'graos', 'Grão de Bico', 'grao-de-bico-55', NULL, 18, NULL, true, 'quadrada', 0),
  (56, 'graos', 'Lentilha', 'lentilha-56', NULL, 14, NULL, true, 'retrato', 0),
  (57, 'graos', 'Quinoa em Grãos', 'quinoa-em-graos-57', NULL, 6, NULL, true, 'paisagem', 0),
  (58, 'desidratados', 'Banana Desidratada', 'banana-desidratada-58', NULL, 9, NULL, true, 'muito-alta', 0),
  (59, 'desidratados', 'Damasco Desidratado', 'damasco-desidratado-59', NULL, 10, NULL, true, 'muito-larga', 0),
  (60, 'desidratados', 'Uva Passa', 'uva-passa-60', NULL, 15, NULL, true, 'quadrada', 0),
  (61, 'mel', 'Mel Silvestre 500g - Maria da Fé', 'mel-silvestre-500g-maria-da-fe-61', NULL, 39.9, NULL, true, 'retrato', 0),
  (62, 'geleias', 'Geleia de Pimenta 250g - Fogo Mineiro', 'geleia-de-pimenta-250g-fogo-mineiro-62', NULL, 22.9, NULL, true, 'paisagem', 0)
  ) AS v(ordem, categoria, nome, slug, ingredientes, preco, promo, estoque, imagem, destaque)
  JOIN categories c ON c.slug = v.categoria
 ORDER BY v.ordem;

INSERT INTO kits (name, slug, description, price, stock, image_url, is_active, is_featured)
SELECT v.nome, v.slug, 'Kit de teste com seleção especial de temperos.', v.preco, v.estoque,
       coalesce(nullif(current_setting('casa.catalogo_imagens', true), ''), 'http://localhost:4000/') || v.imagem || '.png',
       1, v.destaque
  FROM (VALUES
  (1, 'Kit Churrasco Completo', 'kit-churrasco-completo', 59.9, true, 'paisagem', 1),
  (2, 'Kit Temperos do Dia a Dia', 'kit-temperos-do-dia-a-dia', 49.9, true, 'retrato', 1),
  (3, 'Kit Pimentas Mineiras', 'kit-pimentas-mineiras', 69.9, true, 'muito-alta', 0),
  (4, 'Kit Especiarias Doces', 'kit-especiarias-doces', 39.9, true, 'muito-larga', 0),
  (5, 'Kit Presente Esgotado', 'kit-presente-esgotado', 99.9, false, 'quadrada', 0)
  ) AS v(ordem, nome, slug, preco, estoque, imagem, destaque)
 ORDER BY v.ordem;

INSERT INTO kit_items (kit_id, custom_name, quantity, unit, position)
SELECT k.id, v.nome, v.quantidade, v.unidade, v.posicao
  FROM (VALUES
  (1, 'kit-churrasco-completo', 'Tempero para Churrasco', 100, 'g', 0),
  (1, 'kit-churrasco-completo', 'Chimichurri', 100, 'g', 1),
  (1, 'kit-churrasco-completo', 'Sal de Parrilla', 100, 'g', 2),
  (2, 'kit-temperos-do-dia-a-dia', 'Alho Desidratado', 100, 'g', 0),
  (2, 'kit-temperos-do-dia-a-dia', 'Cebola Desidratada', 100, 'g', 1),
  (2, 'kit-temperos-do-dia-a-dia', 'Orégano', 100, 'g', 2),
  (2, 'kit-temperos-do-dia-a-dia', 'Páprica Doce', 100, 'g', 3),
  (3, 'kit-pimentas-mineiras', 'Pimenta Biquinho', 100, 'g', 0),
  (3, 'kit-pimentas-mineiras', 'Pimenta Calabresa', 100, 'g', 1),
  (4, 'kit-especiarias-doces', 'Canela em Pó', 100, 'g', 0),
  (4, 'kit-especiarias-doces', 'Cravo da Índia', 100, 'g', 1),
  (4, 'kit-especiarias-doces', 'Noz Moscada', 100, 'g', 2),
  (5, 'kit-presente-esgotado', 'Azeite', 1, 'un', 0)
  ) AS v(ordem, kit, nome, quantidade, unidade, posicao)
  JOIN kits k ON k.slug = v.kit
 ORDER BY v.ordem, v.posicao;

INSERT INTO coupons (code, discount_type, discount_value, min_order_amount, max_uses, is_active) VALUES
  ('PIX10', 'percentage', 10, NULL, NULL, 1),
  ('DESC5', 'fixed', 5, 30, 100, 1),
  ('INATIVO', 'fixed', 5, NULL, NULL, 0);

-- confere antes de gravar: nada some em silêncio (ex.: categoria renomeada)
DO $$
BEGIN
  IF (SELECT count(*) FROM products) <> 62 OR (SELECT count(*) FROM kits) <> 5
     OR (SELECT count(*) FROM kit_items) <> 13 OR (SELECT count(*) FROM coupons) <> 3 THEN
    RAISE EXCEPTION 'Catálogo de teste incompleto: confira categorias e colunas.';
  END IF;
END $$;

COMMIT;

SELECT (SELECT count(*) FROM products) AS produtos, (SELECT count(*) FROM kits) AS kits, (SELECT count(*) FROM coupons) AS cupons;
