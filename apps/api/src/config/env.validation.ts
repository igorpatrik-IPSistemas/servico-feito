/**
 * Validação das variáveis de ambiente na inicialização.
 * A API não sobe sem as chaves de segurança corretas.
 */
const REQUIRED = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'DATA_ENCRYPTION_KEY', 'DATA_HASH_KEY'] as const;

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const missing = REQUIRED.filter((key) => !config[key] || String(config[key]).trim() === '');
  if (missing.length) {
    throw new Error(`Variáveis de ambiente obrigatórias ausentes: ${missing.join(', ')}. Veja .env.example.`);
  }

  if (String(config.JWT_ACCESS_SECRET).length < 32) {
    throw new Error('JWT_ACCESS_SECRET deve ter pelo menos 32 caracteres. Gere com: npm run keys');
  }

  if (Buffer.from(String(config.DATA_ENCRYPTION_KEY), 'base64').length !== 32) {
    throw new Error('DATA_ENCRYPTION_KEY deve ter 32 bytes em base64. Gere com: npm run keys');
  }

  if (String(config.DATA_HASH_KEY).length < 32) {
    throw new Error('DATA_HASH_KEY deve ter pelo menos 32 caracteres. Gere com: npm run keys');
  }

  if (config.NODE_ENV === 'production' && String(config.JWT_ACCESS_SECRET).startsWith('troque')) {
    throw new Error('Defina um JWT_ACCESS_SECRET real antes de subir em produção.');
  }

  return config;
}
