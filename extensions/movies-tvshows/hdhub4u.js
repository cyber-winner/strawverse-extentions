/**
 * StrawVerse Extension - HDHub4u Scraper
 * Bollywood, Hollywood, South Indian Movies & TV Shows in Hindi Dubbed, Dual Audio
 * Supports multi-quality HLS streams with multiple audio tracks and subtitles.
 * Based on https://new17.hdhub4u.cl/ and StrawVerse Extension Specification.
 */

const cheerio = require("cheerio");
const https = require("https");
const http = require("http");
const zlib = require("zlib");

const DEFAULT_CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Pooled IPv4 keep-alive agents avoid Android Node 18 IPv6 stalls and repeated TLS handshakes.
const httpKeepAliveAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 16,
  maxFreeSockets: 8,
  family: 4,
});
const httpsKeepAliveAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 16,
  maxFreeSockets: 8,
  family: 4,
});
const httpFreshAgent = new http.Agent({ keepAlive: false, family: 4 });
const httpsFreshAgent = new https.Agent({ keepAlive: false, family: 4 });
const httpAnyFamilyAgent = new http.Agent({ keepAlive: false });
const httpsAnyFamilyAgent = new https.Agent({ keepAlive: false });

const SHARED_MULTI_TENANT_SUFFIXES = new Set([
  "workers.dev",
  "pages.dev",
  "r2.dev",
  "github.io",
  "cloudfront.net",
  "googleapis.com",
  "fastly.net",
  "akamaized.net",
  "herokuapp.com",
  "vercel.app",
  "netlify.app",
]);

const STATIC_HOST_REFERER_RULES = [
  {
    test: (h, p) =>
      h.includes("play4u") || h.includes("uprising"),
    headers: { Referer: "https://play4u.org/", Origin: "https://play4u.org" },
  },
  {
    test: (h, p) =>
      h.includes("playdrive") ||
      h.includes("gothamnet") ||
      h.includes("furiosamedia") ||
      p.includes("/range/"),
    headers: { Referer: "https://playdrive.vip/", Origin: "https://playdrive.vip" },
  },
  {
    test: (h, p) =>
      h.includes("hdstream4u") ||
      h.includes("acek-cdn") ||
      h.includes("dramiyos") ||
      h.includes("radiantgroveproduction") ||
      p.includes("/hls2/"),
    headers: { Referer: "https://hdstream4u.com/", Origin: "https://hdstream4u.com" },
  },
  {
    test: (h) => h.includes("vidrift") || h.includes("hakunaymatata"),
    headers: { Referer: "https://embed.vidrift.in/", Origin: "https://embed.vidrift.in" },
  },
  {
    test: (h) => h.includes("vidly") || h.includes("rousav"),
    headers: { Referer: "https://vidly.pro/", Origin: "https://vidly.pro" },
  },
  {
    test: (h) => h.includes("vidbolt"),
    headers: { Referer: "https://vidbolt.xyz/", Origin: "https://vidbolt.xyz" },
  },
  {
    test: (h) => h.includes("cinezo"),
    headers: { Referer: "https://player.cinezo.live/", Origin: "https://player.cinezo.live" },
  },
  {
    test: (h) => h.includes("vidy"),
    headers: { Referer: "https://www.vidy.st/", Origin: "https://www.vidy.st" },
  },
  {
    test: (h) => h.includes("lightspeed"),
    headers: { Referer: "https://cinejoy.live/", Origin: "https://cinejoy.live" },
  },
  {
    test: (h) => h.includes("vidbasic"),
    headers: { Referer: "https://vidbasic.top/", Origin: "https://vidbasic.top" },
  },
  {
    test: (h) => h.includes("vidmoly"),
    headers: { Referer: "https://vidmoly.org/", Origin: "https://vidmoly.org" },
  },
  {
    test: (h) => h.includes("mixdrop"),
    headers: { Referer: "https://mixdrop.ag/" },
  },
  {
    test: (h) => h.includes("streamtape") || h.includes("watchadsontape"),
    headers: { Referer: "https://streamtape.com/" },
  },
  {
    test: (h) =>
      h.includes("streamwish") || h.includes("flaswish") || h.includes("strwish"),
    headers: { Referer: "https://streamwish.to/" },
  },
  {
    test: (h) => h.includes("nekomux"),
    headers: { Referer: "https://player.nekomux.com/", Origin: "https://player.nekomux.com" },
  },
  {
    test: (h) => h.includes("reanime"),
    headers: { Referer: "https://reanime.to/", Origin: "https://reanime.to" },
  },
  {
    test: (h) => h.includes("1hanime"),
    headers: { Referer: "https://1hanime.com/", Origin: "https://1hanime.com" },
  },
  {
    test: (h) => h.includes("bingr"),
    headers: { Referer: "https://bingr.one/", Origin: "https://bingr.one" },
  },
];

const MEDIA_URL_TOKENS = [
  ".m3u8",
  ".ts",
  ".m4s",
  ".mp4",
  ".m4a",
  ".aac",
  ".key",
  ".vtt",
  ".srt",
  ".ass",
  ".ssa",
  "/vtt/",
  "/hls2/",
  "/range/",
  "/seg-",
  "#video.mp4",
  "acek-cdn",
  "dramiyos-cdn",
  "radiantgroveproduction",
  "gothamnet",
  "uprising",
  "furiosamedia",
  "playdrive",
  "play4u",
  "hdstream",
  "streamwish",
  "flaswish",
  "strwish",
  "streamtape",
  "mixdrop",
  "filelions",
  "vidbasic",
  "vidmoly",
  "sssrr.org",
  "abyss",
  "nekomux",
  "flixcloud",
  "rundowncdn",
  "fetch9",
  "r2.1hanime.com",
  "htstreaming.com",
  "nhplayer.com",
  "vidrift",
  "hakunaymatata",
  "rousav",
  "vidbolt",
  "cinezo",
  "vidy",
  "lightspeed",
  "vidly",
];

const dynamicMediaHosts = new Set();
const dynamicHostHeaders = new Map();

function getRegistrableDomain(hostname) {
  const parts = String(hostname || "").toLowerCase().split(".").filter(Boolean);
  if (parts.length < 3 || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return null;
  const parent = parts.slice(-2).join(".");
  if (SHARED_MULTI_TENANT_SUFFIXES.has(parent) || parent.length <= 5) return null;
  return parent;
}

function registerMediaHostHeaders(mediaUrl, refererOrigin) {
  if (!mediaUrl || !refererOrigin) return;
  try {
    const streamHost = new URL(mediaUrl).hostname.toLowerCase();
    if (!streamHost) return;
    const origin = refererOrigin.replace(/\/+$/, "");
    const headers = {
      Referer: `${origin}/`,
      Origin: origin,
    };

    const hostsToRegister = [streamHost];
    const parentDomain = getRegistrableDomain(streamHost);
    if (parentDomain) hostsToRegister.push(parentDomain);

    for (const h of hostsToRegister) {
      dynamicMediaHosts.add(h);
      dynamicHostHeaders.set(h, headers);
      if (typeof _global.registerStreamHeaders === "function") {
        _global.registerStreamHeaders(h, headers);
      }
      if (typeof _global.registerSubrequestHeaders === "function") {
        _global.registerSubrequestHeaders(h, headers);
      }
    }
  } catch (_) {}
}

function getHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== "object") return "";
  const target = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === target && headers[k]) {
      return String(headers[k]);
    }
  }
  return "";
}

function isHostDynamicallyRegistered(hostname) {
  if (!hostname || dynamicMediaHosts.size === 0) return false;
  if (dynamicMediaHosts.has(hostname)) return true;
  const parent = getRegistrableDomain(hostname);
  return Boolean(parent && dynamicMediaHosts.has(parent));
}

function isMediaStreamRequest(urlStr, config = null) {
  if (config?.responseType === "stream") return true;
  const lower = String(urlStr || "").toLowerCase();
  if (!lower) return false;

  if (lower.startsWith("http") && dynamicMediaHosts.size > 0) {
    try {
      const hostname = new URL(lower).hostname.toLowerCase();
      if (isHostDynamicallyRegistered(hostname)) return true;
    } catch (_) {}
  }

  for (const token of MEDIA_URL_TOKENS) {
    if (lower.includes(token)) return true;
  }

  const refLower = getHeaderCaseInsensitive(config?.headers, "referer").toLowerCase();
  if (
    refLower.includes("hdstream4u") ||
    refLower.includes("playdrive") ||
    refLower.includes("play4u")
  ) {
    return true;
  }
  return false;
}

