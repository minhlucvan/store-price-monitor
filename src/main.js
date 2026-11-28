import { Actor, log } from 'apify';
import { parseStore, detectPlatform, FETCHERS } from './sources.js';
import { buildFilter, diff, CHANGE_TYPES } from './feed.js';
import { mapLimit } from './util.js';

await Actor.init();

const input = (await Actor.getInput()) || {};
const forcedPlatform = (process.env.PLATFORM_DEFAULT || input.platform || 'auto').toLowerCase();
const mode = input.mode === 'changes' ? 'changes' : 'all';
const level = input.level === 'product' ? 'product' : 'variant';
const maxProducts = Math.max(1, Math.min(Number(input.maxProductsPerStore) || 5000, 50000));
const wanted = new Set((Array.isArray(input.changeTypes) && input.changeTypes.length ? input.changeTypes : CHANGE_TYPES).map(String));
const stateKey = String(input.stateKey || 'default').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 30) || 'default';

const raw = [...(input.stores || []), ...(input.startUrls || []).map((u) => (typeof u === 'string' ? u : u?.url))].filter(Boolean);
const stores = [];
const seen = new Set();
const inputErrors = [];
for (const r of raw) {
    const s = parseStore(r);
    if (s.error) { inputErrors.push(s.error); log.warning(s.error); continue; }
    const key = `${s.domain}${s.collection ? `_${s.collection}` : ''}`.replace(/[^a-zA-Z0-9!\-_.'()]/g, '-').slice(0, 200);
    if (seen.has(key)) continue;
    seen.add(key);
    stores.push({ ...s, key });
}
if (!stores.length) await Actor.fail(`No valid stores in input. ${inputErrors.join('; ') || 'Add store URLs, e.g. https://www.allbirds.com'}`);

const match = buildFilter(input);
const stateStore = await Actor.openKeyValueStore(`store-price-monitor-state-${stateKey}`);
const nowIso = new Date().toISOString();
const summary = { mode, level, startedAt: nowIso, stores: [], inputErrors, pushed: 0, chargeLimitReached: false };
let stop = false;

async function emit(items) {
    if (!items.length || stop) return 0;
    const res = await Actor.pushData(items, 'product');
    if (res?.eventChargeLimitReached) {
        stop = true;
        summary.chargeLimitReached = true;
        log.warning('Maximum charge per run reached; stopping.');
        return res.chargedCount ?? 0;
    }
    return items.length;
}

function shape(r) {
    const { row, changeType, previous, firstSeenAt } = r;
    const { key, ...rest } = row;
    const out = { id: `${row.platform}:${row.store}:${key}`, changeType, ...rest, firstSeenAt, scrapedAt: nowIso };
    if (previous && changeType !== 'new' && changeType !== 'unchanged') {
        out.previousPrice = previous.price;
        out.previousAvailable = previous.available;
        if (previous.price && row.price !== null) out.priceChangePct = Math.round(((row.price - previous.price) / previous.price) * 10000) / 100;
    }
    return out;
}

await mapLimit(stores, 3, async (store) => {
    if (stop) return;
    const rowInfo = { source: store.input, store: store.domain, platform: null, fetched: 0, matched: 0, pushed: 0, changes: {}, error: null };
    summary.stores.push(rowInfo);
    try {
        const platform = await detectPlatform(store, forcedPlatform);
        if (!platform) throw new Error('not a public Shopify or WooCommerce catalog (or the store blocks automated access)');
        rowInfo.platform = platform;
        const { rows, complete } = await FETCHERS[platform](store, { maxProducts, includeDescription: input.includeDescription === true, level });
        rowInfo.fetched = rows.length;
        const prev = await stateStore.getValue(store.key);
        const { results, removed, state } = diff(prev, rows, match, complete, nowIso);
        rowInfo.matched = results.length;
        for (const r of results) rowInfo.changes[r.changeType] = (rowInfo.changes[r.changeType] || 0) + 1;
        rowInfo.changes.removed = removed.length;

        let items = results
            .filter((r) => (mode === 'all' ? true : r.changeType !== 'unchanged' && wanted.has(r.changeType)))
            .map(shape);
        if (wanted.has('removed') && input.includeRemoved !== false) {
            items = items.concat(removed.map((x) => ({
                id: `${platform}:${store.domain}:${x.key}`, changeType: 'removed', platform, store: store.domain,
                title: x.title, url: x.url, previousPrice: x.price, firstSeenAt: x.firstSeenAt, removedAt: nowIso, scrapedAt: nowIso,
            })));
        }
        rowInfo.pushed = await emit(items);
        summary.pushed += rowInfo.pushed;
        // Undelivered changes are not marked as seen, so they arrive next run.
        const delivered = new Set(items.slice(0, rowInfo.pushed).map((i) => i.id));
        const prevItems = prev?.items || {};
        for (const r of results) {
            const id = `${r.row.platform}:${r.row.store}:${r.row.key}`;
            if (delivered.has(id) || r.changeType === 'unchanged') continue;
            if (prevItems[r.row.key]) state.items[r.row.key] = prevItems[r.row.key];
            else delete state.items[r.row.key];
        }
        for (const x of removed) if (!delivered.has(`${platform}:${store.domain}:${x.key}`) && prevItems[x.key]) state.items[x.key] = prevItems[x.key];
        if (!stop || rowInfo.pushed > 0) await stateStore.setValue(store.key, state);
        log.info(`${platform}:${store.domain} fetched ${rowInfo.fetched}, matched ${rowInfo.matched}, pushed ${rowInfo.pushed} ${JSON.stringify(rowInfo.changes)}`);
    } catch (err) {
        rowInfo.error = err.status ? `HTTP ${err.status}: the store blocks automated access or the catalog endpoint is disabled` : err.message;
        log.warning(`${store.domain} failed: ${rowInfo.error}`);
    }
});

summary.finishedAt = new Date().toISOString();
await Actor.setValue('OUTPUT', summary);
const failed = summary.stores.filter((s) => s.error).length;
if (failed === stores.length) await Actor.fail(`All ${failed} stores failed. See OUTPUT for details.`);
await Actor.exit(`Done: ${summary.pushed} items from ${stores.length - failed}/${stores.length} stores (${mode} mode).`);
