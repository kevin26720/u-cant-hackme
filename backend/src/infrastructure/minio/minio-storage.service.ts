import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'minio';

type StoredFile = { originalname: string; mimetype: string; size: number; buffer: Buffer };

@Injectable()
export class MinioStorageService implements OnModuleInit {
  private readonly client: Client;
  readonly bucket: string;

  constructor(private readonly config: ConfigService) {
    this.bucket = config.get<string>('MINIO_BUCKET') || 'ctf-challenges';
    this.client = new Client({
      endPoint: config.get<string>('MINIO_ENDPOINT') || 'minio',
      port: Number(config.get<string>('MINIO_PORT') || 9000),
      useSSL: config.get<string>('MINIO_USE_SSL') === 'true',
      accessKey: config.get<string>('MINIO_ROOT_USER') || 'ctf_minio',
      secretKey: config.get<string>('MINIO_ROOT_PASSWORD') || 'ctf_minio_change_me',
    });
  }

  async onModuleInit() {
    const exists = await this.client.bucketExists(this.bucket);
    if (!exists) await this.client.makeBucket(this.bucket);
  }

  async putChallenge(prefix: string, files: StoredFile[]) {
    const manifest: Array<{ name: string; size: number; content_type: string }> = [];
    for (const file of files) {
      const name = file.originalname.replace(/\\/g, '/');
      await this.client.putObject(this.bucket, `${prefix}/${name}`, file.buffer, file.size, {
        'Content-Type': file.mimetype || 'application/octet-stream',
      });
      manifest.push({ name, size: file.size, content_type: file.mimetype || 'application/octet-stream' });
    }
    return manifest;
  }

  async getObject(prefix: string, name: string): Promise<Buffer> {
    const stream = await this.client.getObject(this.bucket, `${prefix}/${name}`);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return Buffer.concat(chunks);
  }
}
