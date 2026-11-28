#!/usr/bin/env node
// MCP server (stdio): products, prices and stock from any Shopify or WooCommerce store, plus a price/stock change feed.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseStore, detectPlatform, FETCHERS } from './lib/sources.js';
import { buildFilter, diff } from './lib/feed.js';
import { mapLimit } from './lib/util.js';

const VERSION = '0.1.0';
const STATE_DIR = process.env.STORE_PRICE_MCP_STATE_DIR || path.join(os.homedir(), '.cache', 'store-price-mcp');

const filterShape = {
    keywords: z.array(z.string()).optional().describe('Keep products whose title or a tag contains any of these.'),
    excludeKeywords: z.array(z.string()).optional(),
    vendors: z.array(z.string()).optional(),
    categories: z.array(z.string()).optional().describe('Category, product type or tag contains any of these.'),
    minPrice: z.number().optional(),
    maxPrice: z.number().optional(),
    onlyInStock: z.boolean().optional(),
    onlyOnSale: z.boolean().optional(),
};

const slim = (r) => Object.fromEntries(Object.entries({
    store: r.store, platform: r.platform, title: r.title, variant: r.variantTitle, sku: r.sku, vendor: r.vendor,
    price: r.price, priceMax: r.priceMax, compareAtPrice: r.compareAtPrice, currency: r.currency, available: r.available,
    categories: r.categories?.length ? r.categories.slice(0, 4) : null, url: r.url,
}).filter(([, v]) => v !== null && v !== undefined && v !== ''));

async function loadStore(raw, level, maxProducts) {
    const s = parseStore(raw);
    if (s.error) return { input: raw, error: s.error };
    const platform = await detectPlatform(s, 'auto');
    if (!platform) return { input: raw, store: s.domain, error: 'not a public Shopify or WooCommerce catalog, or the store blocks automated access' };
    try {
        const { rows, complete } = await FETCHERS[platform](s, { maxProducts, includeDescription: false, level });
        return { input: raw, s, platform, rows, complete };
    } catch (err) {
        return { input: raw, store: s.domain, platform, error: err.status ? `HTTP ${err.status}: the store blocks automated access or the endpoint is disabled` : err.message };
    }
}

const json = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });
const server = new McpServer({ name: 'store-price-monitor', version: VERSION });

