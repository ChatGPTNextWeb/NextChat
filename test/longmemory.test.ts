import { createLongMemoryAdapter } from "../app/utils/longmemory";

type CreateArgs = Record<string, unknown>;

function never<T>() {
  return new Promise<T>(() => {});
}

function fakeModule() {
  const created: CreateArgs[] = [];
  const ingestCalls: Array<{ user_id: string; text: string }> = [];
  const recallCalls: Array<{ text: string; mode: string }> = [];
  let closed = 0;
  let loadCount = 0;

  const module = {
    createMemory: async (options: CreateArgs) => {
      created.push(options);
      return {
        ingest: async (input: { user_id: string; text: string }) => {
          ingestCalls.push(input);
          return { ok: true };
        },
        recall: async (input: { text: string; mode: string }) => {
          recallCalls.push(input);
          return { answer: "TypeScript" };
        },
        close: async () => {
          closed += 1;
        },
      };
    },
  };

  return {
    module,
    created,
    ingestCalls,
    recallCalls,
    closedCount: () => closed,
    loadCount: () => loadCount,
    loadModule: async () => {
      loadCount += 1;
      return module;
    },
  };
}

describe("LongMemory adapter", () => {
  test("is a no-op and never loads the package when disabled by default", async () => {
    const fake = fakeModule();
    const adapter = createLongMemoryAdapter(
      { tenantId: "acme", userId: "alice" },
      { loadModule: fake.loadModule },
    );

    expect(adapter.enabled).toBe(false);
    await expect(adapter.ingest("hello")).resolves.toBeUndefined();
    await expect(adapter.recall("hi")).resolves.toBeNull();
    await expect(adapter.close()).resolves.toBeUndefined();
    expect(fake.loadCount()).toBe(0);
    expect(fake.created).toEqual([]);
  });

  test("requires tenantId and userId before enabling", () => {
    expect(() => createLongMemoryAdapter({ enabled: true })).toThrow(
      /tenantId and userId/,
    );
    expect(() =>
      createLongMemoryAdapter({ enabled: true, tenantId: "acme" }),
    ).toThrow(/tenantId and userId/);
  });

  test("requires dbPath for the sqlite store and rejects unknown stores", () => {
    expect(() =>
      createLongMemoryAdapter({
        enabled: true,
        tenantId: "acme",
        userId: "alice",
        store: "sqlite",
      }),
    ).toThrow(/dbPath/);
    expect(() =>
      createLongMemoryAdapter({
        enabled: true,
        tenantId: "acme",
        userId: "alice",
        store: "postgres" as never,
      }),
    ).toThrow(/Unsupported LongMemory store/);
  });

  test("ingests and recalls using the verified SDK contract", async () => {
    const fake = fakeModule();
    const adapter = createLongMemoryAdapter(
      { enabled: true, tenantId: "acme", userId: "alice" },
      { loadModule: fake.loadModule },
    );

    await adapter.ingest("I prefer TypeScript");
    const result = await adapter.recall("What language?");

    expect(result).toEqual({ answer: "TypeScript" });
    expect(fake.created).toEqual([
      { store: "memory", tenant_id: "acme", user_id: "alice" },
    ]);
    expect(fake.ingestCalls).toEqual([
      { user_id: "alice", text: "I prefer TypeScript" },
    ]);
    expect(fake.recallCalls).toEqual([
      { text: "What language?", mode: "strict" },
    ]);
    expect(fake.loadCount()).toBe(1);
  });

  test("passes db_path when a sqlite store is configured", async () => {
    const fake = fakeModule();
    const adapter = createLongMemoryAdapter(
      {
        enabled: true,
        tenantId: "acme",
        userId: "bob",
        store: "sqlite",
        dbPath: "./longmemory.db",
      },
      { loadModule: fake.loadModule },
    );

    await adapter.ingest("remember this");

    expect(fake.created).toEqual([
      {
        store: "sqlite",
        tenant_id: "acme",
        user_id: "bob",
        db_path: "./longmemory.db",
      },
    ]);
    expect(fake.ingestCalls).toEqual([
      { user_id: "bob", text: "remember this" },
    ]);
  });

  test("keeps users isolated by scoping every call to the configured user", async () => {
    const fake = fakeModule();
    const alice = createLongMemoryAdapter(
      { enabled: true, tenantId: "acme", userId: "alice" },
      { loadModule: fake.loadModule },
    );
    const bob = createLongMemoryAdapter(
      { enabled: true, tenantId: "acme", userId: "bob" },
      { loadModule: fake.loadModule },
    );

    await alice.ingest("alice fact");
    await bob.ingest("bob fact");

    expect(fake.ingestCalls).toEqual([
      { user_id: "alice", text: "alice fact" },
      { user_id: "bob", text: "bob fact" },
    ]);
    expect(fake.created.map((c) => c.user_id)).toEqual(["alice", "bob"]);
  });

  test("closes the underlying client once", async () => {
    const fake = fakeModule();
    const adapter = createLongMemoryAdapter(
      { enabled: true, tenantId: "acme", userId: "alice" },
      { loadModule: fake.loadModule },
    );

    await adapter.ingest("hello");
    await adapter.close();
    await adapter.close();

    expect(fake.closedCount()).toBe(1);
  });

  test("close is a no-op when the client was never created", async () => {
    const fake = fakeModule();
    const adapter = createLongMemoryAdapter(
      { enabled: true, tenantId: "acme", userId: "alice" },
      { loadModule: fake.loadModule },
    );

    await adapter.close();
    expect(fake.loadCount()).toBe(0);
  });

  test("fails clearly when the module does not export createMemory", async () => {
    const adapter = createLongMemoryAdapter(
      { enabled: true, tenantId: "acme", userId: "alice" },
      { loadModule: async () => ({}) },
    );

    await expect(adapter.ingest("hi")).rejects.toThrow(/createMemory/);
  });

  test("propagates module load errors and allows a later retry", async () => {
    const fake = fakeModule();
    let attempts = 0;
    const adapter = createLongMemoryAdapter(
      { enabled: true, tenantId: "acme", userId: "alice" },
      {
        loadModule: async () => {
          attempts += 1;
          if (attempts === 1) throw new Error("package not installed");
          return fake.module;
        },
      },
    );

    await expect(adapter.ingest("hi")).rejects.toThrow(
      "package not installed",
    );
    await expect(adapter.ingest("hi")).resolves.toBeUndefined();
    expect(attempts).toBe(2);
  });

  test("rejects ingest and recall when the SDK hangs past the timeout", async () => {
    const adapter = createLongMemoryAdapter(
      {
        enabled: true,
        tenantId: "acme",
        userId: "alice",
        timeoutMs: 20,
      },
      {
        loadModule: async () => ({
          createMemory: async () => ({
            ingest: () => never(),
            recall: () => never(),
            close: () => Promise.resolve(),
          }),
        }),
      },
    );

    await expect(adapter.ingest("hi")).rejects.toThrow(/timed out/);
    await expect(adapter.recall("hi")).rejects.toThrow(/timed out/);
  });
});
