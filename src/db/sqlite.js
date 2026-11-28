const path = require('path');
const fs = require('fs');

let Database;
try {
    // Preferred driver (used in normal local/production setups)
    Database = require('better-sqlite3');
} catch (err) {
    Database = null;
}

/* ------------------------------------------------------------
   Driver fallback: environments where better-sqlite3's native
   binary cannot compile (some CI/sandboxes) fall back to the
   SQLite driver built into Node 22+. Both expose the small
   synchronous surface this file uses:
     db.exec(sql) · db.pragma(str) · db.prepare(sql → run/get/all)
   All statements in this file use POSITIONAL (?) bindings so the
   two drivers behave identically.
   ------------------------------------------------------------ */

class NodeSqliteAdapter {
    constructor(dbPath) {
        const { DatabaseSync } = require('node:sqlite');
        this.raw = new DatabaseSync(dbPath);
    }

    exec(sql) {
        return this.raw.exec(sql);
    }

    // better-sqlite3 style pragma wrapper, e.g. pragma('journal_mode = WAL')
    pragma(str) {
        return this.raw.exec(`PRAGMA ${str}`);
    }

    prepare(sql) {
        const stmt = this.raw.prepare(sql);
        return {
            run: (...args) => stmt.run(...args),
            get: (...args) => stmt.get(...args),
            all: (...args) => stmt.all(...args),
        };
    }
}
const dbPath = process.env.DATABASE_PATH || './data/krint.db';

// Make sure the folder for the DB file exists (e.g. ./data)
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
}

let db;
 try {
    if (!Database) throw new Error('better-sqlite3 not available');
    db = new Database(dbPath);
} catch (err) {
    db = new NodeSqliteAdapter(dbPath);
}
db.pragma('journal_mode = WAL');

db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT,
        items_json TEXT NOT NULL,
        total_zmw INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);

// Every order belongs to the signed-in user (no guest checkout).
// user_id always comes from the verified JWT, never the request
// body, and is set on every INSERT — requireAuth guarantees it.
// (Column is added defensively because the committed dev DB
// predates it; SQLite cannot ALTER-add a NOT NULL column.)
try {
    db.exec(`ALTER TABLE orders ADD COLUMN user_id INTEGER`);
} catch (err) {
    // Column already exists — nothing to do
}
for (const sql of [
    'ALTER TABLE orders ADD COLUMN delivery_address TEXT',
    'ALTER TABLE orders ADD COLUMN notified INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN delivery_lat REAL',
    'ALTER TABLE orders ADD COLUMN delivery_lng REAL',
    'ALTER TABLE orders ADD COLUMN payment_submitted INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN payment_reference TEXT',
    'ALTER TABLE orders ADD COLUMN payment_note TEXT',
    'ALTER TABLE orders ADD COLUMN payment_submitted_at TEXT',
    'ALTER TABLE orders ADD COLUMN payment_rejection TEXT',
    'ALTER TABLE orders ADD COLUMN payment_rejected_at TEXT',
]) {
    try { db.exec(sql); } catch (err) { /* column already exists */ }
}

/* One row each time an order is placed or an admin changes its
   status. Existing orders only get a 'placed' row (dated with
   the order itself) so we never invent later status times. */
db.exec(`
    CREATE TABLE IF NOT EXISTS order_status_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);

db.exec(`
    CREATE INDEX IF NOT EXISTS idx_order_status_history_order
    ON order_status_history (order_id, id)
`);

function backfillPlacedHistory() {
    db.prepare(`
        INSERT INTO order_status_history (order_id, status, created_at)
        SELECT id, 'placed', COALESCE(created_at, datetime('now'))
        FROM orders
        WHERE id NOT IN (SELECT order_id FROM order_status_history)
    `).run();
}

backfillPlacedHistory();

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);

db.exec(`
    CREATE TABLE IF NOT EXISTS desk_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        monthly_target_zmw INTEGER,
        yearly_target_zmw INTEGER,
        updated_at TEXT
    )
`);

db.exec(`
    CREATE TABLE IF NOT EXISTS contact_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        subject TEXT,
        message TEXT NOT NULL,
        emailed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);

