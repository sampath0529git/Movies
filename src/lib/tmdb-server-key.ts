import fs from "fs";
import path from "path";
import { getServerSupabase, hasCustomServerSupabaseEnv } from "./server-media";

const SUPABASE_TMDB_ROW_ID = "tmdb_config";
const SERVER_KEY_CACHE_TTL_MS = 60_000;

function getDataDir(): string {
  try {
    if (typeof process?.cwd === "function") {
      return path.resolve(process.cwd(), ".data");
    }
  } catch {}
  return "/tmp/.data";
}

let cachedServerKey: { key: string; expiresAt: number } | null = null;
let inFlightServerKeyRead: Promise<string> | null = null;

export function normalizeTmdbApiKey(raw: unknown): string {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .trim()
    .slice(0, 512);
  return cleaned;
}

export function buildTmdbAuth(rawKey: string): {
  headers: HeadersInit;
  keyParam: string;
} {
  const normalized = normalizeTmdbApiKey(rawKey);
  const isBearer = normalized.startsWith("eyJ");
  return isBearer
    ? {
        headers: {
          Authorization: `Bearer ${normalized}`,
          Accept: "application/json",
        },
        keyParam: "",
      }
    : {
        headers: { Accept: "application/json" },
        keyParam: `&api_key=${encodeURIComponent(normalized)}`,
      };
}

export function getEnvTmdbApiKey(): string {
  return normalizeTmdbApiKey(
    process.env.TMDB_API_KEY ||
      process.env.TMDB_READ_ACCESS_TOKEN ||
      process.env.NEXT_PUBLIC_TMDB_API_KEY ||
      process.env.VITE_TMDB_API_KEY ||
      ""
  );
}

function readLocalTmdbConfigKey(): string {
  try {
    const configFile = path.join(getDataDir(), "tmdb-config.json");
    if (typeof fs?.existsSync !== "function" || !fs.existsSync(configFile)) {
      return "";
    }
    const raw = fs.readFileSync(configFile, "utf8");
    const parsed = JSON.parse(raw);
    return normalizeTmdbApiKey(parsed?.tmdbApiKey);
  } catch {
    return "";
  }
}

function writeLocalTmdbConfigKey(key: string) {
  try {
    if (typeof fs?.mkdirSync !== "function" || typeof fs?.writeFileSync !== "function") {
      return;
    }
    const dataDir = getDataDir();
    const configFile = path.join(dataDir, "tmdb-config.json");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const tmpFile = `${configFile}.tmp`;
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({ tmdbApiKey: key, updatedAt: Date.now() }, null, 2),
      "utf8"
    );
    fs.renameSync(tmpFile, configFile);
  } catch {
    // Ephemeral/read-only runtimes (e.g., Cloudflare Workers) rely on memory + Supabase
  }
}

async function readSupabaseTmdbKey(): Promise<string> {
  if (!hasCustomServerSupabaseEnv()) return "";
  try {
    const supabase = getServerSupabase();
    const res = await Promise.race([
      supabase
        .from("settings")
        .select("ad_direct_link")
        .eq("id", SUPABASE_TMDB_ROW_ID)
        .maybeSingle(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
    ]);
    if (res && typeof res === "object" && "data" in res && res.data) {
      return normalizeTmdbApiKey((res.data as { ad_direct_link?: string }).ad_direct_link);
    }
  } catch {
    // Ignore transient Supabase read errors
  }
  return "";
}

async function readPersistedServerTmdbKey(): Promise<string> {
  const now = Date.now();
  if (cachedServerKey && now < cachedServerKey.expiresAt) {
    return cachedServerKey.key;
  }
  if (inFlightServerKeyRead) {
    return inFlightServerKeyRead;
  }

  inFlightServerKeyRead = (async () => {
    const localKey = readLocalTmdbConfigKey();
    if (localKey) {
      cachedServerKey = { key: localKey, expiresAt: Date.now() + SERVER_KEY_CACHE_TTL_MS };
      return localKey;
    }

    const sbKey = await readSupabaseTmdbKey();
    cachedServerKey = {
      key: sbKey,
      expiresAt: Date.now() + (sbKey ? SERVER_KEY_CACHE_TTL_MS : 10_000),
    };
    return sbKey;
  })().finally(() => {
    inFlightServerKeyRead = null;
  });

  return inFlightServerKeyRead;
}

export async function saveServerTmdbApiKey(rawKey: unknown): Promise<void> {
  const normalized = normalizeTmdbApiKey(rawKey);
  cachedServerKey = {
    key: normalized,
    expiresAt: Date.now() + SERVER_KEY_CACHE_TTL_MS,
  };

  writeLocalTmdbConfigKey(normalized);

  if (hasCustomServerSupabaseEnv()) {
    try {
      const supabase = getServerSupabase();
      await Promise.race([
        supabase.from("settings").upsert({
          id: SUPABASE_TMDB_ROW_ID,
          ad_direct_link: normalized,
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
    } catch {
      // Ignore if settings table is not writable
    }
  }
}

export async function resolveServerTmdbApiKey(requestHeaderKey?: string | null): Promise<{
  key: string;
  source: "env" | "server_config" | "header" | "none";
}> {
  const envKey = getEnvTmdbApiKey();
  if (envKey) {
    return { key: envKey, source: "env" };
  }

  const persistedKey = await readPersistedServerTmdbKey();
  if (persistedKey) {
    return { key: persistedKey, source: "server_config" };
  }

  const headerKey = normalizeTmdbApiKey(requestHeaderKey);
  if (headerKey) {
    return { key: headerKey, source: "header" };
  }

  return { key: "", source: "none" };
}

export async function hasServerTmdbApiKey(): Promise<boolean> {
  const resolved = await resolveServerTmdbApiKey();
  return Boolean(resolved.key);
}
