/* Catalogue rows in SQLite. The seller desk writes here. */

const { db } = require('./database');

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
    getProductRow,
    listProductRows,
    countProducts,
    writeProduct,
    updateProductImage,
    archiveProduct,
    deleteProduct,
};