function buildAdapterHeaders(u, rawHeaders, isStreamResponse) {
  const flatHeaders = {};
  if (rawHeaders) {
    if (typeof rawHeaders.toJSON === "function") {
      Object.assign(flatHeaders, rawHeaders.toJSON());
    } else {
      Object.assign(flatHeaders, rawHeaders);
    }
  }

  let callerReferer = null;
  let callerOrigin = null;
  for (const k of Object.keys(flatHeaders)) {
    const lk = k.toLowerCase();
    if (lk === "referer") callerReferer = flatHeaders[k];
    if (lk === "origin") callerOrigin = flatHeaders[k];
    if (
      lk === "user-agent" ||
      lk === "referer" ||
      lk === "origin" ||
      lk === "host" ||
      lk === "accept-encoding"
    ) {
      delete flatHeaders[k];
    }
  }

  flatHeaders["Host"] = u.host;
  flatHeaders["User-Agent"] = DEFAULT_CHROME_UA;
  if (!isStreamResponse) {
    // Enable gzip/br so large 270KB+ variant m3u8 playlists download in ~300ms instead of stalling >10s.
    flatHeaders["Accept-Encoding"] = "gzip, deflate, br";
  }

  const hostLower = u.hostname.toLowerCase();
  const pathLower = u.pathname.toLowerCase();

  if (callerReferer) {
    flatHeaders["Referer"] = callerReferer;
    flatHeaders["Origin"] = callerOrigin || callerReferer.replace(/\/+$/, "");
  } else {
    const dynHeaders =
      dynamicHostHeaders.get(hostLower) ||
      (() => {
        const parent = getRegistrableDomain(hostLower);
        return parent ? dynamicHostHeaders.get(parent) : null;
      })();

    if (dynHeaders) {
      flatHeaders["Referer"] = dynHeaders.Referer;
      if (dynHeaders.Origin) flatHeaders["Origin"] = dynHeaders.Origin;
    } else if (hostLower.includes("pingora.fyi")) {
      flatHeaders["Referer"] = `${baseUrl}/search.html`;
      flatHeaders["Origin"] = baseUrl;
      if (!flatHeaders["Accept"]) {
        flatHeaders["Accept"] = "application/json, text/plain, */*";
      }
    } else {
      let matchedRule = null;
      for (const rule of STATIC_HOST_REFERER_RULES) {
        if (rule.test(hostLower, pathLower)) {
          matchedRule = rule.headers;
          break;
        }
      }
      if (matchedRule) {
        flatHeaders["Referer"] = matchedRule.Referer;
        if (matchedRule.Origin) flatHeaders["Origin"] = matchedRule.Origin;
      } else {
        flatHeaders["Referer"] = `${baseUrl}/`;
      }
    }
  }

  if (!flatHeaders["Accept"]) {
    flatHeaders["Accept"] = "*/*";
  }
  return flatHeaders;
}

function selectHttpAgent(isHttps, attempt, disableIPv4) {
  if (disableIPv4) {
    return isHttps ? httpsAnyFamilyAgent : httpAnyFamilyAgent;
  }
  if (attempt === 0) {
    return isHttps ? httpsKeepAliveAgent : httpKeepAliveAgent;
  }
  return isHttps ? httpsFreshAgent : httpFreshAgent;
}

function isIPv4UnreachableError(err) {
  const code = String(err?.code || "").toUpperCase();
  return (
    code === "ENETUNREACH" ||
    code === "EHOSTUNREACH" ||
    code === "EADDRNOTAVAIL" ||
    code === "ENOTFOUND"
  );
}

function isRetryableError(err) {
  if (!err) return false;
  if (err.code === "ERR_CANCELED" || err.name === "AbortError") return false;
  const status = err.status || err.response?.status;
  if (status && status !== 502 && status !== 503 && status !== 504 && status !== 429) {
    return false;
  }
  const code = String(err.code || "").toUpperCase();
  if (
    code === "ETIMEDOUT" ||
    code === "ESOCKETTIMEDOUT" ||
    code === "ECONNRESET" ||
    code === "EPIPE" ||
    code === "ECONNABORTED" ||
    code === "EAI_AGAIN" ||
    code === "ENETUNREACH" ||
    code === "EHOSTUNREACH" ||
    code === "EADDRNOTAVAIL" ||
    code === "ENOTFOUND" ||
    code === "ECONNREFUSED"
  ) {
    return true;
  }
  const msg = String(err.message || "").toLowerCase();
  return (
    msg.includes("timeout") ||
    msg.includes("socket hang up") ||
    msg.includes("aborted") ||
    msg.includes("closed before") ||
    msg.includes("status code 502") ||
    msg.includes("status code 503") ||
    msg.includes("status code 504")
  );
}

function decompressBody(buf, contentEncoding) {
  const enc = String(contentEncoding || "").toLowerCase();
  try {
    if (enc === "gzip") return zlib.gunzipSync(buf);
    if (enc === "deflate") return zlib.inflateSync(buf);
    if (enc === "br") return zlib.brotliDecompressSync(buf);
  } catch (_) {}
  return buf;
}

function appendConfigParams(urlStr, config) {
  if (!config?.params || typeof config.params !== "object") return urlStr;
  try {
    const u = new URL(urlStr);
    for (const [k, v] of Object.entries(config.params)) {
      if (v !== undefined && v !== null && !u.searchParams.has(k)) {
        u.searchParams.append(k, String(v));
      }
    }
    return u.toString();
  } catch (_) {
    return urlStr;
  }
}

