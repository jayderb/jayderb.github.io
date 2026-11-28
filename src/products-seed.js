/* ============================================================
   KRINT TUFWALE — seed the SQLite catalogue from products.js

   Inserts pieces that are not already in the database.
   It does not overwrite a row the seller desk has edited.
   ============================================================ */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { countProducts, getProductRow, writeProduct, updateProductImage } = require('./db/products');

function loadStaticProducts() {
    const file = path.join(__dirname, '..', 'products.js');
    const code = fs.readFileSync(file, 'utf8');
    const sandbox = { console };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox);
    if (!Array.isArray(sandbox.KT_PRODUCTS)) {
        throw new Error('products.js did not expose KT_PRODUCTS');
    }
    return sandbox.KT_PRODUCTS;
}

function staticToRecord(product) {
    const variants = (product.colors || []).map((name) => {
        const image = product.colorImages && product.colorImages[name];
        return {
            name,
            hex: (product.swatches && product.swatches[name]) || '#cccccc',
            images: image ? [image] : (product.image ? [product.image] : []),
        };
    });

    return {
        id: product.id,
        name: product.name,
        description: product.description || '',
        priceZmw: product.price,
        compareAtZmw: product.compareAt == null ? null : product.compareAt,
        pricePrefix: product.pricePrefix === 'K' ? 'K' : '',
        category: product.category,
        collection: product.collection || '',
        fit: product.fit || '',
        badge: product.badge || null,
        image: product.image || '',
        variants,
        sizes: product.sizes || [],
        stock: product.stock == null ? null : product.stock,
        availability: product.availability || 'unknown',
        featured: Boolean(product.featured),
        published: product.published !== false,
        archived: false,
        sortOrder: Number.isInteger(product.order) ? product.order : 0,
    };
}

async function seedMissing() {
    const products = loadStaticProducts();
    let inserted = 0;
    for (const product of products) {
        if (await getProductRow(product.id)) continue;
        await writeProduct(staticToRecord(product));
        inserted += 1;
    }
    return { inserted, total: await countProducts() };
}

async function seedIfEmpty() {
    if (await countProducts() > 0) return { inserted: 0, total: await countProducts() };
    return seedMissing();
}

/* The group photograph was the first thumbnail. Point any row that
   still uses that file at the single-piece image in products.js.
   A main image chosen in the desk is left alone. */
async function retargetGroupThumbnails() {
    const products = loadStaticProducts();
    let updated = 0;
    for (const product of products) {
        const row = await getProductRow(product.id);
        if (!row || !product.image) continue;
        const current = String(row.image || '').replace(/^\.\//, '').replace(/^\//, '');
        const next = String(product.image).replace(/^\.\//, '').replace(/^\//, '');
        if (!current.endsWith('/hero.webp') || current === next) continue;
        await updateProductImage(product.id, next);
        updated += 1;
    }
    return updated;
}

module.exports = { seedMissing, seedIfEmpty, loadStaticProducts, retargetGroupThumbnails };
