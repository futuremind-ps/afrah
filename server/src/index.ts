import { createApp } from './app.js';
import { openDb } from './db.js';
import { seedDemo } from './seed.js';

const port = Number(process.env.PORT || 4000);
const dbPath = process.env.DB_PATH || 'data/afrah.db';
const db = openDb(dbPath);
if (process.env.SEED_DEMO !== '0') {
  if (seedDemo(db)) console.log('Seeded fictional demo venue «قاعة الياسمين للأفراح» at /venue/yasmin-hall (demo@afrah.app / demo1234)');
}
createApp(db).listen(port, () => console.log(`Afrah listening on http://localhost:${port}`));