/* ------------------------------------------------------------
   Contact messages
   ------------------------------------------------------------ */

// Kept object-argument signature — src/routes/contact.js (unchanged)
// calls insertMessage(data). The SQL itself uses positional bindings.


function insertMessage({ name, email, subject, message }) {
    const stmt = db.prepare(`
        INSERT INTO contact_messages (name, email, subject, message)
        VALUES (?, ?, ?, ?)
    `);
    const result = stmt.run([name, email, subject || null, message]);
    return result.lastInsertRowid;
}

function markEmailed(id) {
    db.prepare(`UPDATE contact_messages SET emailed = 1 WHERE id = ?`).run(id);
}

function getAllMessages() {
    return db.prepare(`SELECT * FROM contact_messages ORDER BY created_at DESC`).all();
}

db.exec(`
    CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        price_zmw INTEGER NOT NULL,
        compare_at_zmw INTEGER,
        price_prefix TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL,
        collection TEXT NOT NULL DEFAULT '',
        fit TEXT NOT NULL DEFAULT '',
        badge TEXT,
        image TEXT NOT NULL DEFAULT '',
        colors_json TEXT NOT NULL,
        sizes_json TEXT NOT NULL,
        stock INTEGER,
        availability TEXT NOT NULL DEFAULT 'unknown',
        featured INTEGER NOT NULL DEFAULT 0,
        published INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);

db.exec(`
    CREATE TABLE IF NOT EXISTS password_resets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);
/* ------------------------------------------------------------
   Users
   ------------------------------------------------------------ */

function createUser({ name, email, phone, passwordHash }) {
    const stmt = db.prepare(`
        INSERT INTO users (name, email, phone, password_hash)
        VALUES (?, ?, ?, ?)
    `);
    const result = stmt.run(name, email, phone || null, passwordHash);
    return result.lastInsertRowid;
}

function getUserByEmail(email) {
    return db.prepare(`SELECT * FROM users WHERE email = ?`).get(email);
}

try {
    db.exec(`ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0`);
} catch (err) {
    // Column already exists
}

try {
    db.exec(`ALTER TABLE users ADD COLUMN unread_notifications INTEGER NOT NULL DEFAULT 0`);
} catch (err) {
    // Column already exists
}

db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        order_id INTEGER,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        href TEXT NOT NULL DEFAULT '',
        highlight INTEGER NOT NULL DEFAULT 0,
        read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);

db.exec(`
    CREATE INDEX IF NOT EXISTS idx_notifications_user
    ON notifications (user_id, id DESC)
`);

db.exec(`
    CREATE INDEX IF NOT EXISTS idx_notifications_unread
    ON notifications (user_id, read)
`);