function nodeHttpsStreamAdapter(config) {
  const method = (config.method || "GET").toUpperCase();
  const isMedia = isMediaStreamRequest(config.url, config);
  const canRetry =
    (method === "GET" || method === "HEAD" || method === "OPTIONS") &&
    config.responseType !== "stream";
  const maxAttempts = canRetry ? 3 : 1;
  const initialUrl = appendConfigParams(config.url, config);

  function executeAttempt(currentUrl, redirectCount, attempt, disableIPv4) {
    return new Promise((resolve, reject) => {
      if (redirectCount > 5) {
        return reject(new Error("Too many redirects"));
      }
      if (config.signal?.aborted) {
        const cancelErr = new Error("canceled");
        cancelErr.code = "ERR_CANCELED";
        return reject(cancelErr);
      }

      let settled = false;
      let req = null;
      let headerTimer = null;
      let overallTimer = null;
      let abortListener = null;

      function cleanupTimers() {
        if (headerTimer) {
          clearTimeout(headerTimer);
          headerTimer = null;
        }
        if (overallTimer) {
          clearTimeout(overallTimer);
          overallTimer = null;
        }
        if (abortListener && config.signal?.removeEventListener) {
          config.signal.removeEventListener("abort", abortListener);
          abortListener = null;
        }
      }

      function failOnce(err) {
        if (settled) return;
        settled = true;
        cleanupTimers();
        reject(err);
      }

      function succeedOnce(resp) {
        if (settled) return;
        settled = true;
        cleanupTimers();
        resolve(resp);
      }

      try {
        const u = new URL(currentUrl);
        const isHttps = u.protocol === "https:";
        const flatHeaders = buildAdapterHeaders(
          u,
          config.headers,
          config.responseType === "stream",
        );

        const reqOptions = {
          protocol: u.protocol,
          hostname: u.hostname,
          port: u.port || (isHttps ? 443 : 80),
          path: u.pathname + u.search,
          method,
          headers: flatHeaders,
          agent: selectHttpAgent(isHttps, attempt, disableIPv4),
        };

        const transport = isHttps ? https : http;
        const baseTimeout = Number(config.timeout) || 0;
        // Raise inactivity timeout floor for media playlists/segments so unmodified StrawVerse 10s limit does not kill active chunks.
        const idleTimeoutMs = isMedia
          ? Math.max(baseTimeout, 18000)
          : Math.max(baseTimeout, 15000);
        const overallTimeoutMs = isMedia
          ? Math.max(baseTimeout * 3, 45000)
          : Math.max(baseTimeout * 2, 30000);

        req = transport.request(reqOptions, (res) => {
          if (headerTimer) {
            clearTimeout(headerTimer);
            headerTimer = null;
          }

          const statusCode = res.statusCode || 200;
          const resHeaders = res.headers || {};

          if (
            (statusCode === 301 ||
              statusCode === 302 ||
              statusCode === 303 ||
              statusCode === 307 ||
              statusCode === 308) &&
            resHeaders.location
          ) {
            res.resume();
            cleanupTimers();
            settled = true;
            try {
              const nextUrl = new URL(resHeaders.location, currentUrl).toString();
              const nextHost = new URL(nextUrl).hostname.toLowerCase();
              if (
                nextHost.includes("google.com") ||
                nextHost.includes("recaptcha")
              ) {
                const err = new Error(
                  `Request rejected by upstream redirecting to ${nextHost}`,
                );
                err.status = 403;
                err.isAxiosError = true;
                return reject(err);
              }
              return executeAttempt(nextUrl, redirectCount + 1, attempt, disableIPv4).then(
                resolve,
                reject,
              );
            } catch (redirErr) {
              return reject(redirErr);
            }
          }

          function createResponse(data) {
            return {
              status: statusCode,
              statusText: res.statusMessage || "OK",
              headers: resHeaders,
              config,
              request: req,
              data,
            };
          }

          function handleValidateStatus(responseObj) {
            const isValid =
              typeof config.validateStatus === "function"
                ? config.validateStatus(statusCode)
                : statusCode >= 200 && statusCode < 300;
            if (!isValid) {
              const err = new Error(
                `Request failed with status code ${statusCode}`,
              );
              err.config = config;
              err.request = req;
              err.response = responseObj;
              err.status = statusCode;
              err.isAxiosError = true;
              return failOnce(err);
            }
            succeedOnce(responseObj);
          }

          if (config.responseType === "stream" || method === "HEAD") {
            if (overallTimer) {
              clearTimeout(overallTimer);
              overallTimer = null;
            }
            return handleValidateStatus(createResponse(res));
          }

          const chunks = [];
          let endFired = false;

          res.on("data", (chunk) => chunks.push(chunk));
          res.on("error", (err) => failOnce(err));
          res.on("aborted", () =>
            failOnce(new Error("Response aborted prematurely")),
          );
          res.on("close", () => {
            if (!endFired && !settled) {
              failOnce(new Error("Response closed before end"));
            }
          });
          res.on("end", () => {
            endFired = true;
            if (res.complete === false) {
              return failOnce(new Error("Response closed before completion"));
            }
            let buf = decompressBody(
              Buffer.concat(chunks),
              resHeaders["content-encoding"],
            );

            if (
              config.responseType === "arraybuffer" ||
              config.responseType === "buffer"
            ) {
              return handleValidateStatus(createResponse(buf));
            }

            const text = buf.toString("utf8");
            if (config.responseType === "text") {
              return handleValidateStatus(createResponse(text));
            }

            let data = text;
            try {
              data = JSON.parse(text);
            } catch (_) {}
            handleValidateStatus(createResponse(data));
          });
        });

        if (config.signal?.addEventListener) {
          abortListener = () => {
            const cancelErr = new Error("canceled");
            cancelErr.code = "ERR_CANCELED";
            req.destroy(cancelErr);
            failOnce(cancelErr);
          };
          config.signal.addEventListener("abort", abortListener, { once: true });
        }

        // Catch silent server/socket stalls before first byte arrives (especially on reused keep-alive sockets).
        const armHeaderTimeout = () => {
          if (headerTimer || settled) return;
          const ttfbMs = req.reusedSocket
            ? 4500
            : isMedia
            ? Math.max(Math.min(idleTimeoutMs, 10000), 8000)
            : idleTimeoutMs;
          headerTimer = setTimeout(() => {
            req.destroy(new Error(`timeout of ${ttfbMs}ms exceeded`));
          }, ttfbMs);
        };
        if (req.socket) {
          armHeaderTimeout();
        } else {
          req.once("socket", armHeaderTimeout);
        }

        req.setTimeout(idleTimeoutMs, () => {
          req.destroy(new Error(`timeout of ${idleTimeoutMs}ms exceeded`));
        });

        if (config.responseType !== "stream") {
          overallTimer = setTimeout(() => {
            req.destroy(new Error(`timeout of ${overallTimeoutMs}ms exceeded`));
          }, overallTimeoutMs);
        }

        req.on("error", (err) => failOnce(err));

        if (config.data) {
          const body =
            typeof config.data === "string"
              ? config.data
              : JSON.stringify(config.data);
          req.write(body);
        }

        req.end();
      } catch (e) {
        failOnce(e);
      }
    });
  }

  return (async () => {
    let lastError = null;
    let disableIPv4 = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return await executeAttempt(initialUrl, 0, attempt, disableIPv4);
      } catch (err) {
        lastError = err;
        if (attempt + 1 >= maxAttempts || !isRetryableError(err)) {
          throw err;
        }
        if (isIPv4UnreachableError(err)) {
          disableIPv4 = true;
        }
        const status = err.status || err.response?.status;
        const delayMs = status ? 300 : 120 * (attempt + 1);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    throw lastError;
  })();
}

function installStreamProxyInterceptor() {
  if (!global.axios || !global.axios.interceptors?.request) return;

  if (global.__strawverseStreamInterceptor_hdhub4u !== undefined) {
    try {
      global.axios.interceptors.request.eject(
        global.__strawverseStreamInterceptor_hdhub4u,
      );
    } catch (_) {}
  }

  global.__strawverseStreamInterceptor_hdhub4u =
    global.axios.interceptors.request.use(
      (config) => {
        try {
          const urlStr = String(config.url || "").toLowerCase();
          const isMediaStream = isMediaStreamRequest(urlStr, config);
          const isSearchApi = urlStr.includes("search.pingora.fyi");
          const isTarget =
            isMediaStream ||
            isSearchApi ||
            urlStr.includes("hdhub4u.") ||
            urlStr.includes("playdrive.vip") ||
            urlStr.includes("play4u.org") ||
            urlStr.includes("gothamnet.vip") ||
            urlStr.includes("uprising.best") ||
            urlStr.includes("furiosamedia.vip");

          if (isTarget) {
            config.strawverseDirectHttp = true;
            config._forceNativeBridge = false;
            config.adapter = nodeHttpsStreamAdapter;
          }
        } catch (_) {}
        return config;
      },
      (err) => Promise.reject(err),
    );
}

try {
  installStreamProxyInterceptor();
} catch (_) {}

let baseUrl = "https://new17.hdhub4u.cl";
const BASE_URL_CANDIDATES = [
  "https://new17.hdhub4u.cl",
  "https://new16.hdhub4u.cl",
  "https://new15.hdhub4u.cl",
  "https://new14.hdhub4u.cl",
];
let baseUrlResolvedAt = 0;
const BASE_URL_TTL_MS = 30 * 60 * 1000;

