import { BadRequestException, Injectable, Logger, NotFoundException, RequestTimeoutException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as amqp from 'amqplib';
import { randomUUID } from 'crypto';
import { inflateRawSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { TemplateReview } from '../../domain/entities/template-review.entity';
import { LabsService } from '../labs/labs.service';
import { FlagsService } from '../flags/flags.service';
import { ReviewTemplateDto } from './dto/review-template.dto';
import { MinioStorageService } from '../../infrastructure/minio/minio-storage.service';

const REQUEST_QUEUE = 'review_requests';
const EVENTS_EXCHANGE = 'review_events';
const TIMEOUT_MS = 180_000;
type ChallengeFile = { originalname: string; mimetype: string; size: number; buffer: Buffer };
type Verdict = { verdict: 'valid' | 'invalid' | 'insecure'; score: number; findings: unknown[] };

@Injectable()
export class ReviewService {
  private readonly logger = new Logger(ReviewService.name);
  constructor(
    private readonly config: ConfigService,
    private readonly labsService: LabsService,
    private readonly flagsService: FlagsService,
    private readonly minio: MinioStorageService,
    @InjectRepository(TemplateReview) private readonly repo: Repository<TemplateReview>,
  ) {}

  async submit(dto: ReviewTemplateDto, files: ChallengeFile[]) {
    files = this.expandArchives(files);
    this.validateFiles(files, dto.delivery_mode !== 'download');
    const jobId = randomUUID();
    const review = await this.repo.save(this.repo.create({
      job_id: jobId, filename: `${this.slug(dto.name)}.bundle.json`,
      template_id: null, status: 'queued', stage: 'queued', progress: 5,
      message: 'Archivos recibidos; esperando al worker', error: null,
      verdict: null, score: 0, findings: [],
    }));
    void this.process(jobId, dto, files).catch(async (error) => {
      const message = error instanceof Error ? error.message : 'Error desconocido';
      this.logger.error(`Review ${jobId} failed: ${message}`);
      await this.update(jobId, { status: 'failed', stage: 'failed', progress: 100, message: 'La revisión no pudo completarse', error: message });
    });
    return { jobId, review };
  }

  async inferMetadata(files: ChallengeFile[]) {
    files = this.expandArchives(files);
    this.validateFiles(files, false);
    const jobId = randomUUID();
    return this.requestMetadata(jobId, files);
  }

  async getStatus(jobId: string) {
    const row = await this.repo.findOne({ where: { job_id: jobId } });
    if (!row) throw new NotFoundException('Trabajo de revisión no encontrado');
    return row;
  }

  private async process(jobId: string, dto: ReviewTemplateDto, files: ChallengeFile[]) {
    const verdict = await this.requestVerdict(jobId, dto, files, async (data) => {
      await this.update(jobId, {
        status: 'running', stage: String(data.stage || 'analyzing'),
        progress: Number(data.progress || 10), message: String(data.message || 'Revisión en curso'),
      });
    });
    if (verdict.verdict !== 'valid') {
      await this.update(jobId, { status: 'completed', stage: 'completed', progress: 100,
        message: 'El reto no fue publicado', verdict: verdict.verdict,
        score: verdict.score, findings: verdict.findings });
      return;
    }
    await this.update(jobId, { status: 'running', stage: 'publishing', progress: 95, message: 'Publicando archivos y creando el reto' });
    const context = `reviewed-${this.slug(dto.name)}-${jobId.slice(0, 8)}`;
    const { flag, points, ...metadata } = dto;
    let publication: Record<string, unknown>;
    if (dto.delivery_mode === 'download') {
      const prefix = `challenges/${context}`;
      const manifest = await this.minio.putChallenge(prefix, files);
      publication = {
        ...metadata, docker_image: 'static-artifact', docker_context: null,
        delivery_mode: 'download', artifact_prefix: prefix, artifact_manifest: manifest,
        generated_by: 'review',
      };
    } else {
      await this.saveFiles(context, files);
      publication = {
        ...metadata, docker_image: context, docker_context: context,
        delivery_mode: 'container', generated_by: 'review',
      };
    }
    const template = await this.labsService.createTemplate(publication as any);
    await this.flagsService.createFlag(template.id, flag, points);
    await this.update(jobId, { status: 'completed', stage: 'completed', progress: 100,
      message: 'Reto aprobado y publicado para los usuarios', verdict: verdict.verdict,
      score: verdict.score, findings: verdict.findings, template_id: template.id });
  }

  private artifact(dto: ReviewTemplateDto, files: ChallengeFile[]) {
    return {
      domain: dto.category || 'web', delivery_mode: dto.delivery_mode || 'container', name: dto.name, description: dto.description || '',
      port: parseInt((dto.ports || '80').split(',')[0], 10) || 80,
      docker_image: dto.docker_image, difficulty: dto.difficulty,
      max_time_minutes: dto.max_time_minutes,
      files: this.fileArtifact(files),
    };
  }

  private fileArtifact(files: ChallengeFile[]) {
    let included = 0;
    return files.map((file) => {
      const binary = file.buffer.includes(0);
      let content: string | undefined;
      if (!binary && included < 2 * 1024 * 1024) {
        const chunk = file.buffer.subarray(0, 2 * 1024 * 1024 - included);
        content = chunk.toString('utf8'); included += chunk.length;
      }
      return { path: this.safePath(file.originalname), mime_type: file.mimetype, size: file.size, binary, content };
    });
  }

  private async requestMetadata(jobId: string, files: ChallengeFile[]) {
    const connection = await amqp.connect(this.config.get<string>('RABBITMQ_URL') || 'amqp://ctf_review:ctf_review_local@rabbitmq:5672/');
    const channel = await connection.createChannel();
    try {
      await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      const { queue } = await channel.assertQueue('', { exclusive: true, autoDelete: true });
      await channel.bindQueue(queue, EVENTS_EXCHANGE, `job.${jobId}`);
      await channel.assertQueue(REQUEST_QUEUE, { durable: true });
      return await new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new RequestTimeoutException('El autocompletado no respondió a tiempo')), TIMEOUT_MS);
        channel.consume(queue, (msg) => {
          if (!msg) return;
          try {
            const payload = JSON.parse(msg.content.toString());
            if (payload.event === 'metadata') { clearTimeout(timer); resolve(payload.data || {}); }
            if (payload.event === 'error') { clearTimeout(timer); reject(new Error(payload.data?.message || 'Error del worker')); }
          } catch (error) { clearTimeout(timer); reject(error); }
        }, { noAck: true }).catch(reject);
        channel.sendToQueue(REQUEST_QUEUE, Buffer.from(JSON.stringify({
          kind: 'metadata', job_id: jobId,
          filename: 'metadata.bundle.json',
          inline_content: JSON.stringify({ files: this.fileArtifact(files) }, null, 2),
        })), { persistent: true });
      });
    } finally {
      await channel.close().catch(() => undefined);
      await connection.close().catch(() => undefined);
    }
  }

  private async requestVerdict(jobId: string, dto: ReviewTemplateDto, files: ChallengeFile[], onProgress: (data: Record<string, unknown>) => Promise<void>): Promise<Verdict> {
    const connection = await amqp.connect(this.config.get<string>('RABBITMQ_URL') || 'amqp://ctf_review:ctf_review_local@rabbitmq:5672/');
    const channel = await connection.createChannel();
    try {
      await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      const { queue } = await channel.assertQueue('', { exclusive: true, autoDelete: true });
      await channel.bindQueue(queue, EVENTS_EXCHANGE, `job.${jobId}`);
      await channel.assertQueue(REQUEST_QUEUE, { durable: true });
      return await new Promise<Verdict>((resolve, reject) => {
        const timer = setTimeout(() => reject(new RequestTimeoutException('El worker no respondió a tiempo')), TIMEOUT_MS);
        channel.consume(queue, (msg) => {
          if (!msg) return;
          try {
            const payload = JSON.parse(msg.content.toString());
            if (payload.event === 'progress') void onProgress(payload.data || {});
            if (payload.event === 'verdict') { clearTimeout(timer); resolve(payload.data); }
            if (payload.event === 'error') { clearTimeout(timer); reject(new Error(payload.data?.message || 'Error del worker')); }
          } catch (error) { clearTimeout(timer); reject(error); }
        }, { noAck: true }).catch(reject);
        channel.sendToQueue(REQUEST_QUEUE, Buffer.from(JSON.stringify({
          job_id: jobId, filename: `${this.slug(dto.name)}.bundle.json`,
          inline_content: JSON.stringify(this.artifact(dto, files), null, 2),
        })), { persistent: true });
      });
    } finally {
      await channel.close().catch(() => undefined);
      await connection.close().catch(() => undefined);
    }
  }

  private expandArchives(files: ChallengeFile[]) {
    const result: ChallengeFile[] = [];
    for (const file of files) {
      const isZip = file.originalname.toLowerCase().endsWith('.zip') ||
        ['application/zip', 'application/x-zip-compressed'].includes(file.mimetype);
      if (isZip) result.push(...this.extractZip(file));
      else result.push(file);
    }
    if (result.length > 200) throw new BadRequestException('El paquete descomprimido supera 200 archivos');
    return result;
  }

  private extractZip(archive: ChallengeFile): ChallengeFile[] {
    const data = archive.buffer;
    if (data.length < 22) throw new BadRequestException(`ZIP inválido: ${archive.originalname}`);
    let eocd = -1;
    const minimum = Math.max(0, data.length - 65_557);
    for (let offset = data.length - 22; offset >= minimum; offset -= 1) {
      if (data.readUInt32LE(offset) === 0x06054b50) { eocd = offset; break; }
    }
    if (eocd < 0) throw new BadRequestException(`ZIP inválido: ${archive.originalname}`);

    const count = data.readUInt16LE(eocd + 10);
    let cursor = data.readUInt32LE(eocd + 16);
    if (count > 200) throw new BadRequestException('El ZIP supera 200 archivos');

    const extracted: ChallengeFile[] = [];
    let total = 0;
    for (let index = 0; index < count; index += 1) {
      if (cursor + 46 > data.length || data.readUInt32LE(cursor) !== 0x02014b50) {
        throw new BadRequestException('Directorio central del ZIP inválido');
      }
      const flags = data.readUInt16LE(cursor + 8);
      const method = data.readUInt16LE(cursor + 10);
      const compressedSize = data.readUInt32LE(cursor + 20);
      const uncompressedSize = data.readUInt32LE(cursor + 24);
      const nameLength = data.readUInt16LE(cursor + 28);
      const extraLength = data.readUInt16LE(cursor + 30);
      const commentLength = data.readUInt16LE(cursor + 32);
      const localOffset = data.readUInt32LE(cursor + 42);
      const rawName = data.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
      cursor += 46 + nameLength + extraLength + commentLength;

      if (!rawName || rawName.endsWith('/')) continue;
      if (flags & 0x1) throw new BadRequestException('No se admiten ZIP cifrados');
      if (![0, 8].includes(method)) throw new BadRequestException(`Compresión ZIP no soportada en ${rawName}`);
      const safeName = this.safePath(rawName);
      total += uncompressedSize;
      if (total > 20 * 1024 * 1024) throw new BadRequestException('El ZIP descomprimido supera 20 MB');
      if (localOffset + 30 > data.length || data.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new BadRequestException(`Entrada ZIP inválida: ${safeName}`);
      }
      const localNameLength = data.readUInt16LE(localOffset + 26);
      const localExtraLength = data.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const end = start + compressedSize;
      if (end > data.length) throw new BadRequestException(`Entrada ZIP truncada: ${safeName}`);
      const compressed = data.subarray(start, end);
      const buffer = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: 20 * 1024 * 1024 });
      if (buffer.length !== uncompressedSize) throw new BadRequestException(`Tamaño ZIP inválido: ${safeName}`);
      extracted.push({ originalname: safeName, mimetype: 'application/octet-stream', size: buffer.length, buffer });
    }

    if (!extracted.length) throw new BadRequestException('El ZIP no contiene archivos');
    const segments = extracted.map((file) => file.originalname.split('/'));
    const commonRoot = segments.every((parts) => parts.length > 1 && parts[0] === segments[0][0])
      ? segments[0][0] : null;
    if (commonRoot) {
      extracted.forEach((file) => { file.originalname = file.originalname.slice(commonRoot.length + 1); });
    }
    return extracted;
  }

  private validateFiles(files: ChallengeFile[], requireDocker = true) {
    if (!files?.length) throw new BadRequestException('Debes adjuntar los archivos del reto');
    if (files.reduce((n, f) => n + f.size, 0) > 20 * 1024 * 1024) throw new BadRequestException('El paquete supera 20 MB');
    if (requireDocker && !files.some((f) => path.basename(f.originalname).toLowerCase() === 'dockerfile')) throw new BadRequestException('Los retos desplegables en contenedor deben incluir un Dockerfile');
    files.forEach((f) => this.safePath(f.originalname));
  }

  private async saveFiles(context: string, files: ChallengeFile[]) {
    const labs = path.resolve(this.config.get<string>('LABS_PATH') || '/labs');
    const root = path.resolve(labs, context);
    if (!root.startsWith(`${labs}${path.sep}`)) throw new BadRequestException('Contexto inválido');
    await mkdir(root, { recursive: false });
    for (const file of files) {
      const target = path.resolve(root, this.safePath(file.originalname));
      if (!target.startsWith(`${root}${path.sep}`)) throw new BadRequestException('Ruta inválida');
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.buffer);
    }
  }

  private safePath(value: string) {
    const parts = value.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
    if (!parts.length || parts.some((p) => p === '..')) throw new BadRequestException(`Ruta inválida: ${value}`);
    return parts.join('/');
  }
  private slug(value: string) {
    return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 45) || 'challenge';
  }
  private async update(jobId: string, patch: Partial<TemplateReview>) { await this.repo.update({ job_id: jobId }, patch as any); }
}
