#!/usr/bin/env node
/* Copy SQLite (DATABASE_PATH) and data/uploads into Cloud Firestore.
   Run it again any time: the same rows overwrite the same documents.

   Needs FIREBASE_SERVICE_ACCOUNT (JSON or base64) or FIRESTORE_EMULATOR_HOST.

     npm run migrate:firestore
*/

require('dotenv').config();

const path = require('path');
const { migrate } = require('../src/db/migrate');

if (!process.env.FIREBASE_SERVICE_ACCOUNT && !process.env.FIRESTORE_EMULATOR_HOST) {
    console.error('Set FIREBASE_SERVICE_ACCOUNT, or FIRESTORE_EMULATOR_HOST for the emulator.');
    process.exit(1);
}

const dbPath = process.env.DATABASE_PATH || './data/krint.db';
console.log(`Copying ${path.resolve(dbPath)} into Firestore.`);

migrate().then((counts) => {
    console.log(
        `Firestore now has ${counts.users} user(s), ${counts.orders} order(s), ` +
        `${counts.history} history row(s), ${counts.products} product(s), ` +
        `${counts.messages} message(s), ${counts.resets} reset(s), ${counts.images} image(s).`
    );
}).catch((err) => {
    console.error(err);
    process.exit(1);
});
