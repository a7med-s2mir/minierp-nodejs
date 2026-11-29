const { openDb } = require('./db');
const { createApp } = require('./app');

const db = openDb();
const port = process.env.PORT || 3000;
createApp(db).listen(port, () => console.log(`MiniERP running on http://localhost:${port}`));
