/**
 * Teto de segurança do multer (20 MB). O limite real, configurável em UPLOAD_MAX_MB,
 * é aplicado pelo StorageService com mensagem amigável.
 */
export const UPLOAD_LIMIT = 20 * 1024 * 1024;