db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
`);

try {
    db.exec(`ALTER TABLE users ADD COLUMN delivery_address TEXT`);
} catch (err) {
    // Column already exists
}

function getUserById(id) {
    return db
        .prepare(`SELECT id, name, email, phone, delivery_address, created_at, is_admin FROM users WHERE id = ?`)
        .get(id);
}

function updateUserProfile(id, { name, phone, deliveryAddress }) {
    const result = db.prepare(`
        UPDATE users
        SET name = ?, phone = ?, delivery_address = ?
        WHERE id = ?
    `).run(name, phone || null, deliveryAddress || null, id);
    return result.changes > 0;
}

function setUserAdmin(id, isAdmin) {
    const result = db.prepare(`UPDATE users SET is_admin = ? WHERE id = ?`).run(isAdmin ? 1 : 0, id);
    return result.changes > 0;
}

/* ADMIN_EMAILS promotes accounts that already exist. It does not
   leave a claim open for whoever next registers that address. */
function promoteExistingAdminEmails() {
    const emails = (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
    emails.forEach((email) => {
        const user = getUserByEmail(email);
        if (!user) {
            console.warn(
                `ADMIN_EMAILS lists ${email}, but no account has that address. ` +
                'Admin was not granted. Sign up with that address first, then restart. ' +
                'A later signup does not become admin on its own.'
            );
            return;
        }
        if (!user.is_admin) {
            setUserAdmin(user.id, true);
            console.log(`Admin granted to existing account ${user.email}.`);
        }
    });
}

/* ------------------------------------------------------------
   Orders
   ------------------------------------------------------------ */

// better-sqlite3 has transaction(); the Node sqlite fallback does not.
function inTransaction(fn) {
    if (typeof db.transaction === 'function') {
        return db.transaction(fn)();
    }
    db.exec('BEGIN');
    try {
        const value = fn();
        db.exec('COMMIT');
        return value;
    } catch (err) {
        try { db.exec('ROLLBACK'); } catch (rollbackErr) { /* already closed */ }
        throw err;
    }
}

function recordStatus(orderId, status) {
    db.prepare(`
        INSERT INTO order_status_history (order_id, status)
        VALUES (?, ?)
    `).run(orderId, status);
}

// items is the server-verified snapshot:
// [{ id, name, qty, size, color, unitPriceZmw, lineTotalZmw }]
function createOrder({
    customerName,
    email,
    phone,
    deliveryAddress,
    deliveryLat,
    deliveryLng,
    items,
    totalZmw,
    userId,
}) {
    return inTransaction(() => {
        const result = db.prepare(`
            INSERT INTO orders (
                customer_name, email, phone, delivery_address,
                delivery_lat, delivery_lng, items_json, total_zmw, user_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            customerName,
            email,
            phone || null,
            deliveryAddress || null,
            deliveryLat == null ? null : deliveryLat,
            deliveryLng == null ? null : deliveryLng,
            JSON.stringify(items),
            totalZmw,
            userId
        );

        const orderId = Number(result.lastInsertRowid);
        recordStatus(orderId, 'placed');
        return orderId;
    });
}

function markOrderNotified(id) {
    db.prepare(`UPDATE orders SET notified = 1 WHERE id = ?`).run(id);
}

function getUnnotifiedOrderIds() {
    return db.prepare(`SELECT id FROM orders WHERE notified = 0 ORDER BY id`)
        .all()
        .map((row) => row.id);
}

function unpackOrder(row) {
    if (!row) return null;
    const { items_json, ...order } = row;
    let items = [];
    try {
        const parsed = JSON.parse(items_json);
        items = Array.isArray(parsed) ? parsed : [];
    } catch (err) {
        items = [];
    }
    return {
        ...order,
        items,
        payment_submitted: order.payment_submitted ? 1 : 0,
        payment_reference: order.payment_reference || '',
        payment_note: order.payment_note || '',
        payment_submitted_at: order.payment_submitted_at || '',
        payment_rejection: order.payment_rejection || '',
        payment_rejected_at: order.payment_rejected_at || '',
    };
}

function getOrder(id) {
    const row = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(id);
    return unpackOrder(row);
}

function listOrders() {
    const rows = db.prepare(`SELECT * FROM orders ORDER BY id DESC LIMIT 200`).all();
    return rows.map(unpackOrder);
}

/* The orders desk shows the latest 200. Analytics reads the whole
   table in one query and totals it in memory. */
function listAllOrders() {
    const rows = db.prepare(`SELECT * FROM orders ORDER BY id ASC`).all();
    return rows.map(unpackOrder);
}

function listUsersPublic() {
    return db.prepare(`
        SELECT id, name, email, phone, created_at, is_admin
        FROM users
        ORDER BY id ASC
    `).all();
}

function getDeskSettings() {
    const row = db.prepare(`
        SELECT monthly_target_zmw, yearly_target_zmw, updated_at
        FROM desk_settings WHERE id = 1
    `).get();
    if (!row) return { monthly_target_zmw: null, yearly_target_zmw: null, updated_at: null };
    return {
        monthly_target_zmw: row.monthly_target_zmw == null ? null : Number(row.monthly_target_zmw),
        yearly_target_zmw: row.yearly_target_zmw == null ? null : Number(row.yearly_target_zmw),
        updated_at: row.updated_at || null,
    };
}

