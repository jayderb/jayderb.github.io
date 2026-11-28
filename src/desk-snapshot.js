/* One read of orders, one read of accounts, one read of the catalogue.
   Held in memory so the dashboard, the customer list and a refresh
   inside the window do not scan Firestore again. DESK_CACHE_MS=0
   turns the cache off for tests. Settings stay outside this snapshot
   so a new target shows on the next request. */

const { listAllOrders, listUsersPublic } = require('./db/database');
const { listProductRows, toStorefront } = require('./db/products');

const DEFAULT_CACHE_MS = 30 * 1000;

let snapshot = null;
let snapshotAt = 0;
let generation = 0;
let inflight = null;

function cacheMs() {
    const n = Number(process.env.DESK_CACHE_MS);
    if (Number.isFinite(n) && n >= 0) return n;
    return DEFAULT_CACHE_MS;
}

function invalidateDeskCache() {
    generation += 1;
    snapshot = null;
    snapshotAt = 0;
}

async function loadDeskSnapshot() {
    const ttl = cacheMs();
    if (snapshot && ttl > 0 && (Date.now() - snapshotAt) < ttl) return snapshot;
    if (inflight) return inflight;
    const gen = generation;
    inflight = (async () => {
        const [orders, users, productRows] = await Promise.all([
            listAllOrders(),
            listUsersPublic(),
            listProductRows({ includeArchived: true }),
        ]);
        const value = {
            orders,
            users,
            products: productRows.map(toStorefront),
        };
        if (gen === generation) {
            snapshot = value;
            snapshotAt = Date.now();
        }
        return value;
    })().finally(() => {
        inflight = null;
    });
    return inflight;
}

module.exports = { loadDeskSnapshot, invalidateDeskCache };