async function resolveActiveBaseUrl() {
  if (baseUrlResolvedAt && Date.now() - baseUrlResolvedAt < BASE_URL_TTL_MS) {
    return baseUrl;
  }

  for (const candidate of [baseUrl, ...BASE_URL_CANDIDATES]) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${candidate}/`, {
        method: "GET",
        redirect: "follow",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (res && res.status >= 200 && res.status < 400 && res.url) {
        const finalOrigin = new URL(res.url).origin;
        if (finalOrigin.includes("hdhub4u.")) {
          baseUrl = finalOrigin;
          baseUrlResolvedAt = Date.now();
          if (typeof headerRules !== "undefined" && Array.isArray(headerRules)) {
            for (const rule of headerRules) {
              if (rule?.headers?.Referer && rule.headers.Referer.includes("hdhub4u")) {
                rule.headers.Referer = `${baseUrl}/`;
                if (rule.headers.Origin) rule.headers.Origin = baseUrl;
              }
            }
          }
          return baseUrl;
        }
      }
    } catch (_) {
      // Try next mirror candidate
    }
  }

  baseUrlResolvedAt = Date.now();
  return baseUrl;
}

const searchApiUrl =
  "https://search.pingora.fyi/collections/post/documents/search";

// PlayDrive seal key for decrypting pa!~ sealed HLS URLs
const PA_SEAL_KEY = "pa4u-stream-seal-v1";
const PA_PREFIX = "pa!~";

// Declarative header rules for HDHub4u and its CDNs
const headerRules = [
  {
    match: [
      "hdhub4u.cl",
      "hdhub4u.ec",
      "hdhub4u.deal",
      "hdhub4u.free",
      "hdhub4u.tv",
    ],
    headers: {
      Referer: `${baseUrl}/`,
      Origin: baseUrl,
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
  },
  {
    match: ["playdrive.vip", "play4u.org"],
    headers: {
      Referer: `${baseUrl}/`,
      Origin: baseUrl,
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    },
  },
  {
    match: [
      "gothamnet.vip",
      "uprising.best",
      "furiosamedia.vip",
      "/range/",
    ],
    headers: {
      Referer: "https://playdrive.vip/",
      Origin: "https://playdrive.vip",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    },
  },
  {
    match: ["hdstream4u.com"],
    headers: {
      Referer: `${baseUrl}/`,
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    },
  },
  {
    match: [
      "acek-cdn.com",
      "dramiyos-cdn.com",
      "radiantgroveproduction.cfd",
      "/hls2/",
    ],
    headers: {
      Referer: "https://hdstream4u.com/",
      Origin: "https://hdstream4u.com",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    },
  },
];

const subrequestHeaders = [
  {
    match: [
      "gothamnet.vip",
      "uprising.best",
      "furiosamedia.vip",
      "/range/",
    ],
    headers: {
      Referer: "https://playdrive.vip/",
      Origin: "https://playdrive.vip",
    },
  },
  {
    match: [
      "acek-cdn.com",
      "dramiyos-cdn.com",
      "radiantgroveproduction.cfd",
      "/hls2/",
    ],
    headers: {
      Referer: "https://hdstream4u.com/",
      Origin: "https://hdstream4u.com",
    },
  },
];

const bypassDomains = [
  "hdhub4u.cl",
  "hdhub4u.ec",
  "hdhub4u.deal",
  "hdhub4u.free",
  "hdhub4u.tv",
  "playdrive.vip",
  "play4u.org",
  "gothamnet.vip",
  "uprising.best",
  "furiosamedia.vip",
  "hdstream4u.com",
  "acek-cdn.com",
  "dramiyos-cdn.com",
  "radiantgroveproduction.cfd",
  "pixibay.cc",
  "search.pingora.fyi",
];

const _global =
  typeof globalThis !== "undefined"
    ? globalThis
    : typeof global !== "undefined"
    ? global
    : {};

// ────────────────────────────────────────────
//  HTTP Helper
// ────────────────────────────────────────────

async function httpGet(url, options = {}) {
  const isSearchApi = String(url).includes("search.pingora.fyi");
  if (_global.axios) {
    try {
      const axiosOpts = {
        ...options,
        strawverseDirectHttp: true,
        _forceNativeBridge: false,
      };
      const axiosRes = await _global.axios.get(url, axiosOpts);
      let data = axiosRes.data;
      if (isSearchApi && typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch (_) {}
      }
      if (!isSearchApi || (data && typeof data === "object" && Array.isArray(data.hits))) {
        return {
          data,
          status: axiosRes.status,
          headers: axiosRes.headers,
        };
      }
    } catch (_) {
      // Fall through to native fetch / node https fallback
    }
  }

  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: isSearchApi
      ? "application/json, text/plain, */*"
      : "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    ...(options.headers || {}),
  };
  const timeoutMs = options.timeout || 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = text;
    }
    if (!isSearchApi || (data && typeof data === "object" && Array.isArray(data.hits))) {
      return { data, status: res.status, headers: res.headers };
    }
  } catch (_) {
    // Try direct node https fallback below
  } finally {
    clearTimeout(timer);
  }

  return nodeHttpsStreamAdapter({
    url,
    method: "GET",
    headers,
    timeout: timeoutMs,
  });
}

// ────────────────────────────────────────────
//  Utility Functions
// ────────────────────────────────────────────

function cleanSlug(str) {
  if (!str || typeof str !== "string") return "";
  let clean = str.trim();
  clean = clean.replace(/^https?:\/\/[^\/]+/i, "");
  clean = clean.replace(/^\/*|\/*$/g, "");
  return clean;
}

function normalizePage(arg) {
  if (typeof arg === "number" && Number.isFinite(arg)) {
    return Math.max(1, Math.floor(arg));
  }
  if (typeof arg === "string") {
    const p = parseInt(arg.trim(), 10);
    return isNaN(p) || p < 1 ? 1 : p;
  }
  if (arg && typeof arg === "object") {
    if (arg.page !== undefined) return normalizePage(arg.page);
    if (arg.filters && typeof arg.filters === "object") return normalizePage(arg.filters);
  }
  return 1;
}

function decodeHtmlEntities(str) {
  if (!str || typeof str !== "string") return "";
  return str
    .replace(/&#0?38;/g, "&")
    .replace(/&amp;/g, "&")
    .replace(/&#8211;|&ndash;/g, "–")
    .replace(/&#8212;|&mdash;/g, "—")
    .replace(/&#8217;|&#0?39;|&apos;/g, "'")
    .replace(/&#8220;|&#8221;|&quot;/g, '"')
    .replace(/&#(\d+);/g, (m, code) => {
      const n = parseInt(code, 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff
        ? String.fromCodePoint(n)
        : m;
    });
}

/**
 * Extract clean movie/series title from HDHub4u post title.
 * e.g. "Deadpool & Wolverine (2024) BluRay [Hindi (ORG 5.1) & English] ..." → "Deadpool & Wolverine"
 */
function extractCleanTitle(rawTitle) {
  if (!rawTitle) return "";
  let t = decodeHtmlEntities(rawTitle);
  // Prefer cutting at parenthesized release year or quality tag so title years like "2049" stay intact
  const parenOrTagMatch = t.match(
    /^(.+?)\s*(?:\(\d{4}\)|BluRay|WEB-?DL|WEB-?Rip|HDRip|HDTC|HDCAM|DVDRip|HQ-HDTC|\[)/i,
  );
  if (parenOrTagMatch) {
    t = parenOrTagMatch[1];
  } else {
    const bareYearMatch = t.match(/^(.+?)\s+(?:19|20)\d{2}\b/);
    if (bareYearMatch) t = bareYearMatch[1];
  }
  return t.trim();
}

/**
 * Extract year from title string.
 */
function extractYear(rawTitle) {
  if (!rawTitle) return "";
  const m = rawTitle.match(/\((\d{4})\)/);
  return m ? m[1] : "";
}

/**
 * Determine if a post is a TV series based on title/slug patterns.
 */
function isSeries(title, slug) {
  const t = (title + " " + slug).toLowerCase();
  return (
    /season\s*\d/i.test(t) ||
    /\bfull[\s-]*series\b/i.test(t) ||
    /\ball[\s-]*episodes?\b/i.test(t) ||
    /\bweb[\s-]*series\b/i.test(t)
  );
}

/**
 * Extract season number from title.
 */
function extractSeason(rawTitle) {
  if (!rawTitle) return null;
  const m = rawTitle.match(/season\s*(\d+)/i);
  return m ? parseInt(m[1], 10) : null;
}

// ────────────────────────────────────────────
//  PlayDrive Unseal (pa!~ XOR decryption)
// ────────────────────────────────────────────

function paUnseal(sealed) {
  if (!sealed || typeof sealed !== "string") return sealed;
  if (!sealed.startsWith(PA_PREFIX)) return sealed;

  let b64str = sealed.slice(PA_PREFIX.length);
  // URL-safe base64 → standard base64
  b64str = b64str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64str.length % 4;
  if (pad) b64str += "====".slice(pad);

  let raw;
  if (typeof atob === "function") {
    try {
      raw = atob(b64str);
    } catch (_) {
      return "";
    }
  } else if (typeof Buffer !== "undefined") {
    raw = Buffer.from(b64str, "base64").toString("binary");
  } else {
    return "";
  }

  // XOR with seal key
  let result = "";
  for (let i = 0; i < raw.length; i++) {
    result += String.fromCharCode(
      raw.charCodeAt(i) ^ PA_SEAL_KEY.charCodeAt(i % PA_SEAL_KEY.length),
    );
  }
  return result;
}

/**
 * Walk an object tree and unseal any pa!~ URLs in known video-related keys.
 */
function paUnsealTree(obj) {
  if (!obj || typeof obj !== "object") return;
  const SEAL_KEYS = new Set([
    "video_url",
    "thumbs_url",
    "thumbs_sprite_url",
    "m3u8_url",
    "thumbs_vtt_url",
    "hls",
    "thumbs_vtt",
    "thumbs_sprite",
  ]);
  if (Array.isArray(obj)) {
    for (const item of obj) paUnsealTree(item);
    return;
  }
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (typeof val === "string" && SEAL_KEYS.has(key)) {
      obj[key] = paUnseal(val);
    } else if (val && typeof val === "object") {
      paUnsealTree(val);
    }
  }
}

// ────────────────────────────────────────────
//  JWPlayer p,a,c,k Unpacker (for hdstream4u)
// ────────────────────────────────────────────

function baseN(num, base) {
  const chars =
    "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  if (num < base) return chars[num];
  return baseN(Math.floor(num / base), base) + chars[num % base];
}

function unpackJWPlayer(packedHtml) {
  const match = packedHtml.match(
    /eval\(function\(p,a,c,k,e,d\)\{while.*?\}\('([\s\S]*?)',(\d+),(\d+),'([^']*)'/,
  );
  if (!match) return null;

  const p = match[1];
  const a = parseInt(match[2], 10);
  let c = parseInt(match[3], 10);
  const k = match[4].split("|");

  let result = p;
  while (c > 0) {
    c--;
    if (k[c]) {
      const token = baseN(c, a);
      result = result.replace(new RegExp("\\b" + token + "\\b", "g"), k[c]);
    }
  }
  return result;
}

// ────────────────────────────────────────────
//  Search Relevance
// ────────────────────────────────────────────

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "by",
  "from",
  "is",
  "it",
  "as",
  "be",
  "this",
  "that",
]);

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  if (Math.abs(a.length - b.length) > 2) return 999;
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) dp[i][j] = dp[i - 1][j - 1];
      else
        dp[i][j] =
          1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function isRelevantMatch(itemTitle, query) {
  const t = (itemTitle || "").toLowerCase().trim();
  const q = (query || "").toLowerCase().trim();
  if (!t || !q) return false;

  if (t === q || t.includes(q)) return true;

  const cleanT = t
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cleanQ = q
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleanT || !cleanQ) return false;
  if (cleanT.includes(cleanQ)) return true;

  // Handle spaced vs compound/hyphenated titles ("bat man" <-> "Batman", "spider man" <-> "Spider-Man")
  const compactT = cleanT.replace(/\s+/g, "");
  const compactQ = cleanQ.replace(/\s+/g, "");
  if (compactQ.length >= 4 && compactT.includes(compactQ)) return true;

  const allQWords = cleanQ.split(" ").filter((w) => w.length > 0);
  const significantQWords = allQWords.filter((w) => !STOP_WORDS.has(w));
  const wordsToMatch =
    significantQWords.length > 0 ? significantQWords : allQWords;

  const tWords = cleanT.split(" ").filter((w) => w.length > 0);

  let matchCount = 0;
  for (const w of wordsToMatch) {
    const found = tWords.some((tw) => {
      if (tw === w) return true;
      if (
        w.length >= 4 &&
        tw.length >= 4 &&
        (tw.startsWith(w) || w.startsWith(tw))
      )
        return true;
      if (w.length >= 5 && tw.length >= 5 && editDistance(tw, w) <= 1)
        return true;
      return false;
    });
    if (found) matchCount++;
  }

  if (wordsToMatch.length <= 2) {
    return matchCount === wordsToMatch.length;
  } else {
    return matchCount >= Math.ceil(wordsToMatch.length * 0.75);
  }
}

function calculateRelevance(itemTitle, query, meta = null) {
  const t = (itemTitle || "").toLowerCase().trim();
  const q = (query || "").toLowerCase().trim();
  if (!q) return 0;

  let score = 0;
  if (t) {
    const cleanT = t
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const cleanQ = q
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const compactT = cleanT.replace(/\s+/g, "");
    const compactQ = cleanQ.replace(/\s+/g, "");

    if (t === q || cleanT === cleanQ) score = 1000;
    else if (compactQ && compactT === compactQ) score = 920;
    else if (t.startsWith(q) || cleanT.startsWith(cleanQ)) score = 700;
    else if (t.includes(q) || cleanT.includes(cleanQ)) score = 500;
    else if (compactQ.length >= 4 && compactT.includes(compactQ)) score = 450;
    else {
      const qWords = cleanQ.split(/\s+/).filter((w) => w.length > 1);
      const tWords = cleanT.split(/\s+/).filter((w) => w.length > 1);
      if (qWords.length > 0 && tWords.length > 0) {
        let matches = 0;
        for (const w of qWords) {
          if (tWords.includes(w) || cleanT.includes(w)) matches++;
        }
        score = (matches / qWords.length) * 350;
      }
    }
  }

  if (meta) {
    if (meta.imdbId && meta.imdbId.toLowerCase() === q) score += 800;
    if (meta.people && meta.people.includes(q)) score += 180;
    if (meta.categories && meta.categories.includes(q)) score += 120;
  }
  return score;
}

async function queryTypesenseSearch(searchQuery, pageNum, activeBase, perPage = 20) {
  const apiUrl = new URL(searchApiUrl);
  apiUrl.searchParams.set("q", searchQuery);
  apiUrl.searchParams.set(
    "query_by",
    "post_title,category,stars,director,imdb_id",
  );
  apiUrl.searchParams.set("query_by_weights", "4,2,2,2,4");
  apiUrl.searchParams.set("sort_by", "_text_match:desc,sort_by_date:desc");
  apiUrl.searchParams.set("per_page", String(perPage));
  apiUrl.searchParams.set("limit", String(perPage));
  apiUrl.searchParams.set("highlight_fields", "none");
  apiUrl.searchParams.set("use_cache", "true");
  apiUrl.searchParams.set("page", String(pageNum));

  const res = await httpGet(apiUrl.toString(), {
    headers: {
      Referer: `${activeBase}/search.html`,
      Origin: activeBase,
      Accept: "application/json, text/plain, */*",
    },
  });

  let data = res.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch (_) {}
  }
  return data && typeof data === "object" ? data : {};
}

// ────────────────────────────────────────────
//  SearchAnime — Typesense search API
// ────────────────────────────────────────────

/**
 * Search movies and TV series on HDHub4u via Typesense API.
 * @param {string} query - Title to search
 * @param {number|object} page - Page number or filter object
 */
async function SearchAnime(query, page = 1) {
  const pageNum = normalizePage(page);

  const searchQuery = (query || "").trim();
  if (!searchQuery) {
    if (typeof fetchRecentEpisodes === "function") {
      return fetchRecentEpisodes(pageNum);
    }
    return {
      results: [],
      hasNextPage: false,
      currentPage: pageNum,
      current_page: pageNum,
      page: pageNum,
      totalPages: 0,
    };
  }

  const perPage = 20;

  try {
    const activeBase = await resolveActiveBaseUrl();
    const data = await queryTypesenseSearch(
      searchQuery,
      pageNum,
      activeBase,
      perPage,
    );

    const primaryHits = Array.isArray(data.hits) ? data.hits : [];
    let effectiveFound = Number(data.found) || 0;
    const combinedHits = [...primaryHits];

    // Hyphenated franchise query fallback (e.g. "spider man" -> "spider-man" yields 14 vs 1)
    if (
      effectiveFound < 5 &&
      /\s/.test(searchQuery) &&
      !searchQuery.includes("-") &&
      searchQuery.split(/\s+/).length <= 4
    ) {
      const hyphenQuery = searchQuery.replace(/\s+/g, "-");
      const variantData = await queryTypesenseSearch(
        hyphenQuery,
        pageNum,
        activeBase,
        perPage,
      ).catch(() => ({}));
      const variantHits = Array.isArray(variantData.hits) ? variantData.hits : [];
      const variantFound = Number(variantData.found) || 0;
      if (variantFound > effectiveFound) {
        effectiveFound = variantFound;
      }
      if (variantHits.length > 0) {
        combinedHits.push(...variantHits);
      }
    }

    if (combinedHits.length === 0) {
      const totalPages =
        effectiveFound > 0 ? Math.max(1, Math.ceil(effectiveFound / perPage)) : 0;
      return {
        results: [],
        hasNextPage: false,
        currentPage: pageNum,
        current_page: pageNum,
        page: pageNum,
        totalPages,
      };
    }

    const totalPages = Math.max(1, Math.ceil(effectiveFound / perPage));
    const entries = [];
    const seenIds = new Set();

    for (const hit of combinedHits) {
      const doc = hit.document || {};
      if (!doc.permalink || !doc.post_title) continue;

      const slug = cleanSlug(doc.permalink);
      if (!slug || seenIds.has(slug)) continue;
      seenIds.add(slug);

      const rawTitle = decodeHtmlEntities(doc.post_title || "");
      const cleanTitle = extractCleanTitle(rawTitle);
      const year = extractYear(rawTitle);
      const series = isSeries(rawTitle, slug);
      const thumbnail =
        doc.post_thumbnail ||
        (doc.imdb_id
          ? `https://image.tmdb.org/t/p/w342/${doc.imdb_id}`
          : null);

      const people = [
        ...(Array.isArray(doc.stars) ? doc.stars : []),
        ...(Array.isArray(doc.director) ? doc.director : []),
      ]
        .join(" ")
        .toLowerCase();
      const categories = (Array.isArray(doc.category) ? doc.category : [])
        .join(" ")
        .toLowerCase();
      const imdbId = String(doc.imdb_id || "").trim();

      entries.push({
        item: {
          id: slug,
          title: rawTitle,
          image: thumbnail,
          type: series ? "TV" : "Movie",
          subDub: "Dub",
          releaseYear: year,
          status: series ? "Unknown" : "Completed",
        },
        cleanTitle,
        meta: { people, categories, imdbId },
      });
    }

    const filteredEntries = entries.filter(
      (entry) =>
        isRelevantMatch(entry.cleanTitle, searchQuery) ||
        isRelevantMatch(entry.meta.people, searchQuery) ||
        isRelevantMatch(entry.meta.categories, searchQuery) ||
        (entry.meta.imdbId &&
          entry.meta.imdbId.toLowerCase() === searchQuery.toLowerCase()),
    );

    const activeEntries = filteredEntries.length > 0 ? filteredEntries : entries;
    activeEntries.sort((a, b) => {
      const scoreDiff =
        calculateRelevance(b.cleanTitle, searchQuery, b.meta) -
        calculateRelevance(a.cleanTitle, searchQuery, a.meta);
      return scoreDiff;
    });

    const results = activeEntries.map((entry) => entry.item);
    const hasNext = pageNum < totalPages && results.length > 0;

    return {
      results,
      hasNextPage: hasNext,
      currentPage: pageNum,
      current_page: pageNum,
      page: pageNum,
      totalPages,
    };
  } catch (err) {
    return {
      results: [],
      hasNextPage: false,
      currentPage: pageNum,
      current_page: pageNum,
      page: pageNum,
      totalPages: 0,
    };
  }
}

