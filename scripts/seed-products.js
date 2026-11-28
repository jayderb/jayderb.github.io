#!/usr/bin/env node
/* Insert catalogue pieces that are not already in SQLite.
   Existing rows (including seller-desk edits) are left as they are.

   From the repo root, with DATABASE_PATH pointing at the database:

     node scripts/seed-products.js
*/

require('dotenv').config();
const { seedMissing } = require('../src/products-seed');

const result = seedMissing();
console.log(`Inserted ${result.inserted} piece(s). Catalogue now has ${result.total}.`);
