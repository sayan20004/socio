import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  getEnv,
  IntegrationNotConfiguredError,
  isS3Configured,
  signMediaToken,
} from '@social-ai/config';

export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
}

export interface StorageProvider {
  readonly providerName: 'local' | 's3';
  putObject(input: PutObjectInput): Promise<void>;
  getSignedDownloadUrl(params: {
    key: string;
    mediaId: string;
    workspaceId: string;
    expiresInSec?: number;
  }): Promise<string>;
  getBuffer(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

function sanitizeKey(key: string): string {
  const normalized = path.posix.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
  if (normalized.includes('..') || path.isAbsolute(normalized)) {
    throw new Error('Invalid storage key.');
  }
  return normalized;
}

export class LocalStorageAdapter implements StorageProvider {
  public readonly providerName = 'local' as const;
  private readonly baseDir: string;
  private readonly isDefaultBaseDir: boolean;

  constructor(baseDir?: string) {
    this.isDefaultBaseDir = !baseDir;
    this.baseDir = path.resolve(process.cwd(), baseDir ?? getEnv().LOCAL_STORAGE_DIR);
  }

  private resolvePathIn(base: string, key: string): string {
    const safe = sanitizeKey(key);
    const resolved = path.resolve(base, safe);
    if (!resolved.startsWith(base + path.sep)) {
      throw new Error('Storage path traversal blocked.');
    }
    return resolved;
  }

  private resolvePath(key: string): string {
    return this.resolvePathIn(this.baseDir, key);
  }

  private getReadableBaseDirs(): string[] {
    if (!this.isDefaultBaseDir) return [this.baseDir];
    const relDir = getEnv().LOCAL_STORAGE_DIR;
    const candidates = [
      this.baseDir,
      path.resolve(process.cwd(), '../web', relDir),
      path.resolve(process.cwd(), '..', relDir),
      path.resolve(process.cwd(), '../..', relDir),
      path.resolve(process.cwd(), '../../apps/web', relDir),
    ];
    return Array.from(new Set(candidates));
  }

  private async resolveExistingPath(key: string): Promise<string> {
    for (const base of this.getReadableBaseDirs()) {
      const candidate = this.resolvePathIn(base, key);
      try {
        await fs.access(candidate);
        return candidate;
      } catch {
        // Try next candidate directory
      }
    }
    return this.resolvePath(key);
  }

  async putObject(input: PutObjectInput): Promise<void> {
    const filePath = this.resolvePath(input.key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, input.body);
  }

  async getSignedDownloadUrl(params: {
    key: string;
    mediaId: string;
    workspaceId: string;
    expiresInSec?: number;
  }): Promise<string> {
    const env = getEnv();
    const exp = Math.floor(Date.now() / 1000) + (params.expiresInSec ?? 3600);
    const sig = signMediaToken(params.mediaId, params.workspaceId, exp);
    return `${env.NEXT_PUBLIC_APP_URL}/api/media/${params.mediaId}/file?exp=${exp}&sig=${sig}`;
  }

  async getBuffer(key: string): Promise<Buffer> {
    const filePath = await this.resolveExistingPath(key);
    return fs.readFile(filePath);
  }

  async deleteObject(key: string): Promise<void> {
    const filePath = await this.resolveExistingPath(key);
    try {
      await fs.unlink(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      const filePath = await this.resolveExistingPath(key);
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}

export class S3StorageAdapter implements StorageProvider {
  public readonly providerName = 's3' as const;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicBaseUrl?: string;

  constructor() {
    const env = getEnv();
    if (!isS3Configured(env)) {
      throw new IntegrationNotConfiguredError(
        'storage_s3',
        'S3/R2 storage requires STORAGE_PROVIDER=s3, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.'
      );
    }
    this.bucket = env.S3_BUCKET!;
    this.publicBaseUrl = env.S3_PUBLIC_BASE_URL;
    this.client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: Boolean(env.S3_ENDPOINT),
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID!,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      },
    });
  }

  async putObject(input: PutObjectInput): Promise<void> {
    const safeKey = sanitizeKey(input.key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
        Body: input.body,
        ContentType: input.contentType,
      })
    );
  }

  async getSignedDownloadUrl(params: {
    key: string;
    mediaId: string;
    workspaceId: string;
    expiresInSec?: number;
  }): Promise<string> {
    const safeKey = sanitizeKey(params.key);
    if (this.publicBaseUrl) {
      return `${this.publicBaseUrl.replace(/\/$/, '')}/${safeKey}`;
    }
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      }),
      { expiresIn: params.expiresInSec ?? 3600 }
    );
  }

  async getBuffer(key: string): Promise<Buffer> {
    const safeKey = sanitizeKey(key);
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      })
    );
    const bytes = await res.Body?.transformToByteArray();
    if (!bytes) throw new Error('Empty S3 response body.');
    return Buffer.from(bytes);
  }

  async deleteObject(key: string): Promise<void> {
    const safeKey = sanitizeKey(key);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      })
    );
  }

  async exists(key: string): Promise<boolean> {
    const safeKey = sanitizeKey(key);
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: safeKey }));
      return true;
    } catch {
      return false;
    }
  }
}

export function getStorageProvider(override?: 'local' | 's3'): StorageProvider {
  const provider = override ?? getEnv().STORAGE_PROVIDER;
  if (provider === 's3') return new S3StorageAdapter();
  return new LocalStorageAdapter();
}

export function buildStorageKey(workspaceId: string, originalName: string): string {
  const cleanName = originalName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `workspaces/${workspaceId}/${stamp}-${cleanName || 'asset'}`;
}
