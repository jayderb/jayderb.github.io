/* Turn a catalogue row (SQLite or Firestore) into the shapes the
   shop and the order checker already expect. */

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

module.exports = { parseJson, toStorefront, toOrder };
