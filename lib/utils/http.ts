import https from "node:https";
import { URL } from "node:url";

export interface HttpJsonResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  data: T | null;
  rawText: string;
}

const TRANSIENT_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "ENOTFOUND",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function normalizeHeaders(rawHeaders: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (typeof v === "string") out[k.toLowerCase()] = v;
    else if (Array.isArray(v) && v.length > 0) out[k.toLowerCase()] = v.join(", ");
  }
  return out;
}

function singleHttpsRequest(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }
): Promise<{ status: number; headers: Record<string, string>; text: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const bodyBuf = options.body !== undefined ? Buffer.from(options.body, "utf8") : null;
    const headers: Record<string, string> = {
      Connection: "close",
      ...(options.headers ?? {}),
    };
    if (bodyBuf) {
      headers["Content-Length"] = String(bodyBuf.byteLength);
    }

    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: options.method ?? "GET",
        family: 4, // Avoid NAT64/IPv6 timeout and reset issues on dual-stack networks
        agent: false,
        timeout: options.timeoutMs ?? 20_000,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: normalizeHeaders(res.headers),
            text: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );

    req.on("timeout", () => {
      const err = new Error(`Request timeout after ${options.timeoutMs ?? 20_000}ms`) as Error & { code?: string };
      err.code = "ETIMEDOUT";
      req.destroy(err);
    });

    req.on("error", reject);

    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

/**
 * Reliable IPv4-first JSON/text HTTPS client with automatic retries on transient
 * network resets and 502/503/504 responses.
 */
export async function httpRequest<T = unknown>(
  url: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    retries?: number;
    retryOnServerError?: boolean;
  } = {}
): Promise<HttpJsonResponse<T>> {
  const maxRetries = options.retries ?? 2;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await singleHttpsRequest(url, options);
      const retryServer = options.retryOnServerError !== false;
      if (retryServer && (res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        continue;
      }

      let data: T | null = null;
      if (res.text.trim().length > 0) {
        try {
          data = JSON.parse(res.text) as T;
        } catch {
          data = null;
        }
      }

      return {
        status: res.status,
        ok: res.status >= 200 && res.status < 300,
        headers: res.headers,
        data,
        rawText: res.text,
      };
    } catch (err) {
      lastError = err;
      const code = (err as { code?: string; cause?: { code?: string } })?.code
        ?? (err as { cause?: { code?: string } })?.cause?.code
        ?? "";
      if (attempt < maxRetries && (TRANSIENT_ERROR_CODES.has(code) || /timeout|reset|socket|enotfound/i.test(String(err)))) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("HTTPS request failed");
}

/**
 * Opens a raw IPv4-first HTTPS response stream (used for Gemini SSE streaming).
 */
export function openHttpsStream(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }
): Promise<{ status: number; headers: Record<string, string>; stream: import("node:http").IncomingMessage }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const bodyBuf = options.body !== undefined ? Buffer.from(options.body, "utf8") : null;
    const headers: Record<string, string> = {
      Connection: "close",
      ...(options.headers ?? {}),
    };
    if (bodyBuf) headers["Content-Length"] = String(bodyBuf.byteLength);

    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: options.method ?? "POST",
        family: 4,
        agent: false,
        timeout: options.timeoutMs ?? 45_000,
        headers,
      },
      (res) => {
        resolve({
          status: res.statusCode ?? 0,
          headers: normalizeHeaders(res.headers),
          stream: res,
        });
      }
    );

    req.on("timeout", () => {
      const err = new Error("Upstream stream request timed out") as Error & { code?: string };
      err.code = "ETIMEDOUT";
      req.destroy(err);
    });
    req.on("error", reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}