function saveDeskSettings({ monthlyTargetZmw, yearlyTargetZmw }) {
    const existing = db.prepare(`SELECT id FROM desk_settings WHERE id = 1`).get();
    if (existing) {
        db.prepare(`
            UPDATE desk_settings
            SET monthly_target_zmw = ?, yearly_target_zmw = ?, updated_at = datetime('now')
            WHERE id = 1
        `).run(monthlyTargetZmw, yearlyTargetZmw);
    } else {
        db.prepare(`
            INSERT INTO desk_settings (id, monthly_target_zmw, yearly_target_zmw, updated_at)
            VALUES (1, ?, ?, datetime('now'))
        `).run(monthlyTargetZmw, yearlyTargetZmw);
    }
    return getDeskSettings();
}

function updateOrderStatus(id, status) {
    return inTransaction(() => {
        const row = db.prepare(`SELECT id, status FROM orders WHERE id = ?`).get(id);
        if (!row) return false;
        if (row.status !== status) {
            db.prepare(`UPDATE orders SET status = ? WHERE id = ?`).run(status, id);
            recordStatus(id, status);
        }
        return true;
    });
}

function orderWhere(userId, { status, orderId } = {}) {
    const clauses = ['user_id = ?'];
    const params = [userId];
    if (status) {
        clauses.push('status = ?');
        params.push(status);
    }
    if (orderId != null) {
        clauses.push('id = ?');
        params.push(orderId);
    }
    return { where: clauses.join(' AND '), params };
}

