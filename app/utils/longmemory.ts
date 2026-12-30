// Optional native LongMemory adapter. The `longmemory` package is never loaded
// unless a caller explicitly opts in, so the default path is untouched.

export type LongMemoryStore = "memory" | "sqlite";

// Only "strict" recall mode is verified against the published package.
export type LongMemoryRecallMode = "strict";

export interface LongMemoryAdapterConfig {
  enabled?: boolean;
  tenantId?: string;
  userId?: string;
  store?: LongMemoryStore;
  dbPath?: string;
  timeoutMs?: number;
}

export interface LongMemoryAdapterDeps {
  loadModule?: () => Promise<unknown>;
}

export interface LongMemoryAdapter {
  readonly enabled: boolean;
  readonly tenantId: string;
  readonly userId: string;
  ingest(text: string): Promise<void>;
  recall(text: string, mode?: LongMemoryRecallMode): Promise<unknown | null>;
  close(): Promise<void>;
}

type LongMemoryCreateOptions = {
  store: LongMemoryStore;
  tenant_id: string;
  user_id: string;
  db_path?: string;
};

type LongMemoryClient = {
  ingest(input: { user_id: string; text: string }): Promise<unknown>;
  recall(input: { text: string; mode: LongMemoryRecallMode }): Promise<unknown>;
  close(): Promise<unknown> | unknown;
};

type LongMemoryModule = {
  createMemory(options: LongMemoryCreateOptions): Promise<LongMemoryClient>;
};

const DEFAULT_TIMEOUT_MS = 10000;

const loadLongMemoryModule = async (): Promise<unknown> => {
  const moduleName = "longmemory";
  return import(moduleName);
};

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`LongMemory ${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function createLongMemoryAdapter(
  config: LongMemoryAdapterConfig,
  deps: LongMemoryAdapterDeps = {},
): LongMemoryAdapter {
  const enabled = config.enabled === true;
  const tenantId = (config.tenantId ?? "").trim();
  const userId = (config.userId ?? "").trim();
  const store: LongMemoryStore = config.store ?? "memory";
  const dbPath = (config.dbPath ?? "").trim();
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (enabled) {
    if (!tenantId || !userId) {
      throw new Error(
        "LongMemory adapter requires tenantId and userId when enabled",
      );
    }
    if (store !== "memory" && store !== "sqlite") {
      throw new Error(`Unsupported LongMemory store: ${String(store)}`);
    }
    if (store === "sqlite" && !dbPath) {
      throw new Error("LongMemory sqlite store requires dbPath");
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error("LongMemory timeoutMs must be a positive number");
    }
  }

  const loadModule = deps.loadModule ?? loadLongMemoryModule;
  let clientPromise: Promise<LongMemoryClient> | null = null;

  async function createClient(): Promise<LongMemoryClient> {
    const module = await withTimeout(
      Promise.resolve(loadModule()),
      timeoutMs,
      "module load",
    );
    const mod = module as { createMemory?: unknown } | null | undefined;
    if (!mod || typeof mod.createMemory !== "function") {
      throw new Error("longmemory module does not export createMemory");
    }
    const createMemory = mod.createMemory as LongMemoryModule["createMemory"];
    const createOptions: LongMemoryCreateOptions = {
      store,
      tenant_id: tenantId,
      user_id: userId,
    };
    if (store === "sqlite") {
      createOptions.db_path = dbPath;
    }
    return withTimeout(
      createMemory(createOptions),
      timeoutMs,
      "createMemory",
    );
  }

  function getClient(): Promise<LongMemoryClient> {
    if (!clientPromise) {
      const pending = createClient();
      clientPromise = pending;
      // Only clear the failure we created so a later call can retry.
      pending.catch(() => {
        if (clientPromise === pending) {
          clientPromise = null;
        }
      });
    }
    return clientPromise;
  }

  return {
    enabled,
    tenantId,
    userId,

    async ingest(text: string): Promise<void> {
      if (!enabled) return;
      const client = await getClient();
      await withTimeout(
        client.ingest({ user_id: userId, text }),
        timeoutMs,
        "ingest",
      );
    },

    async recall(
      text: string,
      mode: LongMemoryRecallMode = "strict",
    ): Promise<unknown | null> {
      if (!enabled) return null;
      const client = await getClient();
      return withTimeout(client.recall({ text, mode }), timeoutMs, "recall");
    },

    async close(): Promise<void> {
      if (!clientPromise) return;
      const pending = clientPromise;
      clientPromise = null;
      const client = await pending.catch(() => null);
      if (client) {
        await withTimeout(
          Promise.resolve(client.close()),
          timeoutMs,
          "close",
        );
      }
    },
  };
}
