-- =============================================================================
-- Serviço Feito — restrições e índices complementares
-- O Prisma não declara CHECK constraints nem índices GIN/trigram no schema.
-- Este script é idempotente: rode após cada `prisma migrate deploy`
-- (npm run db:constraints — já incluído em npm run db:deploy).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Avaliação: nota de 1 a 5
ALTER TABLE reviews DROP CONSTRAINT IF EXISTS reviews_rating_range;
ALTER TABLE reviews ADD CONSTRAINT reviews_rating_range CHECK (rating BETWEEN 1 AND 5);

-- Preço positivo quando informado; "sob consulta" não tem preço
ALTER TABLE professional_services DROP CONSTRAINT IF EXISTS professional_services_price_check;
ALTER TABLE professional_services ADD CONSTRAINT professional_services_price_check
  CHECK (
    ("priceType" = 'ON_QUOTE' AND "priceCents" IS NULL)
    OR ("priceType" <> 'ON_QUOTE' AND "priceCents" IS NOT NULL AND "priceCents" > 0)
  );

-- Disponibilidade: dia da semana válido e horário inicial antes do final
ALTER TABLE availability_slots DROP CONSTRAINT IF EXISTS availability_slots_weekday_check;
ALTER TABLE availability_slots ADD CONSTRAINT availability_slots_weekday_check CHECK (weekday BETWEEN 0 AND 6);
ALTER TABLE availability_slots DROP CONSTRAINT IF EXISTS availability_slots_time_check;
ALTER TABLE availability_slots ADD CONSTRAINT availability_slots_time_check
  CHECK ("startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     AND "endTime"   ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     AND "startTime" < "endTime");

-- Média de avaliações entre 0 e 5
ALTER TABLE professionals DROP CONSTRAINT IF EXISTS professionals_rating_check;
ALTER TABLE professionals ADD CONSTRAINT professionals_rating_check
  CHECK ("ratingAvg" BETWEEN 0 AND 5 AND "ratingCount" >= 0);

-- CEP com 8 dígitos
ALTER TABLE addresses DROP CONSTRAINT IF EXISTS addresses_cep_check;
ALTER TABLE addresses ADD CONSTRAINT addresses_cep_check CHECK (cep ~ '^[0-9]{8}$');

-- Uma conversa "geral" (sem contratação) por par cliente/profissional
CREATE UNIQUE INDEX IF NOT EXISTS conversations_pair_without_booking_uq
  ON conversations ("customerId", "professionalId") WHERE "bookingId" IS NULL;

-- No máximo um endereço padrão ativo por usuário
CREATE UNIQUE INDEX IF NOT EXISTS addresses_one_default_per_user_uq
  ON addresses ("userId") WHERE "isDefault" = true AND "deletedAt" IS NULL;

-- Busca por nome do profissional, profissão e bairro (tolerante a erros de digitação)
CREATE INDEX IF NOT EXISTS users_name_trgm_idx ON users USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS professionals_profession_trgm_idx ON professionals USING gin (profession gin_trgm_ops);
CREATE INDEX IF NOT EXISTS professional_services_title_trgm_idx ON professional_services USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS addresses_neighborhood_trgm_idx ON addresses USING gin (neighborhood gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- Assinatura dos profissionais (Asaas)
-- -----------------------------------------------------------------------------

-- O Asaas não aceita cobranças abaixo de R$ 5,00. A exceção é o plano de teste grátis (preço 0 + dias de teste).
ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_price_check;
ALTER TABLE subscription_plans ADD CONSTRAINT subscription_plans_price_check
  CHECK ("priceCents" >= 500 OR ("priceCents" = 0 AND "trialDays" BETWEEN 1 AND 365));

-- Planos iniciais (só são criados se a tabela estiver vazia; depois edite os valores à vontade)
INSERT INTO subscription_plans (name, description, "priceCents", cycle, "isActive", "sortOrder", "updatedAt")
SELECT v.name, v.description, v.price, v.cycle::"BillingCycle", true, v.sort, now()
FROM (VALUES
  ('Mensal',     'Perfil visível nas buscas e recebimento de pedidos.',  2990, 'MONTHLY',   1),
  ('Trimestral', 'O mesmo benefício, pagando a cada 3 meses.',           7990, 'QUARTERLY', 2),
  ('Anual',      'Equivale a 2 meses grátis.',                          29900, 'YEARLY',    3)
) AS v(name, description, price, cycle, sort)
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans);

-- Teste grátis de 30 dias (criado uma vez; para desligar, marque "isActive" = false)
INSERT INTO subscription_plans (name, description, "priceCents", cycle, "trialDays", "isActive", "sortOrder", "updatedAt")
SELECT 'Teste grátis', 'Experimente por 30 dias sem pagar nada. Pode ser usado uma vez.', 0, 'MONTHLY'::"BillingCycle", 30, true, 0, now()
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans WHERE "priceCents" = 0);