function countOrdersForUser(userId, filters) {
    const { where, params } = orderWhere(userId, filters);
    const row = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE ${where}`).get(...params);
    return row ? Number(row.n) : 0;
}

function listOrdersForUser(userId, { status, orderId, limit, offset }) {
    const { where, params } = orderWhere(userId, { status, orderId });
    const rows = db.prepare(`
        SELECT * FROM orders
        WHERE ${where}
        ORDER BY datetime(created_at) DESC, id DESC
        LIMIT ? OFFSET ?
    `).all(...params, limit, offset);
    return rows.map(unpackOrder);
}

function submitOrderPayment(id, userId, { reference, note }) {
    return inTransaction(() => {
        const row = db.prepare(`SELECT id, user_id, status FROM orders WHERE id = ?`).get(id);
        if (!row || Number(row.user_id) !== Number(userId)) return { error: 'missing' };
        if (row.status !== 'awaiting_payment') return { error: 'status' };
        db.prepare(`
            UPDATE orders
            SET payment_submitted = 1,
                payment_reference = ?,
                payment_note = ?,
                payment_submitted_at = datetime('now'),
                payment_rejection = NULL,
                payment_rejected_at = NULL
            WHERE id = ?
        `).run(reference, note || null, id);
        return { order: getOrder(id) };
    });
}

function rejectOrderPayment(id, reason) {
    return inTransaction(() => {
        const row = db.prepare(`SELECT id, status FROM orders WHERE id = ?`).get(id);
        if (!row) return { error: 'missing' };
        if (row.status !== 'awaiting_payment') return { error: 'status' };
        db.prepare(`
            UPDATE orders
            SET payment_submitted = 0,
                payment_rejection = ?,
                payment_rejected_at = datetime('now')
            WHERE id = ?
        `).run(reason, id);
        return { order: getOrder(id) };
    });
}

function getAppSetting(key) {
    const row = db.prepare(`SELECT value_json FROM app_settings WHERE key = ?`).get(key);
    if (!row) return null;
    try {
        return JSON.parse(row.value_json);
    } catch (err) {
        return null;
    }
}

function setAppSetting(key, value) {
    db.prepare(`
        INSERT INTO app_settings (key, value_json, updated_at)
        VALUES (?, ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET
            value_json = excluded.value_json,
            updated_at = datetime('now')
    `).run(key, JSON.stringify(value));
    return value;
}

function createNotification({ userId, orderId, type, title, body, href, highlight }) {
    return inTransaction(() => {
        const result = db.prepare(`
            INSERT INTO notifications (user_id, order_id, type, title, body, href, highlight, read)
            VALUES (?, ?, ?, ?, ?, ?, ?, 0)
        `).run(
            Number(userId),
            orderId == null ? null : Number(orderId),
            type,
            title,
            body,
            href || '',
            highlight ? 1 : 0
        );
        db.prepare(`
            UPDATE users
            SET unread_notifications = COALESCE(unread_notifications, 0) + 1
            WHERE id = ?
        `).run(Number(userId));
        return Number(result.lastInsertRowid);
    });
}

function listNotifications(userId, { limit, beforeId } = {}) {
    const uid = Number(userId);
    const size = limit;
    if (beforeId) {
        return db.prepare(`
            SELECT * FROM notifications
            WHERE user_id = ? AND id < ?
            ORDER BY id DESC
            LIMIT ?
        `).all(uid, Number(beforeId), size);
    }
    return db.prepare(`
        SELECT * FROM notifications
        WHERE user_id = ?
        ORDER BY id DESC
        LIMIT ?
    `).all(uid, size);
}

function countUnreadNotifications(userId) {
    const row = db.prepare(`SELECT unread_notifications AS n FROM users WHERE id = ?`).get(Number(userId));
    if (!row) return 0;
    return Math.max(0, Number(row.n) || 0);
}

function markNotificationRead(userId, id) {
    return inTransaction(() => {
        const row = db.prepare(`SELECT id, user_id, read FROM notifications WHERE id = ?`).get(Number(id));
        if (!row || Number(row.user_id) !== Number(userId)) return false;
        if (!row.read) {
            db.prepare(`UPDATE notifications SET read = 1 WHERE id = ?`).run(Number(id));
            db.prepare(`
                UPDATE users
                SET unread_notifications = MAX(COALESCE(unread_notifications, 1) - 1, 0)
                WHERE id = ?
            `).run(Number(userId));
        }
        return true;
    });
}

function markAllNotificationsRead(userId) {
    db.prepare(`UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0`).run(Number(userId));
    db.prepare(`UPDATE users SET unread_notifications = 0 WHERE id = ?`).run(Number(userId));
    return true;
}

function getOrderHistoryMap(orderIds) {
    const map = {};
    if (!orderIds.length) return map;
    const marks = orderIds.map(() => '?').join(', ');
    const rows = db.prepare(`
        SELECT order_id, status, created_at
        FROM order_status_history
        WHERE order_id IN (${marks})
        ORDER BY datetime(created_at) ASC, id ASC
    `).all(...orderIds.map(Number));
    rows.forEach((row) => {
        const key = Number(row.order_id);
        if (!map[key]) map[key] = [];
        map[key].push({ status: row.status, created_at: row.created_at });
    });
    return map;
}

// Only the SHA-256 of the emailed token is stored, never the token itself
function createPasswordReset(userId, tokenHash, minutes = 60) {
    // Tidy up old rows, and make sure an account only ever has one live link
    db.prepare(`DELETE FROM password_resets WHERE expires_at < datetime('now', '-1 day')`).run();
    db.prepare(`UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL`).run(userId);
    db.prepare(`
        INSERT INTO password_resets (user_id, token_hash, expires_at)
        VALUES (?, ?, datetime('now', ?))
    `).run(userId, tokenHash, `+${minutes} minutes`);
}

function getValidPasswordReset(tokenHash) {
    return db.prepare(`
        SELECT id, user_id FROM password_resets
        WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')
    `).get(tokenHash);
}

// Burn the link first, then change the password: if the second step ever
// failed, the person just asks for a new link instead of a link staying live.
function completePasswordReset(userId, passwordHash) {
    db.prepare(`UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL`).run(userId);
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(passwordHash, userId);
}

module.exports = {
    db,
    insertMessage,
    markEmailed,
    getAllMessages,
    createUser,
    getUserByEmail,
    getUserById,
    updateUserProfile,
    setUserAdmin,
    promoteExistingAdminEmails,
    createOrder,
    getOrder,
    markOrderNotified,
    getUnnotifiedOrderIds,
    listOrders,
    listAllOrders,
    listUsersPublic,
    getDeskSettings,
    saveDeskSettings,
    listOrdersForUser,
    countOrdersForUser,
    getOrderHistoryMap,
    backfillPlacedHistory,
    updateOrderStatus,
    submitOrderPayment,
    rejectOrderPayment,
    getAppSetting,
    setAppSetting,
    createNotification,
    listNotifications,
    countUnreadNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    createPasswordReset,
    getValidPasswordReset,
    completePasswordReset
};