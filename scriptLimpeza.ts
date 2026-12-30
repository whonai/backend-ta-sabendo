import fs from 'fs';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';

for (const envPath of ['.env', './server/.env', '../.env']) {
  if (fs.existsSync(envPath)) dotenv.config({ path: envPath });
}

async function run() {
  const uri =
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    process.env.MONGO_URL ||
    process.env.DATABASE_URL ||
    Object.values(process.env).find((v) => typeof v === 'string' && v.startsWith('mongodb'));

  const dbName =
    process.env.MONGODB_DB_NAME ||
    process.env.MONGO_DB_NAME ||
    process.env.DB_NAME ||
    undefined;

  if (!uri) {
    console.error('ERRO: URI do MongoDB não encontrada.');
    process.exit(1);
  }

  console.log('1. Conectando ao MongoDB Atlas...', dbName ? `(Banco: ${dbName})` : '');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();

  const admin = await client.db().admin().listDatabases();
  const realDbInfo = admin.databases.find((d) => !['admin', 'local', 'config', 'test'].includes(d.name));
  const targetDbName = dbName || realDbInfo?.name || 'test';
  console.log('Banco selecionado:', targetDbName);

  const db = dbName ? client.db(dbName) : client.db();
  const events = db.collection('events');

  console.log('2. Limpando imagens Base64 e Instagram...');
  const imgRes = await events.updateMany(
    {
      imageUrl: {
        $regex: '^data:image/|t51\\.2885-19|cdninstagram\\.com|fbcdn\\.net',
        $options: 'i',
      },
    },
    { $unset: { imageUrl: '' } }
  );
  console.log('3. Imagens removidas:', imgRes.modifiedCount);

  console.log('4. Corrigindo citySlug de Salvador...');
  const cityRes = await events.updateMany(
    { municipalityName: 'Salvador', citySlug: { $ne: 'salvador-ba' } },
    { $set: { citySlug: 'salvador-ba' } }
  );
  console.log('5. Eventos de Salvador corrigidos:', cityRes.modifiedCount);

  await client.close();
  console.log('6. Limpeza concluída com sucesso!');
  process.exit(0);
}

run().catch((err) => {
  console.error('FALHA:', err.message);
  process.exit(1);
});
