// Store detection and catalog fetchers for Shopify (/products.json) and WooCommerce (Store API). Public, logged-out endpoints only.
import { fetchJson, htmlToText, toIso, sleep, HttpError } from './util.js';

/** Normalize user input into { origin, domain, collection? }. */
export function parseStore(raw) {
    const input = String(raw || '').trim();
    if (!input) return { error: 'empty entry', input };
    let url;
    try {
        url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    } catch {
        return { error: `not a URL or domain: ${input}`, input };
    }
    if (!url.hostname.includes('.')) return { error: `not a URL or domain: ${input}`, input };
    const parts = url.pathname.split('/').filter(Boolean);
    const ci = parts.indexOf('collections');
    const collection = ci >= 0 && parts[ci + 1] && parts[ci + 1] !== 'all' ? parts[ci + 1] : null;
    return { origin: `https://${url.hostname.toLowerCase()}`, domain: url.hostname.toLowerCase().replace(/^www\./, ''), collection, input };
}

/** Returns 'shopify' | 'woocommerce' | null. Order: forced platform, Shopify probe, Woo probe. */
export async function detectPlatform(store, forced) {
    if (forced === 'shopify' || forced === 'woocommerce') return forced;
    try {
        const d = await fetchJson(`${store.origin}/products.json?limit=1`, { retries: 1 });
        if (d && Array.isArray(d.products)) return 'shopify';
    } catch { /* not shopify or blocked */ }
    try {
        const d = await fetchJson(`${store.origin}/wp-json/wc/store/v1/products?per_page=1`, { retries: 1 });
        if (Array.isArray(d)) return 'woocommerce';
    } catch { /* not woo or blocked */ }
    return null;
}

const num = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};

// ---------- Shopify: /products.json?limit=250&page=N (or /collections/<handle>/products.json)
export async function shopify(store, { maxProducts, includeDescription, level }) {
    let currency = null;
    try {
        currency = (await fetchJson(`${store.origin}/meta.json`, { retries: 1 }))?.currency || null;
    } catch { /* optional */ }
    const base = store.collection ? `${store.origin}/collections/${encodeURIComponent(store.collection)}/products.json` : `${store.origin}/products.json`;
    const products = [];
    let truncated = false;
    for (let page = 1; page <= 200; page++) {
        const d = await fetchJson(`${base}?limit=250&page=${page}`);
        const batch = d?.products || [];
        if (!batch.length) break;
        products.push(...batch);
        if (products.length >= maxProducts) { truncated = true; break; }
        if (batch.length < 250) break;
        await sleep(600);
    }
    const rows = [];
    for (const p of products.slice(0, maxProducts)) {
        const url = `${store.origin}/products/${p.handle}`;
        const image = p.images?.[0]?.src || null;
        const desc = includeDescription ? htmlToText(p.body_html) : undefined;
        const tags = Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(',').map((t) => t.trim()).filter(Boolean);
        const variants = p.variants || [];
        const common = {
            platform: 'shopify', store: store.domain, productId: String(p.id), title: p.title, vendor: p.vendor || null,
            productType: p.product_type || null, categories: p.product_type ? [p.product_type] : [], tags, currency,
            createdAt: toIso(p.created_at), updatedAt: toIso(p.updated_at), publishedAt: toIso(p.published_at),
            ...(includeDescription ? { descriptionText: desc } : {}),
        };
        if (level === 'product') {
            const prices = variants.map((v) => num(v.price)).filter((x) => x !== null);
            const compares = variants.map((v) => num(v.compare_at_price)).filter((x) => x !== null);
            const price = prices.length ? Math.min(...prices) : null;
            rows.push({
                ...common, key: String(p.id), variantId: null, variantTitle: null, sku: variants[0]?.sku || null,
                price, priceMax: prices.length ? Math.max(...prices) : null, compareAtPrice: compares.length ? Math.max(...compares) : null,
                available: variants.some((v) => v.available), variantCount: variants.length, url, image,
            });
            continue;
        }
        for (const v of variants) {
            const price = num(v.price);
            const compare = num(v.compare_at_price);
            rows.push({
                ...common, key: String(v.id), variantId: String(v.id),
                variantTitle: v.title && v.title !== 'Default Title' ? v.title : null, sku: v.sku || null,
                price, priceMax: null, compareAtPrice: compare && price !== null && compare > price ? compare : null,
                available: v.available === true, variantCount: variants.length,
                url: `${url}?variant=${v.id}`, image: v.featured_image?.src || image,
            });
        }
    }
    return { rows, complete: !truncated };
}

// ---------- WooCommerce Store API: /wp-json/wc/store/v1/products?per_page=100&page=N
export async function woocommerce(store, { maxProducts, includeDescription }) {
    const products = [];
    let truncated = false;
    for (let page = 1; page <= 500; page++) {
        let batch;
        try {
            batch = await fetchJson(`${store.origin}/wp-json/wc/store/v1/products?per_page=100&page=${page}${store.collection ? `&category=${encodeURIComponent(store.collection)}` : ''}`);
        } catch (err) {
            if (err instanceof HttpError && err.status === 400 && page > 1) break; // past the last page
            throw err;
        }
        if (!Array.isArray(batch) || !batch.length) break;
        products.push(...batch);
        if (products.length >= maxProducts) { truncated = true; break; }
        if (batch.length < 100) break;
        await sleep(600);
    }
    const rows = products.slice(0, maxProducts).map((p) => {
        const pr = p.prices || {};
        const div = 10 ** (Number(pr.currency_minor_unit) || 0);
        const money = (v) => (num(v) === null ? null : Math.round((num(v) / div) * 100) / 100);
        const price = money(pr.price);
        const regular = money(pr.regular_price);
        const range = pr.price_range ? { min: money(pr.price_range.min_amount), max: money(pr.price_range.max_amount) } : null;
        return {
            platform: 'woocommerce', store: store.domain, key: String(p.id), productId: String(p.id), variantId: null, variantTitle: null,
            title: htmlToText(p.name), vendor: p.brands?.[0]?.name || null, productType: p.type || null,
            categories: (p.categories || []).map((c) => htmlToText(c.name)), tags: (p.tags || []).map((t) => t.name),
            sku: p.sku || null, currency: pr.currency_code || null,
            price: range ? range.min : price, priceMax: range ? range.max : null,
            compareAtPrice: regular !== null && price !== null && regular > price ? regular : null,
            available: p.is_in_stock === true, lowStockRemaining: p.low_stock_remaining ?? null,
            variantCount: Array.isArray(p.variations) ? p.variations.length : 0,
            averageRating: num(p.average_rating), reviewCount: num(p.review_count),
            url: p.permalink || null, image: p.images?.[0]?.src || null,
            createdAt: null, updatedAt: null, publishedAt: null,
            ...(includeDescription ? { descriptionText: htmlToText(p.description || p.short_description) } : {}),
        };
    });
    return { rows, complete: !truncated };
}

export const FETCHERS = { shopify, woocommerce };
