#!/usr/bin/env node
/* Insert catalogue pieces that are not already in SQLite.
   Existing rows (including seller-desk edits) are left as they are.

   From the repo root, with DATABASE_PATH pointing at the database:

     node scripts/seed-products.js
*/

require('dotenv').config();
const { seedMissing, retargetGroupThumbnails } = require('../src/products-seed');

async function main() {
    const result = await seedMissing();
    const retargeted = await retargetGroupThumbnails();
    console.log(`Inserted ${result.inserted} piece(s). Catalogue now has ${result.total}.`);
    if (retargeted) console.log(`Pointed ${retargeted} thumbnail(s) at the single-piece photograph.`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
