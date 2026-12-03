import {
  BadRequestException,
  Global,
  Injectable,
  InternalServerErrorException,
  Logger,
  Module,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';

export interface StoredFile {
  key: string;
  url: string;
}

export type UploadFolder = 'avatars' | 'covers' | 'portfolio';

/** Arquivo recebido pelo multer (memoryStorage). */
export interface IncomingFile {
  buffer: Buffer;
  size: number;
  mimetype: string;
  originalname: string;
}

const IMAGE_SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/png',
    ext: 'png',
    test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    test: (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  },
];

export const LOCAL_UPLOADS_DIR = join(process.cwd(), 'uploads');

/**
 * Armazenamento de imagens.
 * - local: grava em ./uploads e a API serve em /uploads (desenvolvimento).
 * - supabase: Supabase Storage via API REST, com a chave service_role (produção).
 * O tipo do arquivo é conferido pelos bytes iniciais, não pela extensão informada.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly driver: 'local' | 'supabase';
  private readonly maxBytes: number;
  private readonly publicApiUrl: string;
  private readonly supabaseUrl?: string;
  private readonly supabaseKey?: string;
  private readonly bucket: string;

  constructor(config: ConfigService) {
    this.driver = config.get<string>('STORAGE_DRIVER') === 'supabase' ? 'supabase' : 'local';
    this.maxBytes = Number(config.get('UPLOAD_MAX_MB') ?? 5) * 1024 * 1024;
    this.publicApiUrl = (config.get<string>('PUBLIC_API_URL') ?? 'http://localhost:3333').replace(/\/$/, '');
    this.supabaseUrl = config.get<string>('SUPABASE_URL')?.replace(/\/$/, '');
    this.supabaseKey = config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    this.bucket = config.get<string>('SUPABASE_BUCKET') ?? 'servico-feito';
    if (this.driver === 'supabase' && (!this.supabaseUrl || !this.supabaseKey)) {
      throw new Error('STORAGE_DRIVER=supabase exige SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.');
    }
  }

  get isLocal() {
    return this.driver === 'local';
  }

  get maxSizeBytes() {
    return this.maxBytes;
  }

  async saveImage(file: IncomingFile | undefined, folder: UploadFolder, ownerId: string): Promise<StoredFile> {
    if (!file?.buffer?.length) throw new BadRequestException('Envie uma imagem no campo "file".');
    if (file.size > this.maxBytes) {
      throw new PayloadTooLargeException(`A imagem deve ter no máximo ${Math.round(this.maxBytes / 1048576)} MB.`);
    }
    const type = IMAGE_SIGNATURES.find((s) => s.test(file.buffer));
    if (!type) throw new BadRequestException('Formato não suportado. Envie JPG, PNG ou WEBP.');

    const key = `${folder}/${ownerId}/${randomUUID()}.${type.ext}`;
    if (this.driver === 'local') {
      const path = join(LOCAL_UPLOADS_DIR, key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.buffer);
      return { key, url: `${this.publicApiUrl}/uploads/${key}` };
    }

    const res = await fetch(`${this.supabaseUrl}/storage/v1/object/${this.bucket}/${key}`, {
      method: 'POST',
      headers: {
        ...this.authHeaders(),
        'Content-Type': type.mime,
        'Cache-Control': 'max-age=31536000',
        'x-upsert': 'false',
      },
      body: new Uint8Array(file.buffer),
    });
    if (!res.ok) {
      this.logger.error(`Falha no upload ao Supabase (${res.status}) no bucket "${this.bucket}": ${(await res.text()).slice(0, 300)}`);
      throw new InternalServerErrorException('Não foi possível salvar a imagem. Tente novamente.');
    }
    return { key, url: `${this.supabaseUrl}/storage/v1/object/public/${this.bucket}/${key}` };
  }

  /** Remove um arquivo. Falhas são só registradas (não devem impedir a operação principal). */
  async remove(key: string | null | undefined): Promise<void> {
    if (!key) return;
    try {
      if (this.driver === 'local') {
        const path = normalize(join(LOCAL_UPLOADS_DIR, key));
        if (!path.startsWith(LOCAL_UPLOADS_DIR)) return;
        await unlink(path);
        return;
      }
      const res = await fetch(`${this.supabaseUrl}/storage/v1/object/${this.bucket}`, {
        method: 'DELETE',
        headers: { ...this.authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [key] }),
      });
      if (!res.ok) this.logger.warn(`Falha ao remover ${key} (${res.status})`);
    } catch (error) {
      this.logger.warn(`Falha ao remover ${key}: ${(error as Error).message}`);
    }
  }

  /**
   * Chave antiga (service_role, JWT "eyJ...") vai nos dois cabeçalhos.
   * Chave nova (sb_secret_...) vai só em "apikey": ela não é um JWT e o Supabase
   * recusa se for enviada como Bearer.
   */
  private authHeaders(): Record<string, string> {
    const key = this.supabaseKey!.trim();
    return key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
  }

  /** Recupera a chave a partir de uma URL gerada por este serviço (para apagar a foto antiga). */
  keyFromUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    const prefixes = [
      `${this.publicApiUrl}/uploads/`,
      this.supabaseUrl ? `${this.supabaseUrl}/storage/v1/object/public/${this.bucket}/` : null,
    ].filter(Boolean) as string[];
    const prefix = prefixes.find((p) => url.startsWith(p));
    return prefix ? url.slice(prefix.length) : null;
  }
}

@Global()
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