server.registerTool('get_store_products', {
    title: 'Get products and prices from a Shopify or WooCommerce store',
    description: 'Read the public catalog of any Shopify or WooCommerce store (auto-detected): title, variant, SKU, vendor, price, compare-at (sale) price, currency, in stock, URL. Add /collections/<handle> to a Shopify URL for one collection. Results are sorted cheapest first unless sort is set.',
    inputSchema: {
        store: z.string().describe('Store URL or domain, e.g. https://www.allbirds.com or scrubdaddy.com'),
        ...filterShape,
        level: z.enum(['product', 'variant']).optional().describe('One row per product (default) or per variant (Shopify sizes/colours).'),
        sort: z.enum(['price_asc', 'price_desc', 'discount_desc', 'newest']).optional(),
        limit: z.number().int().min(1).max(200).optional().describe('Max rows returned (default 30).'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
}, async (a) => {
    const r = await loadStore(a.store, a.level === 'variant' ? 'variant' : 'product', 5000);
    if (r.error) return json(r);
    let rows = r.rows.filter(buildFilter(a));
    const disc = (x) => (x.compareAtPrice && x.price ? (x.compareAtPrice - x.price) / x.compareAtPrice : 0);
    const sorters = { price_asc: (x, y) => (x.price ?? 1e12) - (y.price ?? 1e12), price_desc: (x, y) => (y.price ?? -1) - (x.price ?? -1), discount_desc: (x, y) => disc(y) - disc(x), newest: (x, y) => (Date.parse(y.publishedAt || 0) || 0) - (Date.parse(x.publishedAt || 0) || 0) };
    rows.sort(sorters[a.sort || 'price_asc']);
    const limit = a.limit ?? 30;
    const prices = rows.map((x) => x.price).filter((p) => p !== null);
    return json({
        store: r.s.domain, platform: r.platform, currency: rows[0]?.currency ?? null, catalogRows: r.rows.length, matched: rows.length,
        inStockPct: rows.length ? Math.round((rows.filter((x) => x.available).length / rows.length) * 100) : null,
        onSalePct: rows.length ? Math.round((rows.filter((x) => x.compareAtPrice).length / rows.length) * 100) : null,
        priceRange: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null,
        returned: Math.min(limit, rows.length), products: rows.slice(0, limit).map(slim),
    });
});

server.registerTool('get_price_changes', {
    title: 'Price drops and stock changes since the last check',
    description: 'A price and stock monitor: compares the stores with the previous call that used the same watchName and returns only changes: new, price_drop, price_increase, back_in_stock, out_of_stock, updated, removed (with previous price and % change). The first call records a baseline. State is stored locally on this machine.',
    inputSchema: {
        watchName: z.string().min(1).max(60).describe('Name of this monitor, e.g. "competitor-sneakers". Reuse it to get changes since last time.'),
        stores: z.array(z.string()).min(1).max(20),
        changeTypes: z.array(z.enum(['new', 'price_drop', 'price_increase', 'back_in_stock', 'out_of_stock', 'updated', 'removed'])).optional().describe('Empty = all.'),
        ...filterShape,
        level: z.enum(['product', 'variant']).optional(),
        limit: z.number().int().min(1).max(200).optional().describe('Max changes returned (default 50).'),
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
}, async (a) => {
    const watch = a.watchName.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const file = path.join(STATE_DIR, `${watch}.json`);
    const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    const firstRun = Object.keys(state).length === 0;
    const wanted = new Set(a.changeTypes?.length ? a.changeTypes : ['new', 'price_drop', 'price_increase', 'back_in_stock', 'out_of_stock', 'updated', 'removed']);
    const match = buildFilter(a);
    const now = new Date().toISOString();
    const loaded = await mapLimit(a.stores, 3, (s) => loadStore(s, a.level === 'variant' ? 'variant' : 'product', 20000));
    const changes = [];
    const errors = [];
    for (const r of loaded) {
        if (r.error) { errors.push({ input: r.input, error: r.error }); continue; }
        const key = r.s.domain + (r.s.collection ? `_${r.s.collection}` : '');
        const d = diff(state[key] || null, r.rows, match, r.complete, now);
        state[key] = d.state;
        for (const x of d.results) {
            if (x.changeType === 'unchanged' || !wanted.has(x.changeType)) continue;
            const c = { change: x.changeType, ...slim(x.row) };
            if (x.previous && x.changeType !== 'new') {
                c.previousPrice = x.previous.price;
                if (x.previous.price && x.row.price !== null) c.priceChangePct = Math.round(((x.row.price - x.previous.price) / x.previous.price) * 10000) / 100;
            }
            changes.push(c);
        }
        if (wanted.has('removed')) for (const x of d.removed) changes.push({ change: 'removed', store: r.s.domain, title: x.title, url: x.url, previousPrice: x.price });
    }
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
    const order = ['price_drop', 'back_in_stock', 'out_of_stock', 'price_increase', 'removed', 'updated', 'new'];
    changes.sort((x, y) => order.indexOf(x.change) - order.indexOf(y.change));
    const limit = a.limit ?? 50;
    const counts = changes.reduce((acc, c) => ({ ...acc, [c.change]: (acc[c.change] || 0) + 1 }), {});
    return json({ watchName: watch, firstRun, checkedAt: now, counts, returned: Math.min(limit, changes.length), changes: changes.slice(0, limit), errors });
});

server.registerTool('detect_store_platform', {
    title: 'Is this store Shopify or WooCommerce?',
    description: 'Check whether a store exposes a public Shopify or WooCommerce catalog this server can read.',
    inputSchema: { store: z.string() },
    annotations: { readOnlyHint: true, openWorldHint: true },
}, async ({ store }) => {
    const s = parseStore(store);
    if (s.error) return json(s);
    return json({ store: s.domain, platform: await detectPlatform(s, 'auto') });
});

await server.connect(new StdioServerTransport());
