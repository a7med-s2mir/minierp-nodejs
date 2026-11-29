const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let products = [], customers = [], lines = [];

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function flash(text, ok = true) {
  const m = $('#msg'); m.textContent = text; m.className = 'msg ' + (ok ? 'ok' : 'err'); m.hidden = false;
  clearTimeout(flash.t); flash.t = setTimeout(() => (m.hidden = true), 4000);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { flash(e.message, false); } };

function show(tab) {
  document.querySelectorAll('main section').forEach((s) => (s.hidden = s.id !== tab));
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  ({ dashboard: loadDashboard, products: loadProducts, customers: loadCustomers, newinvoice: loadNewInvoice, invoices: loadInvoices })[tab]();
}
$('#nav').addEventListener('click', (e) => e.target.dataset.tab && show(e.target.dataset.tab));

const loadDashboard = guard(async () => {
  const d = await api('GET', '/api/dashboard');
  $('#kpis').innerHTML = [['Revenue', money(d.revenue) + ' EGP'], ['Invoices', d.invoices], ['Products', d.products], ['Customers', d.customers], ['Stock value', money(d.stock_value) + ' EGP']]
    .map(([k, v]) => `<div class="card"><small>${k}</small><b>${esc(v)}</b></div>`).join('');
  const max = Math.max(1, ...d.daily.map((x) => x.total));
  $('#chart').innerHTML = d.daily.map((x) => `<div class="bar" style="height:${(x.total / max) * 100}%"><span>${Math.round(x.total).toLocaleString()}</span><i>${esc(x.day.slice(5))}</i></div>`).join('') || '<p>No sales yet.</p>';
  $('#low').innerHTML = '<tr><th>Product</th><th>Stock</th><th>Min</th></tr>' + (d.low_stock.map((p) => `<tr><td>${esc(p.name)}</td><td class="low">${p.stock}</td><td>${p.min_stock}</td></tr>`).join('') || '<tr><td colspan=3>All good.</td></tr>');
  $('#top').innerHTML = '<tr><th>Product</th><th>Units sold</th></tr>' + d.top_products.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.qty}</td></tr>`).join('');
});

const loadProducts = guard(async () => {
  products = await api('GET', '/api/products');
  $('#ptable').innerHTML = '<tr><th>SKU</th><th>Name</th><th>Price</th><th>Stock</th><th></th></tr>' + products.map((p) =>
    `<tr><td>${esc(p.sku)}</td><td>${esc(p.name)}</td><td>${money(p.price)}</td><td class="${p.stock <= p.min_stock ? 'low' : ''}">${p.stock}</td><td><button class="del" data-del="${p.id}">Delete</button></td></tr>`).join('');
});
$('#pform').addEventListener('submit', guard(async (e) => {
  e.preventDefault();
  await api('POST', '/api/products', Object.fromEntries(new FormData(e.target)));
  e.target.reset(); e.target.min_stock.value = 5; flash('Product added'); loadProducts();
}));
$('#ptable').addEventListener('click', guard(async (e) => {
  const id = e.target.dataset.del; if (!id || !confirm('Delete this product?')) return;
  await api('DELETE', '/api/products/' + id); flash('Product deleted'); loadProducts();
}));

const loadCustomers = guard(async () => {
  customers = await api('GET', '/api/customers');
  $('#ctable').innerHTML = '<tr><th>Name</th><th>Phone</th><th>Invoices</th><th>Total spent</th></tr>' + customers.map((c) =>
    `<tr><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${c.invoices}</td><td>${money(c.spent)}</td></tr>`).join('');
});
$('#cform').addEventListener('submit', guard(async (e) => {
  e.preventDefault();
  await api('POST', '/api/customers', Object.fromEntries(new FormData(e.target)));
  e.target.reset(); flash('Customer added'); loadCustomers();
}));

const loadNewInvoice = guard(async () => {
  [products, customers] = await Promise.all([api('GET', '/api/products'), api('GET', '/api/customers')]);
  $('#icustomer').innerHTML = '<option value="">Walk-in customer</option>' + customers.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  $('#iproduct').innerHTML = products.map((p) => `<option value="${p.id}">${esc(p.name)} (stock ${p.stock})</option>`).join('');
  lines = []; renderLines();
});
function renderLines() {
  $('#lines').innerHTML = '<tr><th>Product</th><th>Qty</th><th>Price</th><th>Line total</th><th></th></tr>' + lines.map((l, i) =>
    `<tr><td>${esc(l.name)}</td><td>${l.qty}</td><td>${money(l.price)}</td><td>${money(l.qty * l.price)}</td><td><button class="del" data-rm="${i}">Remove</button></td></tr>`).join('');
  $('#itotal').textContent = money(lines.reduce((s, l) => s + l.qty * l.price, 0));
}
$('#addline').addEventListener('click', guard(async () => {
  const p = products.find((x) => x.id == $('#iproduct').value); const qty = Number($('#iqty').value);
  if (!p) throw new Error('Choose a product');
  if (!Number.isInteger(qty) || qty < 1) throw new Error('Quantity must be a whole number of 1 or more');
  lines.push({ product_id: p.id, name: p.name, price: p.price, qty }); renderLines();
}));
$('#lines').addEventListener('click', (e) => { if (e.target.dataset.rm) { lines.splice(e.target.dataset.rm, 1); renderLines(); } });
$('#save').addEventListener('click', guard(async () => {
  const cid = $('#icustomer').value;
  const r = await api('POST', '/api/invoices', { customer_id: cid ? Number(cid) : null, items: lines.map(({ product_id, qty }) => ({ product_id, qty })) });
  flash(`Invoice #${r.id} saved. Total ${money(r.total)} EGP`); show('invoices');
}));

const loadInvoices = guard(async () => {
  const list = await api('GET', '/api/invoices'); $('#detail').hidden = true;
  $('#itable').innerHTML = '<tr><th>#</th><th>Date</th><th>Customer</th><th>Total</th></tr>' + list.map((i) =>
    `<tr><td><a class="lnk" data-inv="${i.id}">#${i.id}</a></td><td>${esc(i.created_at)}</td><td>${esc(i.customer || 'Walk-in')}</td><td>${money(i.total)}</td></tr>`).join('');
});
$('#itable').addEventListener('click', guard(async (e) => {
  const id = e.target.dataset.inv; if (!id) return;
  const inv = await api('GET', '/api/invoices/' + id);
  $('#detail').hidden = false;
  $('#detail').innerHTML = `<h3>Invoice #${inv.id} · ${esc(inv.customer || 'Walk-in')} · ${esc(inv.created_at)}</h3><table><tr><th>SKU</th><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr>${inv.items.map((i) => `<tr><td>${esc(i.sku)}</td><td>${esc(i.name)}</td><td>${i.qty}</td><td>${money(i.price)}</td><td>${money(i.line_total)}</td></tr>`).join('')}</table><p class="total">Total: <b>${money(inv.total)} EGP</b></p>`;
}));

show(['dashboard','products','customers','newinvoice','invoices'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard');