// ────────────────────────────────────────────
//  AnimeInfo — Detail page parsing
// ────────────────────────────────────────────

/**
 * Fetch detailed movie/series metadata and episode list.
 * @param {string} id - Post slug e.g. "deadpool-wolverine-2024-hindi-bluray-full-movie"
 */
async function AnimeInfo(id) {
  let cleanId = cleanSlug(id);

  const info = {
    id: cleanId,
    title: "",
    image: null,
    image_url: null,
    description: "",
    genres: [],
    status: "Unknown",
    type: "Movie",
    aired: "",
    country: "",
    totalEpisodes: 0,
    episodes: [],
  };

  try {
    const activeBase = await resolveActiveBaseUrl();
    const targetUrl = `${activeBase}/${cleanId}/`;
    const res = await httpGet(targetUrl, {
      headers: { Referer: `${activeBase}/` },
    });
    const html = typeof res.data === "string" ? res.data : "";
    if (!html) return info;

    const $ = cheerio.load(html);

    // 1. Extract title from page <title>
    const pageTitle = $("title").text().trim();
    if (pageTitle) {
      info.title = decodeHtmlEntities(
        pageTitle.replace(/\s*[-–|]\s*HDHub4u.*$/i, "").trim(),
      );
    }
    if (!info.title) {
      info.title = $("h1").first().text().trim() || cleanId;
    }

    // 2. Extract poster image (TMDB)
    const ogImage = $('meta[property="og:image"]').attr("content");
    if (ogImage && ogImage.includes("tmdb.org")) {
      info.image = ogImage.replace(/\/w\d+\//, "/w500/");
      info.image_url = info.image;
    }
    if (!info.image) {
      // Try first image from content
      const firstImg = $("img[src*='tmdb.org']").first().attr("src");
      if (firstImg) {
        info.image = firstImg.replace(/\/w\d+\//, "/w500/");
        info.image_url = info.image;
      }
    }

    // 3. Extract genres from .page-meta category links only (not sidebar/navbar)
    //    The <a> contains <i class="material-icons">icon</i><em>Text</em>
    //    so we read text from <em> to avoid icon font glyphs polluting the string.
    $(".page-meta a[href*='/category/']").each((_, el) => {
      const emText = $(el).find("em").text().trim();
      const cat = emText || $(el).text().replace(/[^\x20-\x7E]/g, "").trim();
      // Skip non-genre categories (site/format labels, not actual genres)
      if (
        cat &&
        !/(300mb|hd movies|dual audio|bollywood|hollywood|south|hindi|web-series|unofficial|voiceover|collection|awards|talk|trailers|wrestling|punjabi|gujarati)/i.test(
          cat,
        )
      ) {
        if (!info.genres.includes(cat)) info.genres.push(cat);
      }
    });

    // 4. Extract IMDB link for description
    const imdbLink = $('a[href*="imdb.com/title/"]').attr("href");
    if (imdbLink) {
      const imdbMatch = imdbLink.match(/tt\d+/);
      if (imdbMatch) {
        info.description = `IMDB: ${imdbMatch[0]}`;
      }
    }

    // 5. Determine type and year
    const titleStr = info.title + " " + cleanId;
    info.type = isSeries(titleStr, cleanId) ? "TV" : "Movie";
    info.aired = extractYear(info.title);

    // 6. Parse episodes for series
    if (info.type === "TV") {
      const episodes = [];
      const seenEps = new Set();

      let currentEp = null;
      let epLinks = {};

      const saveCurrentEp = () => {
        if (currentEp && Object.keys(epLinks).length > 0) {
          if (!seenEps.has(currentEp)) {
            seenEps.add(currentEp);
            episodes.push({
              id: `${cleanId}::ep${currentEp}`,
              number: currentEp,
              title: `Episode ${currentEp}`,
              thumbnail: info.image,
              _links: { ...epLinks },
            });
          }
        }
      };

      // Support all HDHub4u episode layouts:
      // Layout 1: <h3>EPiSODE 1 | WATCH</h3> with links directly inside
      // Layout 2: <h3>EPiSODE 1</h3> followed by <h4>720p - Drive | WATCH</h4>
      // Layout 3: <p>EPiSODE 1 | <a href="...">WATCH</a></p>
      $("h2, h3, h4, p").each((_, el) => {
        const text = $(el).text().trim();
        const epMatch = text.match(/EP[iI]SODE\s*(\d+)/i);
        if (epMatch) {
          saveCurrentEp();
          currentEp = parseInt(epMatch[1], 10);
          epLinks = {};
        }

        if (currentEp) {
          $(el).find("a").each((_, a) => {
            const href = $(a).attr("href") || "";
            if (href.includes("hdstream4u.com")) {
              epLinks.watch = href;
            } else if (href.includes("playdrive.vip") || href.includes("play4u.org")) {
              epLinks.playdrive = href;
            } else if (href.includes("hubstream.art")) {
              if (!epLinks.hubstream) epLinks.hubstream = href;
            } else if (href.includes("hubdrive.blog")) {
              if (!epLinks.hubdrive720 && text.includes("720"))
                epLinks.hubdrive720 = href;
              else if (!epLinks.hubdrive1080) epLinks.hubdrive1080 = href;
            } else if (href.includes("hubcdn.club")) {
              if (!epLinks.hubcdn) epLinks.hubcdn = href;
            }
          });
        }
      });
      saveCurrentEp();

      // If no per-episode links found, look for batch playdrive/watch links
      if (episodes.length === 0) {
        // Check for playdrive batch link
        const playdriveLink = $('a[href*="playdrive.vip"], a[href*="play4u.org"]')
          .first()
          .attr("href");
        const watchLink = $('a[href*="hdstream4u.com"]').first().attr("href");
        const fourKLink = $('a[href*="4khdhub.one"]')
          .filter((_, el) => {
            const href = $(el).attr("href") || "";
            return href.includes("/") && href !== "https://4khdhub.one";
          })
          .first()
          .attr("href");

        episodes.push({
          id: cleanId,
          number: 1,
          title: "Full Series (Batch)",
          thumbnail: info.image,
          _links: {
            playdrive: playdriveLink || null,
            watch: watchLink || null,
            fourk: fourKLink || null,
          },
        });
      }

      info.episodes = episodes;
      info.totalEpisodes = episodes.length;
      info.status = "Completed";
    } else {
      // Movie — single episode
      const playdriveLink = $('a[href*="playdrive.vip"], a[href*="play4u.org"]')
        .first()
        .attr("href");
      const watchLink = $('a[href*="hdstream4u.com"]').first().attr("href");

      info.episodes = [
        {
          id: cleanId,
          number: 1,
          title: "Full Movie",
          thumbnail: info.image,
          _links: {
            playdrive: playdriveLink || null,
            watch: watchLink || null,
          },
        },
      ];
      info.totalEpisodes = 1;
      info.status = "Completed";
    }

    return info;
  } catch (err) {
    return info;
  }
}

// ────────────────────────────────────────────
//  fetchEpisode
// ────────────────────────────────────────────

async function fetchEpisode(id, page = 1) {
  try {
    const info = await AnimeInfo(id);
    return {
      episodes: info.episodes || [],
      totalPages: 1,
      total: (info.episodes || []).length,
      currentPage: 1,
    };
  } catch (err) {
    return { episodes: [], totalPages: 0, total: 0, currentPage: page };
  }
}

// ────────────────────────────────────────────
//  Source Resolvers
// ────────────────────────────────────────────

/**
 * Resolve PlayDrive embed into direct HLS m3u8 stream.
 * PlayDrive uses pa!~ XOR-sealed URLs in __PA_PLAY__ data.
 */
async function resolvePlayDrive(embedUrl) {
  try {
    const activeBase = await resolveActiveBaseUrl();
    let embedOrigin = "https://playdrive.vip";
    try {
      const u = new URL(embedUrl);
      embedOrigin = `${u.protocol}//${u.host}`;
    } catch (_) {}

    const res = await httpGet(embedUrl, {
      headers: {
        Referer: `${activeBase}/`,
      },
    });
    const html = typeof res.data === "string" ? res.data : "";
    if (!html) return null;

    // Extract __PA_PLAY__ JSON
    const match = html.match(
      /window\.__PA_PLAY__\s*=\s*(\{.*?\});\s*(?:$|window|<\/script>)/s,
    );
    if (!match) return null;

    let playData;
    try {
      playData = JSON.parse(match[1]);
    } catch (_) {
      return null;
    }

    if (!playData || !playData.ok) return null;

    // Unseal all sealed URLs in the tree
    paUnsealTree(playData);

    const results = [];

    // Process streams
    if (Array.isArray(playData.streams)) {
      for (const stream of playData.streams) {
        let m3u8Url = stream.m3u8_url;
        if (!m3u8Url || !m3u8Url.startsWith("http")) continue;

        // Ensure URL contains .m3u8 so StrawVerse routes it to /api/stream/m3u8 instead of segment.ts
        if (!m3u8Url.includes(".m3u8")) {
          m3u8Url = m3u8Url.includes("?")
            ? `${m3u8Url}&ext=.m3u8`
            : `${m3u8Url}?ext=.m3u8`;
        }

        // Dynamically register stream and subrequest headers for the specific CDN host
        registerMediaHostHeaders(m3u8Url, embedOrigin);

        // Build quality label from available qualities
        const qualityLabels = (stream.qualities || [])
          .map((q) => q.label)
          .join(" / ");
        const langLabels = (stream.languages || [])
          .map((l) => l.name)
          .join(", ");

        results.push({
          url: m3u8Url,
          quality: qualityLabels
            ? `${qualityLabels} (HLS)`
            : "1080p / 720p (HLS)",
          name: `HDHub4u Stream${langLabels ? ` [${langLabels}]` : ""} (HLS)`,
          isM3U8: true,
          headers: {
            Referer: `${embedOrigin}/`,
            Origin: embedOrigin,
          },
        });
      }
    }

    // Fallback: item.video_url
    if (results.length === 0 && playData.item && playData.item.video_url) {
      let videoUrl = playData.item.video_url;
      if (videoUrl.startsWith("http")) {
        if (!videoUrl.includes(".m3u8")) {
          videoUrl = videoUrl.includes("?")
            ? `${videoUrl}&ext=.m3u8`
            : `${videoUrl}?ext=.m3u8`;
        }

        registerMediaHostHeaders(videoUrl, embedOrigin);

        results.push({
          url: videoUrl,
          quality: "1080p / 720p (HLS)",
          name: "HDHub4u Stream (HLS)",
          isM3U8: true,
          headers: {
            Referer: `${embedOrigin}/`,
            Origin: embedOrigin,
          },
        });
      }
    }

    // Extract subtitles from the m3u8 master playlist if we have VTT URLs
    const subtitles = [];
    if (playData.streams) {
      for (const stream of playData.streams) {
        if (stream.languages) {
          for (const lang of stream.languages) {
            if (lang.code === "en" && stream.thumbs_vtt_url) {
              // VTT subtitles are typically in the HLS manifest itself
              // so no separate subtitle track needed
            }
          }
        }
      }
    }

    return { sources: results, subtitles };
  } catch (_) {
    return null;
  }
}

/**
 * Resolve hdstream4u.com embed into direct HLS m3u8 stream.
 * Uses JWPlayer with p,a,c,k packed JavaScript.
 */
async function resolveHDStream4u(fileUrl) {
  try {
    const activeBase = await resolveActiveBaseUrl();
    // Convert file URL to embed URL
    let embedUrl = fileUrl;
    if (fileUrl.includes("/file/")) {
      embedUrl = fileUrl.replace("/file/", "/embed/");
    }

    const res = await httpGet(embedUrl, {
      headers: {
        Referer: `${activeBase}/`,
      },
    });
    const html = typeof res.data === "string" ? res.data : "";
    if (!html) return null;

    // Unpack JWPlayer config
    const unpacked = unpackJWPlayer(html);
    if (!unpacked) return null;

    // Extract m3u8 URL from unpacked code
    const m3u8Match = unpacked.match(
      /["'](https?:\/\/[^"'\\]+\.m3u8[^"'\\]*?)["']/,
    );
    if (!m3u8Match) return null;

    const m3u8Url = m3u8Match[1]
      .replace(/\\u0026/g, "&")
      .replace(/\\&/g, "&");

    // Dynamically register stream and subrequest headers for the specific CDN host
    registerMediaHostHeaders(m3u8Url, "https://hdstream4u.com");

    // Extract subtitle VTT URL
    const subtitles = [];
    const vttMatch = unpacked.match(
      /["'](https?:\/\/[^"'\\]+\.vtt[^"'\\]*?)["']/,
    );
    if (vttMatch) {
      registerMediaHostHeaders(vttMatch[1], "https://hdstream4u.com");
      subtitles.push({
        lang: "English",
        url: vttMatch[1],
      });
    }

    return {
      sources: [
        {
          url: m3u8Url,
          quality: "720p / 480p (HLS)",
          name: "HDHub4u VidHide (HLS)",
          isM3U8: true,
          headers: {
            Referer: "https://hdstream4u.com/",
            Origin: "https://hdstream4u.com",
          },
        },
      ],
      subtitles,
    };
  } catch (_) {
    return null;
  }
}

// ────────────────────────────────────────────
//  fetchEpisodeSources
// ────────────────────────────────────────────

/**
 * Fetch playable stream sources for a movie or episode.
 * @param {string} episodeId - Post slug or "slug::epN" for series episodes
 * @param {string|null} category
 */
async function fetchEpisodeSources(episodeId, category = null) {
  installStreamProxyInterceptor();
  const sources = [];
  const subtitles = [];

  try {
    const activeBase = await resolveActiveBaseUrl();
    const cleanId = cleanSlug(episodeId);
    if (!cleanId) return { sources, subtitles };

    // Register stream headers for StrawVerse proxy & MPV player
    if (typeof _global.registerStreamHeaders === "function") {
      _global.registerStreamHeaders("playdrive.vip", {
        Referer: `${activeBase}/`,
        Origin: activeBase,
      });
      _global.registerStreamHeaders("play4u.org", {
        Referer: `${activeBase}/`,
        Origin: activeBase,
      });
      _global.registerStreamHeaders("gothamnet.vip", {
        Referer: "https://playdrive.vip/",
        Origin: "https://playdrive.vip",
      });
      _global.registerStreamHeaders("uprising.best", {
        Referer: "https://play4u.org/",
        Origin: "https://play4u.org",
      });
      _global.registerStreamHeaders("hdstream4u.com", {
        Referer: `${activeBase}/`,
      });
      _global.registerStreamHeaders("acek-cdn.com", {
        Referer: "https://hdstream4u.com/",
        Origin: "https://hdstream4u.com",
      });
      _global.registerStreamHeaders("radiantgroveproduction.cfd", {
        Referer: "https://hdstream4u.com/",
        Origin: "https://hdstream4u.com",
      });
    }

    if (typeof _global.registerSubrequestHeaders === "function") {
      _global.registerSubrequestHeaders("gothamnet.vip", {
        Referer: "https://playdrive.vip/",
        Origin: "https://playdrive.vip",
      });
      _global.registerSubrequestHeaders("uprising.best", {
        Referer: "https://play4u.org/",
        Origin: "https://play4u.org",
      });
      _global.registerSubrequestHeaders("acek-cdn.com", {
        Referer: "https://hdstream4u.com/",
        Origin: "https://hdstream4u.com",
      });
      _global.registerSubrequestHeaders("radiantgroveproduction.cfd", {
        Referer: "https://hdstream4u.com/",
        Origin: "https://hdstream4u.com",
      });
    }

    // Determine if this is a per-episode ID (slug::epN)
    let postSlug = cleanId;
    let episodeNum = null;
    const epSplit = cleanId.split("::");
    if (epSplit.length === 2 && epSplit[1].startsWith("ep")) {
      postSlug = epSplit[0];
      episodeNum = parseInt(epSplit[1].replace("ep", ""), 10);
    }

    // Fetch the detail page to find watch links
    const targetUrl = `${activeBase}/${postSlug}/`;
    const res = await httpGet(targetUrl, {
      headers: { Referer: `${activeBase}/` },
    });
    const html = typeof res.data === "string" ? res.data : "";
    if (!html) return { sources, subtitles };

    const $ = cheerio.load(html);

    let playdriveUrl = null;
    let hdstreamUrl = null;

    if (episodeNum) {
      // Per-episode: find the specific episode's links
      let currentEp = null;
      $("h2, h3, h4, p").each((_, el) => {
        const text = $(el).text().trim();
        const epMatch = text.match(/EP[iI]SODE\s*(\d+)/i);
        if (epMatch) {
          currentEp = parseInt(epMatch[1], 10);
        }

        if (currentEp === episodeNum) {
          $(el).find("a").each((_, a) => {
            const href = $(a).attr("href") || "";
            if (href.includes("hdstream4u.com") && !hdstreamUrl) {
              hdstreamUrl = href;
            }
            if (
              (href.includes("playdrive.vip") ||
                href.includes("play4u.org")) &&
              !playdriveUrl
            ) {
              playdriveUrl = href;
            }
          });
        }
      });
    } else {
      // Movie or batch: use the first playdrive/play4u/hdstream link found
      playdriveUrl =
        $('a[href*="playdrive.vip"], a[href*="play4u.org"]')
          .first()
          .attr("href") || null;
      hdstreamUrl =
        $('a[href*="hdstream4u.com"]').first().attr("href") || null;
    }

    // 1. Try PlayDrive first (best quality: multi-audio, multi-quality HLS)
    if (playdriveUrl) {
      const pdResult = await resolvePlayDrive(playdriveUrl);
      if (pdResult) {
        for (const s of pdResult.sources) {
          if (!sources.some((x) => x.url === s.url)) {
            sources.push(s);
          }
        }
        for (const sub of pdResult.subtitles || []) {
          if (!subtitles.some((x) => x.url === sub.url)) {
            subtitles.push(sub);
          }
        }
      }
    }

    // 2. Try HDStream4u as backup (single audio HLS)
    if (hdstreamUrl) {
      const hsResult = await resolveHDStream4u(hdstreamUrl);
      if (hsResult) {
        for (const s of hsResult.sources) {
          if (!sources.some((x) => x.url === s.url)) {
            sources.push(s);
          }
        }
        for (const sub of hsResult.subtitles || []) {
          if (!subtitles.some((x) => x.url === sub.url)) {
            subtitles.push(sub);
          }
        }
      }
    }

    return { sources, subtitles };
  } catch (err) {
    return { sources, subtitles };
  }
}

// ────────────────────────────────────────────
//  fetchRecentEpisodes — Homepage WordPress
// ────────────────────────────────────────────

/**
 * Fetch recently posted movies/shows from HDHub4u homepage.
 * @param {number|object} page
 */
async function fetchRecentEpisodes(page = 1) {
  const pageNum = normalizePage(page);

  const results = [];
  const seenIds = new Set();
  let hasNext = false;
  let totalPages = 974; // HDHub4u has ~974 pages

  try {
    const activeBase = await resolveActiveBaseUrl();
    const targetUrl =
      pageNum === 1 ? `${activeBase}/` : `${activeBase}/page/${pageNum}/`;

    const res = await httpGet(targetUrl, {
      headers: { Referer: `${activeBase}/` },
    });
    const html = typeof res.data === "string" ? res.data : "";
    if (!html) {
      return {
        results,
        hasNextPage: false,
        currentPage: pageNum,
        current_page: pageNum,
        page: pageNum,
        totalPages: 0,
      };
    }

    const $ = cheerio.load(html);

    // Check for next page
    if ($('a.page-numbers[href*="/page/"]').length > 0) {
      hasNext = true;
    }

    // Parse movie/show listings from <li class="thumb ..."> elements
    $("li.thumb").each((_, el) => {
      const $item = $(el);

      // Find the first <a> link in the item
      const href = $item.find("a").first().attr("href") || "";
      const slug = cleanSlug(href);
      if (!slug || seenIds.has(slug)) return;
      seenIds.add(slug);

      // Title from figcaption > a > p
      let title = $item.find("figcaption p").first().text().trim();
      if (!title) {
        title =
          $item.find("a").first().attr("aria-label") ||
          $item.find("a").first().attr("title") ||
          "";
      }
      title = decodeHtmlEntities(title).trim();

      // Image from figure img
      const img =
        $item.find("img").attr("data-src") ||
        $item.find("img").attr("src") ||
        null;

      const year = extractYear(title);
      const series = isSeries(title, slug);

      results.push({
        id: slug,
        title: title || slug,
        image: img,
        type: series ? "TV" : "Movie",
        subDub: "Dub",
        releaseYear: year,
        status: series ? "Ongoing" : "Completed",
      });
    });

    return {
      results,
      hasNextPage: hasNext,
      currentPage: pageNum,
      current_page: pageNum,
      page: pageNum,
      totalPages,
    };
  } catch (err) {
    return {
      results: [],
      hasNextPage: false,
      currentPage: pageNum,
      current_page: pageNum,
      page: pageNum,
      totalPages: 0,
    };
  }
}

// ────────────────────────────────────────────
//  Dynamic Stream Headers Hook
// ────────────────────────────────────────────

/**
 * Dynamic headers hook used by StrawVerse stream proxy for segments and playlists.
 */
function getHeaders(targetUrl) {
  if (!targetUrl) return {};
  try {
    const u = new URL(targetUrl);
    if (u.pathname.startsWith("/range/") || u.pathname.includes("/range/")) {
      return {
        Referer: "https://playdrive.vip/",
        Origin: "https://playdrive.vip",
      };
    }
    if (
      u.hostname.includes("acek-cdn") ||
      u.hostname.includes("dramiyos-cdn") ||
      u.pathname.includes("/hls2/")
    ) {
      return {
        Referer: "https://hdstream4u.com/",
        Origin: "https://hdstream4u.com",
      };
    }
  } catch (_) {}
  return {};
}

// ────────────────────────────────────────────
//  Module Export
// ────────────────────────────────────────────

module.exports = {
  name: "hdhub4u",
  version: "1.0.11",
  get baseUrl() {
    return baseUrl;
  },
  headerRules,
  subrequestHeaders,
  bypassDomains,
  getHeaders,
  SearchAnime,
  SearchMovie: SearchAnime,
  SearchMovies: SearchAnime,
  searchMovies: SearchAnime,
  AnimeInfo,
  MovieInfo: AnimeInfo,
  fetchMovieInfo: AnimeInfo,
  fetchEpisode,
  fetchEpisodeSources,
  fetchMovieSources: fetchEpisodeSources,
  fetchRecentEpisodes,
  latestMovies: fetchRecentEpisodes,
  fetchTrending: fetchRecentEpisodes,
};
