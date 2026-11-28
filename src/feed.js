// Filters and price/stock change detection against saved state.

export function buildFilter(input) {
    const lc = (a) => (Array.isArray(a) ? a : []).map((s) => String(s).toLowerCase().trim()).filter(Boolean);
    const keywords = lc(input.keywords);
    const exclude = lc(input.excludeKeywords);
    const vendors = lc(input.vendors);
    const cats = lc(input.categories);
    const minPrice = Number.isFinite(Number(input.minPrice)) && input.minPrice !== '' && input.minPrice !== null && input.minPrice !== undefined ? Number(input.minPrice) : null;
    const maxPrice = Number.isFinite(Number(input.maxPrice)) && input.maxPrice !== '' && input.maxPrice !== null && input.maxPrice !== undefined ? Number(input.maxPrice) : null;
    return (row) => {
        const title = `${row.title || ''} ${row.variantTitle || ''}`.toLowerCase();
        if (keywords.length && !keywords.some((k) => title.includes(k) || (row.tags || []).some((t) => t.toLowerCase() === k))) return false;
        if (exclude.length && exclude.some((k) => title.includes(k))) return false;
        if (vendors.length && !vendors.some((v) => (row.vendor || '').toLowerCase().includes(v))) return false;
        if (cats.length) {
            const hay = [...(row.categories || []), row.productType || '', ...(row.tags || [])].join(' | ').toLowerCase();
            if (!cats.some((c) => hay.includes(c))) return false;
        }
        if (minPrice !== null && (row.price === null || row.price < minPrice)) return false;
        if (maxPrice !== null && (row.price === null || row.price > maxPrice)) return false;
        if (input.onlyInStock === true && !row.available) return false;
        if (input.onlyOnSale === true && !row.compareAtPrice) return false;
        return true;
    };
}

/**
 * Change types, most specific first: new, price_drop, price_increase, back_in_stock, out_of_stock, updated, unchanged; removed.
 * prev: { items: { [key]: { p, c, a, t, u, f, m } } }
 */
export function diff(prev, rows, match, complete, nowIso) {
    const old = prev?.items || {};
    const hadState = !!prev;
    const next = {};
    const results = [];
    for (const row of rows) {
        const o = old[row.key];
        const m = match(row);
        let changeType = 'new';
        let previous = null;
        if (o) {
            previous = { price: o.p, compareAtPrice: o.c, available: o.a };
            if (o.p !== null && row.price !== null && row.price < o.p) changeType = 'price_drop';
            else if (o.p !== null && row.price !== null && row.price > o.p) changeType = 'price_increase';
            else if (!o.a && row.available) changeType = 'back_in_stock';
            else if (o.a && !row.available) changeType = 'out_of_stock';
            else if (o.c !== row.compareAtPrice || o.t !== row.title) changeType = 'updated';
            else changeType = 'unchanged';
        }
        next[row.key] = { p: row.price, c: row.compareAtPrice, a: row.available, t: row.title, u: row.url, f: o?.f || nowIso, m };
        if (m) results.push({ row, changeType, previous, firstSeenAt: o?.f || nowIso });
    }
    const removed = [];
    if (complete && hadState) {
        for (const [key, o] of Object.entries(old)) if (!next[key] && o.m) removed.push({ key, title: o.t, url: o.u, price: o.p, firstSeenAt: o.f });
    } else if (!complete) {
        for (const [key, o] of Object.entries(old)) if (!next[key]) next[key] = o;
    }
    return { results, removed, state: { items: next, updatedAt: nowIso } };
}

export const CHANGE_TYPES = ['new', 'price_drop', 'price_increase', 'back_in_stock', 'out_of_stock', 'updated', 'removed'];
