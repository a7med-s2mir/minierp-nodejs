const express = require('express');
const path = require('path');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function createApp(db) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  const wrap = (fn) => (req, res, next) => {
    try { res.json(fn(req, res)); } catch (e) { next(e); }
  };
  const num = (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v);

  function validProduct(b) {
    const p = { sku: String(b.sku || '').trim(), name: String(b.name || '').trim(),
      price: num(b.price), stock: num(b.stock ?? 0), min_stock: num(b.min_stock ?? 5) };
    if (!p.sku || !p.name) throw new HttpError(400, 'sku and name are required');
    if (!Number.isFinite(p.price) || p.price < 0) throw new HttpError(400, 'price must be 0 or more');
    if (!Number.isInteger(p.stock) || p.stock < 0) throw new HttpError(400, 'stock must be a whole number, 0 or more');
    if (!Number.isInteger(p.min_stock) || p.min_stock < 0) throw new HttpError(400, 'min_stock must be a whole number, 0 or more');
    return p;
  }

  // ---- Products ----
  app.get('/api/products', wrap(() => db.prepare('SELECT * FROM products ORDER BY name').all()));
  app.post('/api/products', (req, res, next) => {
    try {
      const p = validProduct(req.body);
      const r = db.prepare('INSERT INTO products (sku,name,price,stock,min_stock) VALUES (?,?,?,?,?)')
        .run(p.sku, p.name, p.price, p.stock, p.min_stock);
      res.status(201).json({ id: Number(r.lastInsertRowid), ...p });
    } catch (e) {
      if (/UNIQUE/.test(e.message)) e = new HttpError(409, 'SKU already exists');
      next(e);
    }
  });
  app.put('/api/products/:id', wrap((req) => {
    const p = validProduct(req.body);
    const r = db.prepare('UPDATE products SET sku=?,name=?,price=?,stock=?,min_stock=? WHERE id=?')
      .run(p.sku, p.name, p.price, p.stock, p.min_stock, req.params.id);
    if (!r.changes) throw new HttpError(404, 'Product not found');
    return { id: Number(req.params.id), ...p };
  }));
  app.delete('/api/products/:id', (req, res, next) => {
    try {
      const r = db.prepare('DELETE FROM products WHERE id=?').run(req.params.id);
      if (!r.changes) throw new HttpError(404, 'Product not found');
      res.json({ ok: true });
    } catch (e) {
      if (/FOREIGN KEY/.test(e.message)) e = new HttpError(409, 'Product is used in invoices and cannot be deleted');
      next(e);
    }
  });

  // ---- Customers ----
  app.get('/api/customers', wrap(() => db.prepare(`
    SELECT c.*, COUNT(i.id) AS invoices, COALESCE(SUM(i.total),0) AS spent
    FROM customers c LEFT JOIN invoices i ON i.customer_id = c.id
    GROUP BY c.id ORDER BY c.name`).all()));
  app.post('/api/customers', (req, res, next) => {
    try {
      const name = String(req.body.name || '').trim();
      if (!name) throw new HttpError(400, 'name is required');
      const phone = String(req.body.phone || '').trim();
      const r = db.prepare('INSERT INTO customers (name,phone) VALUES (?,?)').run(name, phone);
      res.status(201).json({ id: Number(r.lastInsertRowid), name, phone });
    } catch (e) { next(e); }
  });

  // ---- Invoices ----
  app.get('/api/invoices', wrap(() => db.prepare(`
    SELECT i.id, i.created_at, i.total, c.name AS customer
    FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id
    ORDER BY i.id DESC LIMIT 200`).all()));
  app.get('/api/invoices/:id', wrap((req) => {
    const inv = db.prepare(`SELECT i.id, i.created_at, i.total, c.name AS customer
      FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id WHERE i.id=?`).get(req.params.id);
    if (!inv) throw new HttpError(404, 'Invoice not found');
    inv.items = db.prepare(`SELECT p.sku, p.name, it.qty, it.price, it.qty*it.price AS line_total
      FROM invoice_items it JOIN products p ON p.id=it.product_id WHERE it.invoice_id=?`).all(req.params.id);
    return inv;
  }));
  // Creates an invoice and deducts stock in ONE transaction: all or nothing.
  app.post('/api/invoices', (req, res, next) => {
    try {
      const { customer_id, items } = req.body;
      if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Add at least one item');
      db.exec('BEGIN');
      try {
        if (customer_id != null && !db.prepare('SELECT 1 FROM customers WHERE id=?').get(customer_id))
          throw new HttpError(400, 'Customer not found');
        const lines = [];
        for (const it of items) {
          const qty = Number(it.qty);
          if (!Number.isInteger(qty) || qty < 1) throw new HttpError(400, 'Quantity must be a whole number of 1 or more');
          const p = db.prepare('SELECT * FROM products WHERE id=?').get(it.product_id);
          if (!p) throw new HttpError(400, `Product ${it.product_id} not found`);
          lines.push({ p, qty });
        }
        // Merge duplicate products so stock is checked against the total quantity.
        const need = new Map();
        for (const { p, qty } of lines) need.set(p.id, (need.get(p.id) || 0) + qty);
        for (const [id, qty] of need) {
          const p = db.prepare('SELECT * FROM products WHERE id=?').get(id);
          if (p.stock < qty) throw new HttpError(409, `Not enough stock for "${p.name}" (available ${p.stock}, requested ${qty})`);
        }
        const total = Math.round(lines.reduce((s, { p, qty }) => s + p.price * qty, 0) * 100) / 100;
        const inv = db.prepare('INSERT INTO invoices (customer_id,total) VALUES (?,?)').run(customer_id ?? null, total);
        const invId = Number(inv.lastInsertRowid);
        for (const { p, qty } of lines) {
          db.prepare('INSERT INTO invoice_items (invoice_id,product_id,qty,price) VALUES (?,?,?,?)').run(invId, p.id, qty, p.price);
        }
        for (const [id, qty] of need) db.prepare('UPDATE products SET stock = stock - ? WHERE id=?').run(qty, id);
        db.exec('COMMIT');
        res.status(201).json({ id: invId, total });
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    } catch (e) { next(e); }
  });

  // ---- Dashboard ----
  app.get('/api/dashboard', wrap(() => ({
    products: db.prepare('SELECT COUNT(*) n FROM products').get().n,
    customers: db.prepare('SELECT COUNT(*) n FROM customers').get().n,
    invoices: db.prepare('SELECT COUNT(*) n FROM invoices').get().n,
    revenue: db.prepare('SELECT COALESCE(SUM(total),0) s FROM invoices').get().s,
    stock_value: db.prepare('SELECT COALESCE(SUM(price*stock),0) s FROM products').get().s,
    low_stock: db.prepare('SELECT id,sku,name,stock,min_stock FROM products WHERE stock <= min_stock ORDER BY stock').all(),
    daily: db.prepare(`SELECT date(created_at) AS day, SUM(total) AS total FROM invoices
      WHERE date(created_at) >= date('now','-6 days') GROUP BY day ORDER BY day`).all(),
    top_products: db.prepare(`SELECT p.name, SUM(it.qty) AS qty FROM invoice_items it
      JOIN products p ON p.id=it.product_id GROUP BY p.id ORDER BY qty DESC LIMIT 5`).all(),
  })));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  });
  return app;
}
module.exports = { createApp };
