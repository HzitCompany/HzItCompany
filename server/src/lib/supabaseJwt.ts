import jwt, { type Algorithm } from "jsonwebtoken";
import { env } from "./env.js";

type JwksKey = {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  x5c?: string[];
};

type JwksResponse = {
  keys: JwksKey[];
};

type DecodedComplete = {
  header: { kid?: string; alg?: string };
  payload: any;
};

type VerifiedSupabaseToken = {
  sub: string;
  email?: string;
  phone?: string;
  provider?: string;
  iss?: string;
};

const jwksCache = new Map<string, { fetchedAt: number; keys: JwksKey[] }>();
const JWKS_TTL_MS = 60 * 60 * 1000; // 1 hour

// Match the configured Supabase project origin; never trust an unverified token's `iss` claim.
const FALLBACK_SUPABASE_URL = "https://tuykkeymrfzdgxwkdwph.supabase.co";

function getTrustedProjectBase(): string {
  const raw = env.SUPABASE_URL || FALLBACK_SUPABASE_URL;
  const url = new URL(raw);
  return `${url.protocol}//${url.host}`;
}

function toPemFromX5c(cert: string) {
  const wrapped = cert.match(/.{1,64}/g)?.join("\n") ?? cert;
  return `-----BEGIN CERTIFICATE-----\n${wrapped}\n-----END CERTIFICATE-----\n`;
}

async function fetchJwks(projectBase: string): Promise<JwksKey[]> {
  const cached = jwksCache.get(projectBase);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < JWKS_TTL_MS) return cached.keys;

  const res = await fetch(`${projectBase}/auth/v1/certs`, {
    method: "GET",
    headers: { Accept: "application/json" }
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch JWKS (${res.status})`);
  }

  const json = (await res.json()) as JwksResponse;
  const keys = Array.isArray(json?.keys) ? json.keys : [];
  jwksCache.set(projectBase, { fetchedAt: now, keys });
  return keys;
}

export async function verifySupabaseJwtViaJwks(token: string): Promise<VerifiedSupabaseToken> {
  const decoded = jwt.decode(token, { complete: true }) as DecodedComplete | null;
  if (!decoded?.payload) throw new Error("Invalid token");

  const algRaw = String(decoded.header?.alg ?? "");
  if (!algRaw || algRaw.toLowerCase() === "none") {
    throw new Error("Invalid JWT algorithm");
  }
  const alg = algRaw as Algorithm;
  const kid = decoded.header?.kid;
  const iss = decoded.payload?.iss as string | undefined;

  const trustedBase = getTrustedProjectBase();
  const expectedIss = `${trustedBase}/auth/v1`;
  if (!iss || iss.replace(/\/$/, "") !== expectedIss) {
    throw new Error("Untrusted token issuer");
  }

  if (!kid) {
    // HS256 tokens often don't carry kid, so JWKS can't be used.
    throw new Error(`Missing kid (alg=${algRaw})`);
  }

  // JWKS validation only makes sense for asymmetric algorithms.
  if (!algRaw.startsWith("RS") && !algRaw.startsWith("ES")) {
    throw new Error(`Unsupported alg for JWKS (${algRaw})`);
  }

  const keys = await fetchJwks(trustedBase);
  const key = keys.find((k) => k.kid === kid);
  const cert = key?.x5c?.[0];
  if (!cert) throw new Error("No matching JWKS cert");

  const pem = toPemFromX5c(cert);
  const verified = jwt.verify(token, pem, {
    algorithms: [alg],
    issuer: expectedIss,
  }) as any;

  if (!verified?.sub) {
    throw new Error("Token missing subject");
  }

  return {
    sub: String(verified.sub),
    email: typeof verified.email === "string" ? verified.email : undefined,
    phone: typeof verified.phone === "string" ? verified.phone : undefined,
    provider: typeof verified?.app_metadata?.provider === "string" ? verified.app_metadata.provider : undefined,
    iss: expectedIss,
  };
}
