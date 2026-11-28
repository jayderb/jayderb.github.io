/* Catalogue access. Same functions for SQLite and Firestore.
   Callers can await every function: the SQLite ones return plain values. */

const { backend } = require('./backend');
const { toStorefront, toOrder } = require('./product-shape');

const api = backend === 'firestore'
    ? require('./firestore-store').productApi
    : require('./products-sqlite');

async function getOrderProduct(id) {
    const row = await api.getProductRow(id);
    if (!row) return undefined;
    if (!row.published || row.archived) return null;
    return toOrder(row);
}

module.exports = {
    toStorefront,
    toOrder,
    getOrderProduct,
    getProductRow: (...args) => api.getProductRow(...args),
    listProductRows: (...args) => api.listProductRows(...args),
    countProducts: (...args) => api.countProducts(...args),
    writeProduct: (...args) => api.writeProduct(...args),
    updateProductImage: (...args) => api.updateProductImage(...args),
    archiveProduct: (...args) => api.archiveProduct(...args),
    deleteProduct: (...args) => api.deleteProduct(...args),
};
