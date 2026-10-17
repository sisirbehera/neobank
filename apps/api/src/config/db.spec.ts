import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { isReachable } from './db';

describe('choosing a local MongoDB', () => {
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, name: 'rs0' },
    });
  }, 60_000);
  afterAll(() => replSet.stop());

  it('uses a replica set that answers', async () => {
    expect(await isReachable(replSet.getUri('neobank'))).toBe(true);
  });

  it('gives up quickly when nothing listens (falls back to in-memory)', async () => {
    const started = Date.now();
    expect(
      await isReachable(
        'mongodb://127.0.0.1:1/neobank?directConnection=true',
        500,
      ),
    ).toBe(false);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("doesn't count a server that isn't the expected replica set", async () => {
    const port = new URL(replSet.getUri()).port;
    expect(
      await isReachable(
        `mongodb://127.0.0.1:${port}/neobank?replicaSet=other&directConnection=true`,
        500,
      ),
    ).toBe(false);
  });
});
