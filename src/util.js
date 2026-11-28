// Shared helpers: HTTP with retries, HTML to text, contact redaction, salary parsing.
import https from 'node:https';
import zlib from 'node:zlib';

const UA = 'Mozilla/5.0 (compatible; store-price-monitor/0.1; +https://apify.com)';

export class HttpError extends Error {
    constructor(status, url) {
        super(`HTTP ${status} for ${url}`);
        this.status = status;
        this.url = url;
    }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Minimal HTTP client (node:https, plain headers like curl). Some job boards reject undici fetch's default headers. */
function request(url, { method, body, timeoutMs }) {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const req = https.request(url, {
            method,
            headers: {
                'User-Agent': UA,
                Accept: 'application/json',
                'Accept-Encoding': 'gzip, deflate',
                ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
            },
            timeout: timeoutMs,
        }, (res) => {
            const enc = res.headers['content-encoding'];
            const stream = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'deflate' ? res.pipe(zlib.createInflate()) : res;
            const chunks = [];
            stream.on('data', (c) => chunks.push(c));
            stream.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
            stream.on('error', reject);
        });
        req.on('timeout', () => req.destroy(new Error(`timeout after ${timeoutMs} ms: ${url}`)));
        req.on('error', reject);
        req.end(payload || undefined);
    });
}

/** GET/POST JSON with timeout and retry on 429/5xx/network errors. 4xx (except 429) is not retried. */
export async function fetchJson(url, { method = 'GET', body, retries = 4, timeoutMs = 30000 } = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            let res = await request(url, { method, body, timeoutMs });
            let target = url;
            for (let hops = 0; hops < 5 && [301, 302, 303, 307, 308].includes(res.status) && res.headers.location; hops++) {
                target = new URL(res.headers.location, target).toString();
                const keep = res.status === 307 || res.status === 308;
                res = await request(target, { method: keep ? method : 'GET', body: keep ? body : undefined, timeoutMs });
            }
            if (res.status >= 200 && res.status < 300) {
                try {
                    return JSON.parse(res.text);
                } catch {
                    throw new HttpError(422, `${target} (response is not JSON)`);
                }
            }
            if (res.status >= 400 && res.status < 500 && res.status !== 429) {
                throw new HttpError(res.status, url);
            }
            lastErr = new HttpError(res.status, url);
            const retryAfter = Number(res.headers['retry-after']);
            await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt);
        } catch (err) {
            if (err instanceof HttpError && err.status < 500 && err.status !== 429) throw err;
            lastErr = err;
            await sleep(1000 * 2 ** attempt);
        }
    }
    throw lastErr;
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£' };

export function decodeEntities(s) {
    if (!s) return '';
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') {
            const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : m;
        }
        return NAMED[e.toLowerCase()] ?? m;
    });
}

/** HTML (possibly entity-escaped, as Greenhouse returns it) to readable plain text. */
export function htmlToText(html) {
    if (!html) return '';
    let s = html;
    if (/&lt;\w/.test(s)) s = decodeEntities(s); // Greenhouse double-encodes
    s = s
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
        .replace(/<li[^>]*>/gi, '\n- ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/li>/gi, '')
        .replace(/<\/(p|div|h[1-6]|ul|ol|tr|section)>/gi, '\n')
        .replace(/<[^>]+>/g, '');
    s = decodeEntities(s);
    return s
        .replace(/[ \t ]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

export function cleanText(s) {
    if (!s) return '';
    return s.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function decodeHtml(html) {
    if (!html) return '';
    return /&lt;\w/.test(html) ? decodeEntities(html) : html;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Phone-like sequences: 9+ digits with common separators; avoids salary figures like 120,000.
const PHONE_RE = /(?<![\w$€£])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{2,4}[\s.-]\d{3,4}[\s.-]\d{3,4}(?![\w])/g;

/** Remove personal contact details (emails, phone numbers) from free text. */
export function redactContacts(text) {
    if (!text) return text;
    return text.replace(EMAIL_RE, '[email removed]').replace(PHONE_RE, (m) => (m.replace(/\D/g, '').length >= 9 ? '[phone removed]' : m));
}

const MULT = { k: 1e3, K: 1e3, m: 1e6, M: 1e6 };
const CUR = { $: 'USD', '€': 'EUR', '£': 'GBP' };

/** Best-effort salary range from text like "$120,000 - $150,000" or "$207K – $285K". */
export function parseSalaryText(text) {
    if (!text) return null;
    const m = text.match(/([$€£])\s?(\d[\d,.]*)\s?([kKmM])?\s*(?:-|–|—|to)\s*[$€£]?\s?(\d[\d,.]*)\s?([kKmM])?(?:\s*(?:\/|per)\s*(hour|hr|year|yr|annum|month))?/);
    if (!m) return null;
    const num = (v, mult) => {
        const n = parseFloat(v.replace(/,/g, ''));
        return Number.isFinite(n) ? Math.round(n * (MULT[mult] ?? 1)) : null;
    };
    const min = num(m[2], m[3]);
    const max = num(m[4], m[5] ?? m[3]);
    if (!min || !max || max < min) return null;
    const unit = (m[6] || '').toLowerCase();
    const interval = unit.startsWith('h') ? 'hour' : unit.startsWith('mo') ? 'month' : max < 1000 ? 'hour' : 'year';
    return { min, max, currency: CUR[m[1]] ?? null, interval, source: 'text' };
}

export function toIso(v) {
    if (v === null || v === undefined || v === '') return null;
    const d = typeof v === 'number' ? new Date(v) : new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Workday "Posted Today" / "Posted 3 Days Ago" / "Posted 30+ Days Ago" to an ISO date (approximate). */
export function workdayPostedToIso(postedOn, now = new Date()) {
    if (!postedOn) return { iso: null, approximate: true };
    const s = postedOn.toLowerCase();
    let days = null;
    if (s.includes('today')) days = 0;
    else if (s.includes('yesterday')) days = 1;
    else {
        const m = s.match(/(\d+)\+?\s*day/);
        if (m) days = Number(m[1]);
    }
    if (days === null) return { iso: null, approximate: true };
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - days);
    return { iso: d.toISOString(), approximate: true, plus: s.includes('+') };
}

export async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let i = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (i < items.length) {
            const idx = i++;
            out[idx] = await fn(items[idx], idx);
        }
    });
    await Promise.all(workers);
    return out;
}

export { sleep };
