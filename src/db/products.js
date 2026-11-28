/* ============================================================
   KRINT TUFWALE — product catalogue rows (SQLite)

   The seller desk writes here. The storefront reads published
   rows through GET /api/products. Order totals use the same
   rows, so a price typed in the desk is the price that is charged.
   ============================================================ */

const { db } = require('./database');

function parseJson(value, fallback) {
    try {
        const parsed = JSON.parse(value);
        return parsed == null ? fallback : parsed;
    } catch (err) {
        return fallback;
    }
}

function toStorefront(row) {
    const variants = parseJson(row.colors_json, []);
    const colors = variants.map((variant) => variant.name);
    const colorImages = {};
    const colorGalleries = {};
    const swatches = {};
    variants.forEach((variant) => {
        const images = Array.isArray(variant.images) ? variant.images.filter(Boolean) : [];
        colorGalleries[variant.name] = images;
        if (images[0]) colorImages[variant.name] = images[0];
        if (variant.hex) swatches[variant.name] = variant.hex;
    });

    return {
        id: row.id,
        name: row.name,
        description: row.description || '',
        category: row.category,
        collection: row.collection || '',
        price: row.price_zmw,
        compareAt: row.compare_at_zmw == null ? null : row.compare_at_zmw,
        pricePrefix: row.price_prefix || '',
        image: row.image || (variants[0] && variants[0].images && variants[0].images[0]) || '',
        fit: row.fit || '',
        badge: row.badge || null,
        order: row.sort_order,
        sizes: parseJson(row.sizes_json, []),
        colors,
        colorImages,
        colorGalleries,
        swatches,
        variants,
        stock: row.stock == null ? null : row.stock,
        availability: row.availability || 'unknown',
        featured: Boolean(row.featured),
        published: Boolean(row.published),
        archived: Boolean(row.archived),
    };
}

function toOrder(row) {
    const view = toStorefront(row);
    return {
        id: view.id,
        name: view.name,
        category: view.category,
        priceZmw: view.price,
        sizes: view.sizes,
        colors: view.colors,
        availability: view.availability,
    };
}

function getProductRow(id) {
    return db.prepare(`SELECT * FROM products WHERE id = ?`).get(id);
}

function listProductRows({ includeArchived = true, publishedOnly = false } = {}) {
    let sql = `SELECT * FROM products`;
    const where = [];
    if (publishedOnly) where.push(`published = 1`, `archived = 0`);
    else if (!includeArchived) where.push(`archived = 0`);
    if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
    sql += ` ORDER BY sort_order ASC, name COLLATE NOCASE ASC`;
    return db.prepare(sql).all();
}

function countProducts() {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM products`).get();
    return row ? Number(row.n) : 0;
}

/* undefined = no row. null = row exists but cannot be ordered. */
function getOrderProduct(id) {
    const row = getProductRow(id);
    if (!row) return undefined;
    if (!row.published || row.archived) return null;
    return toOrder(row);
}

function writeProduct(data, previousId) {
    const params = [
        data.id,
        data.name,
        data.description,
        data.priceZmw,
        data.compareAtZmw,
        data.pricePrefix,
        data.category,
        data.collection,
        data.fit,
        data.badge,
        data.image,
        JSON.stringify(data.variants),
        JSON.stringify(data.sizes),
        data.stock,
        data.availability,
        data.featured ? 1 : 0,
        data.published ? 1 : 0,
        data.archived ? 1 : 0,
        data.sortOrder,
    ];

    if (!previousId) {
        db.prepare(`
            INSERT INTO products (
                id, name, description, price_zmw, compare_at_zmw, price_prefix,
                category, collection, fit, badge, image, colors_json, sizes_json,
                stock, availability, featured, published, archived, sort_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(...params);
        return getProductRow(data.id);
    }

    db.prepare(`
        UPDATE products SET
            id = ?, name = ?, description = ?, price_zmw = ?, compare_at_zmw = ?,
            price_prefix = ?, category = ?, collection = ?, fit = ?, badge = ?,
            image = ?, colors_json = ?, sizes_json = ?, stock = ?, availability = ?,
            featured = ?, published = ?, archived = ?, sort_order = ?,
            updated_at = datetime('now')
        WHERE id = ?
    `).run(...params, previousId);
    return getProductRow(data.id);
}

function updateProductImage(id, image) {
    const result = db.prepare(`
        UPDATE products SET image = ?, updated_at = datetime('now') WHERE id = ?
    `).run(image, id);
    return result.changes > 0;
}

function archiveProduct(id) {
    const result = db.prepare(`
        UPDATE products
        SET archived = 1, published = 0, updated_at = datetime('now')
        WHERE id = ?
    `).run(id);
    return result.changes > 0;
}

function deleteProduct(id) {
    const result = db.prepare(`DELETE FROM products WHERE id = ?`).run(id);
    return result.changes > 0;
}

module.exports = {
    toStorefront,
    getProductRow,
    listProductRows,
    countProducts,
    getOrderProduct,
    writeProduct,
    updateProductImage,
    archiveProduct,
    deleteProduct,
};
