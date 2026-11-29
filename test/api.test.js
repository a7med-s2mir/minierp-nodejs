const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../db');
const { createApp } = require('../app');

async function start() {
  const db = openDb(':memory:');
  const server = createApp(db).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  return { call, close: () => server.close() };
}

test('product validation and duplicate SKU', async () => {
  const { call, close } = await start();
  assert.equal((await call('POST', '/api/products', { sku: '', name: 'x', price: 1 })).status, 400);
  assert.equal((await call('POST', '/api/products', { sku: 'A', name: 'A', price: -1 })).status, 400);
  assert.equal((await call('POST', '/api/products', { sku: 'A', name: 'A', price: 10, stock: 5 })).status, 201);
  assert.equal((await call('POST', '/api/products', { sku: 'A', name: 'B', price: 10 })).status, 409);
  close();
});

test('invoice deducts stock and computes total', async () => {
  const { call, close } = await start();
  const p = (await call('POST', '/api/products', { sku: 'A', name: 'A', price: 10.5, stock: 5 })).body;
  const inv = await call('POST', '/api/invoices', { items: [{ product_id: p.id, qty: 2 }] });
  assert.equal(inv.status, 201);
  assert.equal(inv.body.total, 21);
  const list = (await call('GET', '/api/products')).body;
  assert.equal(list[0].stock, 3);
  close();
});

test('invoice is rejected and nothing changes when stock is short', async () => {
  const { call, close } = await start();
  const a = (await call('POST', '/api/products', { sku: 'A', name: 'A', price: 10, stock: 5 })).body;
  const b = (await call('POST', '/api/products', { sku: 'B', name: 'B', price: 10, stock: 1 })).body;
  const r = await call('POST', '/api/invoices', { items: [{ product_id: a.id, qty: 2 }, { product_id: b.id, qty: 2 }] });
  assert.equal(r.status, 409);
  const list = (await call('GET', '/api/products')).body;
  assert.deepEqual(list.map((x) => x.stock).sort(), [1, 5]);
  assert.equal((await call('GET', '/api/invoices')).body.length, 0);
  close();
});

test('same product on two lines is checked against the total', async () => {
  const { call, close } = await start();
  const a = (await call('POST', '/api/products', { sku: 'A', name: 'A', price: 10, stock: 3 })).body;
  const r = await call('POST', '/api/invoices', { items: [{ product_id: a.id, qty: 2 }, { product_id: a.id, qty: 2 }] });
  assert.equal(r.status, 409);
  close();
});

test('bad quantity and empty invoice are rejected', async () => {
  const { call, close } = await start();
  const a = (await call('POST', '/api/products', { sku: 'A', name: 'A', price: 10, stock: 3 })).body;
  assert.equal((await call('POST', '/api/invoices', { items: [] })).status, 400);
  assert.equal((await call('POST', '/api/invoices', { items: [{ product_id: a.id, qty: 0 }] })).status, 400);
  assert.equal((await call('POST', '/api/invoices', { items: [{ product_id: a.id, qty: 1.5 }] })).status, 400);
  close();
});

test('dashboard reports revenue and low stock', async () => {
  const { call, close } = await start();
  const a = (await call('POST', '/api/products', { sku: 'A', name: 'A', price: 100, stock: 6, min_stock: 5 })).body;
  await call('POST', '/api/invoices', { items: [{ product_id: a.id, qty: 2 }] });
  const d = (await call('GET', '/api/dashboard')).body;
  assert.equal(d.revenue, 200);
  assert.equal(d.low_stock.length, 1);
  close();
});
