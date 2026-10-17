import mongoose from 'mongoose';

export interface DbConnection {
  disconnect(): Promise<void>;
}

/** The MongoDB from docker-compose.yml (`docker compose up -d`). */
export const LOCAL_DOCKER_URI =
  'mongodb://localhost:27017/neobank?replicaSet=rs0&directConnection=true';

/**
 * Connects Mongoose to MongoDB.
 *
 * Without a URI (local development; production requires one):
 *  1. the local Docker MongoDB, if it is running: data survives restarts;
 *  2. otherwise an in-memory, single-node replica set, so multi-document
 *     transactions work exactly as on Atlas. Its data is lost on restart.
 */
export async function connectDb(uri?: string): Promise<DbConnection> {
  let stopMemoryServer: (() => Promise<unknown>) | undefined;

  if (!uri) {
    if (await isReachable(LOCAL_DOCKER_URI)) {
      console.log(
        '[db] MONGODB_URI not set: using the local Docker MongoDB (docker compose)',
      );
      uri = LOCAL_DOCKER_URI;
    } else {
      const { MongoMemoryReplSet } = await import('mongodb-memory-server');
      console.log(
        '[db] MONGODB_URI not set and no Docker MongoDB on localhost:27017: starting an in-memory replica set...',
      );
      const replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1 },
      });
      uri = replSet.getUri('neobank');
      stopMemoryServer = () => replSet.stop();
    }
  }

  await mongoose.connect(uri);
  // Create collections and indexes up front: MongoDB transactions work best
  // when collections already exist. Models are registered by importing the
  // app (see main.ts), which happens before connectDb() is called.
  await mongoose.connection.syncIndexes();
  console.log(
    `[db] connected to ${mongoose.connection.host}/${mongoose.connection.name}`,
  );

  return {
    async disconnect() {
      await mongoose.disconnect();
      await stopMemoryServer?.();
    },
  };
}

/**
 * Whether a MongoDB answers at this URI within a moment. With
 * `replicaSet=rs0` in the URI, a server that isn't that replica set (and so
 * can't run transactions) doesn't count.
 */
export async function isReachable(
  uri: string,
  timeoutMs = 1500,
): Promise<boolean> {
  const probe = mongoose.createConnection(uri, {
    serverSelectionTimeoutMS: timeoutMs,
  });
  try {
    await probe.asPromise();
    return true;
  } catch {
    return false;
  } finally {
    await probe.close().catch(() => undefined);
  }
}

export function isDbConnected(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}
