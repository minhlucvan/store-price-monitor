import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStore } from '../src/sources.js';
import { buildFilter, diff } from '../src/feed.js';

test('parse store inputs', () => {
    assert.equal(parseStore('allbirds.com').origin, 'https://allbirds.com');
    assert.equal(parseStore('https://www.allbirds.com/collections/mens-shoes').collection, 'mens-shoes');
    assert.equal(parseStore('https://www.allbirds.com/collections/all').collection, null);
    assert.equal(parseStore('https://www.allbirds.com/').domain, 'allbirds.com');
    assert.ok(parseStore('nonsense').error);
});

test('filters', () => {
    const f = buildFilter({ keywords: ['runner'], maxPrice: 120, onlyInStock: true });
    assert.equal(f({ title: 'Tree Runner', price: 98, available: true, tags: [] }), true);
    assert.equal(f({ title: 'Tree Runner', price: 140, available: true, tags: [] }), false);
    assert.equal(f({ title: 'Tree Runner', price: 98, available: false, tags: [] }), false);
    assert.equal(f({ title: 'Wool Lounger', price: 98, available: true, tags: [] }), false);
    assert.equal(buildFilter({ onlyOnSale: true })({ title: 'x', price: 10, compareAtPrice: 20, available: true }), true);
});

test('price and stock change detection', () => {
    const r = (key, price, available, extra = {}) => ({ key, title: `p${key}`, price, available, compareAtPrice: null, url: `u${key}`, ...extra });
    const all = () => true;
    const s1 = diff(null, [r('1', 100, true), r('2', 50, false), r('3', 20, true)], all, true, 't0');
    assert.deepEqual(s1.results.map((x) => x.changeType), ['new', 'new', 'new']);
    const s2 = diff(s1.state, [r('1', 80, true), r('2', 50, true), r('4', 5, true)], all, true, 't1');
    const t = Object.fromEntries(s2.results.map((x) => [x.row.key, x.changeType]));
    assert.deepEqual(t, { 1: 'price_drop', 2: 'back_in_stock', 4: 'new' });
    assert.equal(s2.results.find((x) => x.row.key === '1').previous.price, 100);
    assert.deepEqual(s2.removed.map((x) => x.key), ['3']);
    const s3 = diff(s2.state, [r('1', 90, false), r('2', 50, false)], all, false, 't2');
    assert.deepEqual(s3.results.map((x) => x.changeType), ['price_increase', 'out_of_stock']);
    assert.equal(s3.removed.length, 0, 'partial listing never reports removals');
    assert.ok(s3.state.items['4'], 'partial listing keeps unseen items');
});
