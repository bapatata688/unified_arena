import crypto from 'node:crypto';
import zlib from 'node:zlib';

const MIN_COMPRESS_BYTES = 1024;
const BROTLI_OPTIONS = {
  params: {
    [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
  },
};

const NON_COMPRESSIBLE_EXACT_TYPES = new Set([
  'text/event-stream',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export function computeWeakETag(payload) {
  const buf = Buffer.isBuffer(payload)
    ? payload
    : typeof payload === 'string'
      ? Buffer.from(payload, 'utf8')
      : Buffer.from(JSON.stringify(payload), 'utf8');
  const hashPrefix = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24);
  return `W/"${hashPrefix}"`;
}

function stripWeakPrefix(etagToken) {
  const trimmed = String(etagToken || '').trim();
  if (trimmed.startsWith('W/') || trimmed.startsWith('w/')) {
    return trimmed.slice(2).trim();
  }
  return trimmed;
}

export function ifNoneMatchMatches(headerValue, currentETag) {
  if (!headerValue || typeof headerValue !== 'string' || !currentETag) {
    return false;
  }
  const trimmed = headerValue.trim();
  if (!trimmed) return false;
  if (trimmed === '*') return true;

  const targetOpaque = stripWeakPrefix(currentETag);
  const tokens = trimmed.match(/(?:W\/|w\/)?"(?:[^"\\]|\\.)*"|\*/g);
  if (!tokens) {
    return trimmed
      .split(',')
      .map((t) => stripWeakPrefix(t))
      .some((t) => t === '*' || t === targetOpaque);
  }
  return tokens.some((tok) => tok === '*' || stripWeakPrefix(tok) === targetOpaque);
}

export function selectEncoding(acceptEncodingHeader) {
  if (!acceptEncodingHeader || typeof acceptEncodingHeader !== 'string') {
    return null;
  }

  const weights = new Map();
  for (const rawPart of acceptEncodingHeader.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;
    const [rawCoding, ...params] = part.split(';');
    const coding = rawCoding.trim().toLowerCase();
    if (!coding) continue;

    let q = 1.0;
    for (const p of params) {
      const eqIdx = p.indexOf('=');
      if (eqIdx === -1) continue;
      const key = p.slice(0, eqIdx).trim().toLowerCase();
      const val = p.slice(eqIdx + 1).trim();
      if (key === 'q') {
        const parsed = Number(val);
        q = Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0;
      }
    }
    weights.set(coding, q);
  }

  const wildcardQ = weights.has('*') ? weights.get('*') : 0;
  const brQ = weights.has('br') ? weights.get('br') : 0;
  const gzipQ = weights.has('gzip') ? weights.get('gzip') : wildcardQ;

  if (brQ <= 0 && gzipQ <= 0) {
    return null;
  }
  if (brQ > 0 && brQ >= gzipQ) {
    return 'br';
  }
  if (gzipQ > 0) {
    return 'gzip';
  }
  return 'br';
}

export function isNonCompressibleContentType(contentType) {
  if (!contentType) return false;
  const mime = String(contentType).split(';')[0].trim().toLowerCase();
  if (!mime) return false;
  if (NON_COMPRESSIBLE_EXACT_TYPES.has(mime)) return true;
  if (mime.startsWith('font/')) return true;
  return false;
}

export function appendVaryAcceptEncoding(res) {
  if (res.headersSent) return;
  const existing = res.getHeader('Vary');
  if (!existing) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  const existingList = Array.isArray(existing)
    ? existing.join(',').split(',')
    : String(existing).split(',');
  const normalized = existingList.map((v) => v.trim()).filter(Boolean);
  if (normalized.some((v) => v === '*' || v.toLowerCase() === 'accept-encoding')) {
    return;
  }
  normalized.push('Accept-Encoding');
  res.setHeader('Vary', normalized.join(', '));
}

export function sendWithETag(req, res, payload, { cacheControl, contentType } = {}) {
  const isBuffer = Buffer.isBuffer(payload);
  const isString = typeof payload === 'string';
  const bodyBuf = isBuffer
    ? payload
    : isString
      ? Buffer.from(payload, 'utf8')
      : Buffer.from(JSON.stringify(payload), 'utf8');

  const resolvedType =
    contentType ||
    res.getHeader('Content-Type') ||
    (isBuffer ? 'application/octet-stream' : isString ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8');

  if (cacheControl) {
    res.setHeader('Cache-Control', cacheControl);
  }
  appendVaryAcceptEncoding(res);

  const etag = computeWeakETag(bodyBuf);
  res.setHeader('ETag', etag);

  if (ifNoneMatchMatches(req.headers['if-none-match'], etag)) {
    res.removeHeader('Content-Encoding');
    res.removeHeader('Content-Length');
    res.status(304);
    return res.end();
  }

  res.setHeader('Content-Type', resolvedType);
  res.setHeader('Content-Length', bodyBuf.length);
  return res.end(bodyBuf);
}

function toBuffer(chunk, encoding) {
  if (chunk === undefined || chunk === null) return null;
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  return Buffer.from(String(chunk), typeof encoding === 'string' ? encoding : 'utf8');
}

export function httpCompressionMiddleware() {
  return function compressionHandler(req, res, next) {
    const origWrite = res.write;
    const origEnd = res.end;
    const origWriteHead = res.writeHead;

    let chunks = [];
    let passthru = false;
    let ended = false;
    let deferredStatusMessage;

    function isNegotiable() {
      if (res.headersSent) return false;
      if (req.method === 'HEAD') return false;
      if (res.statusCode === 204 || res.statusCode === 304 || res.statusCode === 206) {
        return false;
      }
      if (res.getHeader('Content-Encoding')) return false;
      if (res.getHeader('Content-Range')) return false;
      if (isNonCompressibleContentType(res.getHeader('Content-Type'))) return false;
      return true;
    }

    function restoreAndFlushPassthru() {
      passthru = true;
      res.writeHead = origWriteHead;
      if (deferredStatusMessage !== undefined && !res.headersSent) {
        res.statusMessage = deferredStatusMessage;
      }
    }

    res.writeHead = function wrappedWriteHead(statusCode, statusMessage, headers) {
      let msg = statusMessage;
      let hdrs = headers;
      if (typeof statusMessage === 'object' && statusMessage !== null) {
        hdrs = statusMessage;
        msg = undefined;
      }
      res.statusCode = statusCode;
      if (typeof msg === 'string') {
        res.statusMessage = msg;
        deferredStatusMessage = msg;
      }
      if (hdrs && typeof hdrs === 'object') {
        for (const [k, v] of Object.entries(hdrs)) {
          if (v !== undefined) {
            res.setHeader(k, v);
          }
        }
      }
      if (!isNegotiable()) {
        restoreAndFlushPassthru();
        return origWriteHead.apply(res, arguments);
      }
      return res;
    };

    res.write = function wrappedWrite(chunk, encoding, callback) {
      let enc = encoding;
      let cb = callback;
      if (typeof encoding === 'function') {
        cb = encoding;
        enc = undefined;
      }

      if (ended || passthru) {
        return origWrite.apply(res, arguments);
      }

      if (!isNegotiable()) {
        restoreAndFlushPassthru();
        if (chunks.length > 0) {
          for (const buffered of chunks) {
            origWrite.call(res, buffered);
          }
          chunks = [];
        }
        return origWrite.apply(res, arguments);
      }

      const buf = toBuffer(chunk, enc);
      if (buf && buf.length > 0) {
        chunks.push(buf);
      }
      if (typeof cb === 'function') {
        cb();
      }
      return true;
    };

    res.end = function wrappedEnd(chunk, encoding, callback) {
      let chunkArg = chunk;
      let enc = encoding;
      let cb = callback;
      if (typeof chunk === 'function') {
        cb = chunk;
        chunkArg = undefined;
        enc = undefined;
      } else if (typeof encoding === 'function') {
        cb = encoding;
        enc = undefined;
      }

      if (ended) {
        res.writeHead = origWriteHead;
        return origEnd.apply(res, arguments);
      }
      ended = true;

      if (passthru) {
        res.writeHead = origWriteHead;
        return origEnd.apply(res, arguments);
      }

      const finalBuf = toBuffer(chunkArg, enc);
      if (finalBuf && finalBuf.length > 0) {
        chunks.push(finalBuf);
      }

      const bodyBuf =
        chunks.length === 0
          ? Buffer.alloc(0)
          : chunks.length === 1
            ? chunks[0]
            : Buffer.concat(chunks);
      chunks = [];

      if (!isNegotiable()) {
        res.writeHead = origWriteHead;
        if (bodyBuf.length === 0) {
          return cb ? origEnd.call(res, cb) : origEnd.call(res);
        }
        return cb ? origEnd.call(res, bodyBuf, cb) : origEnd.call(res, bodyBuf);
      }

      appendVaryAcceptEncoding(res);

      const encodingChoice = selectEncoding(req.headers['accept-encoding']);
      if (encodingChoice && bodyBuf.length >= MIN_COMPRESS_BYTES) {
        try {
          const compressed =
            encodingChoice === 'br'
              ? zlib.brotliCompressSync(bodyBuf, BROTLI_OPTIONS)
              : zlib.gzipSync(bodyBuf);

          res.removeHeader('Content-Length');
          res.setHeader('Content-Encoding', encodingChoice);
          res.setHeader('Content-Length', compressed.length);
          res.writeHead = origWriteHead;
          return cb ? origEnd.call(res, compressed, cb) : origEnd.call(res, compressed);
        } catch {
          // Fall back to uncompressed response if compression fails
        }
      }

      res.writeHead = origWriteHead;
      if (bodyBuf.length === 0) {
        return cb ? origEnd.call(res, cb) : origEnd.call(res);
      }
      return cb ? origEnd.call(res, bodyBuf, cb) : origEnd.call(res, bodyBuf);
    };

    next();
  };
}
