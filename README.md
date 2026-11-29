# MiniERP

**Live demo:** https://minierp-nodejs.onrender.com (free hosting: the first load after idle can take about 30 seconds, and the data resets to the seed data when the service restarts).

A small ERP demo: inventory, customers, sales invoices and a dashboard.

> **Demo / personal project by Ahmed Samir. Not client work.** It uses sample data and has no login, so do not put real business data in it.

![Dashboard](screenshots/dashboard.svg)

## Features
- Products with SKU, price, stock and a minimum-stock alert
- Customers with invoice count and total spent
- Sales invoices: stock is deducted in a single database transaction. If any line has not enough stock, nothing is saved
- Dashboard: revenue, stock value, last 7 days of sales, low-stock list, top products
- REST API with input validation and clear error messages
- 6 automated tests (`node:test`)

## Stack
Node.js 22, Express, SQLite (built-in `node:sqlite`), vanilla JavaScript front end.

## Run it
```bash
npm install
npm run seed     # optional demo data
npm start        # http://localhost:3000
npm test
```
Needs Node.js 22.13 or newer. Set `PORT` or `DB_FILE` to change the port or the database file.

## API
| Method | Path | What it does |
|---|---|---|
| GET/POST | `/api/products` | list / create |
| PUT/DELETE | `/api/products/:id` | update / delete (blocked if used in invoices) |
| GET/POST | `/api/customers` | list / create |
| GET/POST | `/api/invoices` | list / create (body: `customer_id`, `items: [{product_id, qty}]`) |
| GET | `/api/invoices/:id` | one invoice with its lines |
| GET | `/api/dashboard` | totals and charts data |

## What I would add next
Login and roles, purchase orders, PDF invoices, pagination, a React front end.
