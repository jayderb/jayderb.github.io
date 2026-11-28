/* Copy the SQLite file and data/uploads into Firestore.
   Safe to run again: document ids come from the SQLite keys and from
   a hash of each image, so a second run overwrites the same documents.

   The SQLite file is only read (aside from the schema updates sqlite.js
   applies when it opens an older file). Image URLs are rewritten in the
   Firestore product documents, from /api/media/… to /api/images/…. */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function tableExists(db, name) {
    const row = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name);
    return Boolean(row);
}

function asInt(value, fallback = null) {
    if (typeof value === 'bigint') return Number(value);
    if (value == null || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function asNum(value) {
    if (typeof value === 'bigint') return Number(value);
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function contentTypeFor(filename) {
    const ext = path.extname(filename).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    return null;
}

function imageIdFor(buffer) {
    return `m${crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20)}`;
}

function rewriteUrls(value, imageIds) {
    if (typeof value !== 'string' || !value.includes('/api/media/')) return value;
    let next = value;
    imageIds.forEach((id, filename) => {
        next = next.split(`/api/media/${filename}`).join(`/api/images/${id}`);
    });
    return next;
}

async function flush(firestore, ops) {
    for (let i = 0; i < ops.length; i += 400) {
        const batch = firestore.batch();
        ops.slice(i, i + 400).forEach((fn) => fn(batch));
        await batch.commit();
    }
}

async function raiseCounters(firestore, partial) {
    const ref = firestore.collection('meta').doc('counters');
    await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.exists ? snap.data() : {};
        const next = {};
        Object.keys(partial).forEach((key) => {
            next[key] = Math.max(asInt(current[key], 0), asInt(partial[key], 0));
        });
        tx.set(ref, next, { merge: true });
    });
}

async function migrate({ uploadDir } = {}) {
    const { db } = require('./sqlite');
    const store = require('./firestore-store');
    const firestore = store.openFirestore();
    const imagesDir = uploadDir || path.join(__dirname, '..', '..', 'data', 'uploads');

    const imageIds = new Map();
    let images = 0;
    if (fs.existsSync(imagesDir)) {
        const names = fs.readdirSync(imagesDir);
        for (const name of names) {
            const type = contentTypeFor(name);
            if (!type) continue;
            const full = path.join(imagesDir, name);
            if (!fs.statSync(full).isFile()) continue;
            const buffer = fs.readFileSync(full);
            const id = imageIdFor(buffer);
            const etag = crypto.createHash('sha256').update(buffer).digest('hex');
            await store.writeImageDoc(id, buffer, type, etag);
            imageIds.set(name, id);
            images += 1;
        }
    }

    const users = db.prepare('SELECT * FROM users').all();
    const orders = db.prepare('SELECT * FROM orders').all();
    const history = db.prepare('SELECT * FROM order_status_history').all();
    const products = db.prepare('SELECT * FROM products').all();
    const messages = db.prepare('SELECT * FROM contact_messages').all();
    const resets = db.prepare('SELECT * FROM password_resets').all();
    const notifications = tableExists(db, 'notifications')
        ? db.prepare('SELECT * FROM notifications').all()
        : [];
    const settings = tableExists(db, 'app_settings')
        ? db.prepare('SELECT * FROM app_settings').all()
        : [];

    const ops = [];
    users.forEach((row) => {
        const id = asInt(row.id);
        const email = String(row.email || '').trim().toLowerCase();
        const doc = {
            id,
            name: row.name,
            email,
            phone: row.phone || null,
            password_hash: row.password_hash,
            delivery_address: row.delivery_address || null,
            is_admin: row.is_admin ? 1 : 0,
            unread_notifications: asInt(row.unread_notifications, 0),
            created_at: row.created_at,
        };
        ops.push((batch) => batch.set(firestore.collection('users').doc(String(id)), doc));
        if (email) {
            ops.push((batch) => batch.set(firestore.collection('user_emails').doc(email), { userId: id }));
        }
    });

    orders.forEach((row) => {
        const id = asInt(row.id);
        ops.push((batch) => batch.set(firestore.collection('orders').doc(String(id)), {
            id,
            customer_name: row.customer_name,
            email: row.email,
            phone: row.phone || null,
            delivery_address: row.delivery_address || null,
            delivery_lat: asNum(row.delivery_lat),
            delivery_lng: asNum(row.delivery_lng),
            items_json: row.items_json,
            total_zmw: asInt(row.total_zmw, 0),
            status: row.status || 'pending',
            notified: row.notified ? 1 : 0,
            user_id: asInt(row.user_id),
            created_at: row.created_at,
            payment_submitted: row.payment_submitted ? 1 : 0,
            payment_reference: row.payment_reference || '',
            payment_note: row.payment_note || '',
            payment_submitted_at: row.payment_submitted_at || '',
            payment_rejection: row.payment_rejection || '',
            payment_rejected_at: row.payment_rejected_at || '',
        }));
    });

    notifications.forEach((row) => {
        const id = asInt(row.id);
        ops.push((batch) => batch.set(firestore.collection('notifications').doc(String(id)), {
            id,
            user_id: asInt(row.user_id),
            order_id: row.order_id == null ? null : asInt(row.order_id),
            type: row.type,
            title: row.title,
            body: row.body,
            href: row.href || '',
            highlight: row.highlight ? 1 : 0,
            read: row.read ? 1 : 0,
            created_at: row.created_at,
        }));
    });

    settings.forEach((row) => {
        if (!row.key) return;
        let value = null;
        try { value = JSON.parse(row.value_json); } catch (err) { value = null; }
        ops.push((batch) => batch.set(firestore.collection('settings').doc(String(row.key)), {
            value,
            updated_at: row.updated_at,
        }));
    });

    history.forEach((row) => {
        const id = asInt(row.id);
        ops.push((batch) => batch.set(firestore.collection('order_status_history').doc(String(id)), {
            id,
            order_id: asInt(row.order_id),
            status: row.status,
            created_at: row.created_at,
        }));
    });

    products.forEach((row) => {
        ops.push((batch) => batch.set(firestore.collection('products').doc(String(row.id)), {
            id: row.id,
            name: row.name,
            description: row.description || '',
            price_zmw: asInt(row.price_zmw, 0),
            compare_at_zmw: asInt(row.compare_at_zmw),
            price_prefix: row.price_prefix || '',
            category: row.category,
            collection: row.collection || '',
            fit: row.fit || '',
            badge: row.badge || null,
            image: rewriteUrls(row.image || '', imageIds),
            colors_json: rewriteUrls(row.colors_json || '[]', imageIds),
            sizes_json: row.sizes_json || '[]',
            stock: asInt(row.stock),
            availability: row.availability || 'unknown',
            featured: row.featured ? 1 : 0,
            published: row.published ? 1 : 0,
            archived: row.archived ? 1 : 0,
            sort_order: asInt(row.sort_order, 0),
            updated_at: row.updated_at,
        }));
    });

    messages.forEach((row) => {
        const id = asInt(row.id);
        ops.push((batch) => batch.set(firestore.collection('contact_messages').doc(String(id)), {
            id,
            name: row.name,
            email: row.email,
            subject: row.subject || null,
            message: row.message,
            emailed: row.emailed ? 1 : 0,
            created_at: row.created_at,
        }));
    });

    resets.forEach((row) => {
        if (!row.token_hash) return;
        const id = asInt(row.id);
        ops.push((batch) => batch.set(firestore.collection('password_resets').doc(String(row.token_hash)), {
            id,
            user_id: asInt(row.user_id),
            token_hash: row.token_hash,
            expires_at: row.expires_at,
            used_at: row.used_at || null,
            created_at: row.created_at,
        }));
    });

    await flush(firestore, ops);
    await raiseCounters(firestore, {
        users: users.reduce((max, row) => Math.max(max, asInt(row.id, 0)), 0),
        orders: orders.reduce((max, row) => Math.max(max, asInt(row.id, 0)), 0),
        history: history.reduce((max, row) => Math.max(max, asInt(row.id, 0)), 0),
        messages: messages.reduce((max, row) => Math.max(max, asInt(row.id, 0)), 0),
        resets: resets.reduce((max, row) => Math.max(max, asInt(row.id, 0)), 0),
        notifications: notifications.reduce((max, row) => Math.max(max, asInt(row.id, 0)), 0),
    });
    store.invalidateProducts();

    return {
        users: users.length,
        orders: orders.length,
        history: history.length,
        products: products.length,
        messages: messages.length,
        resets: resets.length,
        notifications: notifications.length,
        images,
    };
}

module.exports = { migrate };
