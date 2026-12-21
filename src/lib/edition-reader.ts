import "server-only";
import { readEditionBlob } from "./media-blob-store";

/** One bounded slot per collection. Only a successfully selected edition may supply a validator. */
export function createEditionReader<Source, State, Context = undefined>(options: {
  pathname: string;
  ttl: number;
  prepare: () => Promise<Context>;
  validate: (value: unknown) => Source;
  select: (source: Source, context: Context) => State;
  fallback: (context: Context, mode: "snapshot" | "fallback", previous?: State) => State;
}) {
  type Valid = { source: Source; etag: string; state: State };
  type Slot = { key: string; valid?: Valid; expiresAt: number; pending?: Promise<State> };
  let current: Slot | undefined;
  const key = () => JSON.stringify([process.env.VERCEL_ENV, process.env.BLOB_STORE_ID, options.pathname]);

  async function refresh(slot: Slot): Promise<State> {
    const context = await options.prepare();
    if (!process.env.BLOB_STORE_ID || process.env.VERCEL_ENV !== "production" || key() !== slot.key) {
      return options.fallback(context, "snapshot");
    }
    const prior = slot.valid;
    try {
      const record = await readEditionBlob(options.pathname, prior?.etag);
      if (!record) throw new Error("Edition missing");
      const version = record === "unchanged" ? prior : { source: options.validate(record.value), etag: record.etag };
      if (!version) throw new Error("No validated edition");
      const state = options.select(version.source, context);
      if (current === slot) slot.valid = { source: version.source, etag: version.etag, state };
      return state;
    } catch {
      return options.fallback(context, "fallback", prior?.state);
    }
  }

  function read(): Promise<State> {
    const nextKey = key();
    const now = Date.now();
    if (current?.key === nextKey && current.pending && current.expiresAt > now) return current.pending;
    const valid = current?.key === nextKey ? current.valid : undefined;
    current = { key: nextKey, valid, expiresAt: now + options.ttl };
    current.pending = refresh(current);
    return current.pending;
  }

  function clear() {
    // Detach in-flight work while keeping the last good source for this key.
    if (current) current = { key: current.key, valid: current.valid, expiresAt: 0 };
  }

  return { read, clear };
}
