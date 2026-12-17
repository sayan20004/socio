import mongoose from 'mongoose';
import { getEnv, logger } from '@social-ai/config';

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  uri: string | null;
}

declare global {
  // eslint-disable-next-line no-var
  var __socialAiMongooseCache: MongooseCache | undefined;
}

const cache: MongooseCache = globalThis.__socialAiMongooseCache ?? {
  conn: null,
  promise: null,
  uri: null,
};

globalThis.__socialAiMongooseCache = cache;

export async function connectToDatabase(overrideUri?: string): Promise<typeof mongoose> {
  const env = getEnv();
  const uri = overrideUri ?? env.MONGODB_URI;

  if (mongoose.connection.readyState === 1 && (!overrideUri || cache.uri === uri)) {
    cache.conn = mongoose;
    return mongoose;
  }

  if (cache.promise && (!overrideUri || cache.uri === uri)) {
    return cache.promise;
  }

  cache.uri = uri;
  mongoose.set('strictQuery', true);

  cache.promise = mongoose
    .connect(uri, {
      dbName: overrideUri ? undefined : env.MONGODB_DB_NAME,
      bufferCommands: false,
      maxPoolSize: 15,
      serverSelectionTimeoutMS: 8000,
    })
    .then((m) => {
      cache.conn = m;
      logger.debug('MongoDB connected', { readyState: m.connection.readyState });
      return m;
    })
    .catch((err) => {
      cache.promise = null;
      cache.conn = null;
      throw err;
    });

  return cache.promise;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  cache.conn = null;
  cache.promise = null;
  cache.uri = null;
}

export function getDatabaseHealth(): { connected: boolean; status: string } {
  const state = mongoose.connection.readyState;
  const map: Record<number, string> = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return {
    connected: state === 1,
    status: map[state] ?? 'unknown',
  };
}

export function toObjectId(id: string | mongoose.Types.ObjectId): mongoose.Types.ObjectId {
  if (id instanceof mongoose.Types.ObjectId) return id;
  if (!mongoose.isValidObjectId(id)) {
    throw new Error(`Invalid ObjectId: ${id}`);
  }
  return new mongoose.Types.ObjectId(id);
}

export { mongoose };
