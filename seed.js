// Fills the database with demo data (run: npm run seed). Safe to run once on an empty DB.
const { openDb } = require('./db');
const db = openDb();
if (db.prepare('SELECT COUNT(*) n FROM products').get().n > 0) {
  console.log('Database already has data, nothing to do.'); process.exit(0);
}
const products = [
  ['LAP-001', 'Laptop 15" i5', 18500, 12, 4], ['LAP-002', 'Laptop 14" Ryzen 5', 16200, 9, 4],
  ['MON-001', 'Monitor 24" FHD', 3900, 25, 6], ['KEY-001', 'Wireless Keyboard', 450, 60, 10],
  ['MOU-001', 'Wireless Mouse', 280, 80, 10], ['HDD-001', 'External SSD 1TB', 2600, 18, 5],
  ['PRN-001', 'Laser Printer', 4800, 6, 3], ['CAB-001', 'HDMI Cable 2m', 120, 150, 20],
  ['ROU-001', 'Wi-Fi Router AX', 1750, 3, 5], ['UPS-001', 'UPS 1000VA', 2300, 2, 4],
  ['HEA-001', 'Headset USB', 650, 40, 8], ['WEB-001', 'Webcam 1080p', 900, 14, 5],
];
const customers = [['Nile Trading Co.', '01001234567'], ['Delta Pharmacy', '01112345678'],
  ['Alex Print House', '01223456789'], ['Ahmed Hassan', '01098765432'], ['Cairo Tech School', '01512345678']];
const insP = db.prepare('INSERT INTO products (sku,name,price,stock,min_stock) VALUES (?,?,?,?,?)');
products.forEach((p) => insP.run(...p));
const insC = db.prepare('INSERT INTO customers (name,phone) VALUES (?,?)');
customers.forEach((c) => insC.run(...c));
// Deterministic pseudo-random so the demo looks the same every time.
let seed = 42; const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
const insI = db.prepare('INSERT INTO invoices (customer_id,created_at,total) VALUES (?,?,?)');
const insIt = db.prepare('INSERT INTO invoice_items (invoice_id,product_id,qty,price) VALUES (?,?,?,?)');
for (let d = 6; d >= 0; d--) {
  for (let k = 0; k < 2 + rnd(3); k++) {
    const when = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10) + ` ${9 + rnd(9)}:${10 + rnd(49)}:00`;
    const lines = [...new Set([1 + rnd(12), 1 + rnd(12)])].map((pid) => ({ pid, qty: 1 + rnd(3) }));
    let total = 0;
    const rows = lines.map(({ pid, qty }) => { const p = db.prepare('SELECT price FROM products WHERE id=?').get(pid); total += p.price * qty; return { pid, qty, price: p.price }; });
    const id = Number(insI.run(1 + rnd(5), when, total).lastInsertRowid);
    rows.forEach((r) => insIt.run(id, r.pid, r.qty, r.price));
    rows.forEach((r) => db.prepare('UPDATE products SET stock = MAX(stock - ?, 0) WHERE id=?').run(r.qty, r.pid));
  }
}
console.log('Seeded demo data.');
