import { Global, Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decryptValue, encryptValue, hmacValue, randomToken, sha256 } from './crypto.util';

@Injectable()
export class CryptoService {
  private readonly encryptionKey: string;
  private readonly hashKey: string;

  constructor(config: ConfigService) {
    this.encryptionKey = config.getOrThrow<string>('DATA_ENCRYPTION_KEY');
    this.hashKey = config.getOrThrow<string>('DATA_HASH_KEY');
  }

  encrypt(plain: string): string {
    return encryptValue(plain, this.encryptionKey);
  }

  decrypt(payload: string): string {
    return decryptValue(payload, this.encryptionKey);
  }

  /** Índice cego (HMAC) para unicidade de dados sensíveis, como CPF. */
  blindIndex(value: string): string {
    return hmacValue(value, this.hashKey);
  }

  hashToken(token: string): string {
    return sha256(token);
  }

  randomToken(bytes?: number): string {
    return randomToken(bytes);
  }
}

@Global()
@Module({
  providers: [CryptoService],
  exports: [CryptoService],
})
export class CryptoModule {}
