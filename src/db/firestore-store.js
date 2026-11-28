/* Cloud Firestore store. Same function names as sqlite.js.
   The Admin SDK is server-side only. Client rules deny these collections.

   Numeric ids are kept so existing JWTs and order numbers still work.
   Dates stay in the SQLite "YYYY-MM-DD HH:MM:SS" UTC form the shop already parses.

   The product list is cached in memory. A request does not scan the catalogue.
   Images live here too: one document when the file is small, chunks when a
   migrated upload is larger. Firebase Storage is not used (it needs Blaze). */

const crypto = require('crypto');
const { initializeApp, getApps, getApp, cert } = require('firebase-admin/app');
const { getFirestore, initializeFirestore } = require('firebase-admin/firestore');

const PRODUCT_CACHE_MS = 60 * 1000;
const UPLOAD_MAX_BYTES = 300 * 1024;
const CHUNK_BYTES = 500 * 1024;
const IMAGE_CACHE_MAX = 32;
const IMAGE_MISS_MS = 60 * 1000;
const IMAGE_MISS_MAX = 1000;

let firestoreDb = null;
let productCache = { expires: 0, rows: null };
const imageCache = new Map();
const imageMisses = new Map();

function sqlNow(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function uniqueEmailError() {
    const err = new Error('UNIQUE constraint failed: users.email');
    err.code = 'SQLITE_CONSTRAINT_UNIQUE';
    return err;
}

function loadServiceAccount() {
    const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
    if (!raw) return null;
    let text = raw;
    if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
        text = text.slice(1, -1);
    }
    if (!text.startsWith('{')) {
        text = Buffer.from(text, 'base64').toString('utf8');
    }
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (err) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON or base64-encoded JSON.');
    }
    if (!parsed || typeof parsed !== 'object' || !parsed.client_email || !parsed.private_key) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT must be a Firebase service account key.');
    }
    return parsed;
}

function db() {
    if (firestoreDb) return firestoreDb;
    const projectId = process.env.FIREBASE_PROJECT_ID
        || process.env.GCLOUD_PROJECT
        || 'krinttufwale-001';
    if (!getApps().length) {
        // The emulator must win over a real key so a local test cannot write production.
        if (process.env.FIRESTORE_EMULATOR_HOST) {
            initializeApp({ projectId });
        } else {
            const account = loadServiceAccount();
            if (!account) {
                throw new Error(
                    'Firestore is selected but FIREBASE_SERVICE_ACCOUNT is empty. ' +
                    'Paste the service account JSON, or its base64, into that variable. ' +
                    'Set DATA_BACKEND=sqlite to keep the local database.'
                );
            }
            initializeApp({
                credential: cert(account),
                projectId: account.project_id || projectId,
            });
        }
    }
    try {
        firestoreDb = initializeFirestore(getApp(), { ignoreUndefinedProperties: true });
    } catch (err) {
        firestoreDb = getFirestore();
    }
    return firestoreDb;
}

function countersRef() {
    return db().collection('meta').doc('counters');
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

function invalidateProducts() {
    productCache = { expires: 0, rows: null };
}

async function allProductRows() {
    if (productCache.rows && productCache.expires > Date.now()) return productCache.rows;
    const snap = await db().collection('products').get();
    const rows = snap.docs.map((doc) => doc.data());
    rows.sort((a, b) => {
        const byOrder = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
        if (byOrder) return byOrder;
        return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
    });
    productCache = { rows, expires: Date.now() + PRODUCT_CACHE_MS };
    return rows;
}

function rememberImage(id, value) {
    imageMisses.delete(id);
    if (imageCache.has(id)) imageCache.delete(id);
    imageCache.set(id, value);
    while (imageCache.size > IMAGE_CACHE_MAX) {
        const oldest = imageCache.keys().next().value;
        imageCache.delete(oldest);
    }
}

function rememberImageMiss(id) {
    if (imageMisses.has(id)) imageMisses.delete(id);
    imageMisses.set(id, Date.now() + IMAGE_MISS_MS);
    while (imageMisses.size > IMAGE_MISS_MAX) {
        const oldest = imageMisses.keys().next().value;
        imageMisses.delete(oldest);
    }
}

async function deleteChunks(ref) {
    const existing = await ref.collection('chunks').get();
    if (existing.empty) return;
    const batch = db().batch();
    existing.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
}

async function writeImageDoc(id, buffer, contentType, etag) {
    imageMisses.delete(id);
    const ref = db().collection('images').doc(id);
    const base = {
        id,
        contentType: contentType || 'application/octet-stream',
        bytes: buffer.length,
        etag,
        created_at: sqlNow(),
    };
    if (buffer.length <= CHUNK_BYTES) {
        await ref.set({ ...base, chunked: false, data: buffer.toString('base64') });
        await deleteChunks(ref);
        return;
    }
    const parts = [];
    for (let offset = 0; offset < buffer.length; offset += CHUNK_BYTES) {
        parts.push(buffer.subarray(offset, offset + CHUNK_BYTES));
    }
    await ref.set({ ...base, chunked: true, chunks: parts.length });
    await deleteChunks(ref);
    for (let index = 0; index < parts.length; index += 1) {
        await ref.collection('chunks').doc(String(index)).set({
            index,
            data: Buffer.from(parts[index]).toString('base64'),
        });
    }
}

async function saveImage(buffer, contentType) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        const err = new Error('Choose an image to upload.');
        err.status = 400;
        throw err;
    }
    if (buffer.length > UPLOAD_MAX_BYTES) {
        const err = new Error('That image is larger than 300 KB.');
        err.status = 400;
        throw err;
    }
    const id = crypto.randomBytes(9).toString('base64url');
    const etag = crypto.createHash('sha256').update(buffer).digest('hex');
    await writeImageDoc(id, buffer, contentType, etag);
    rememberImage(id, { buffer, contentType: contentType || 'image/webp', etag });
    return id;
}

async function getImage(id) {
    if (imageCache.has(id)) {
        const cached = imageCache.get(id);
        rememberImage(id, cached);
        return cached;
    }
    const missedUntil = imageMisses.get(id);
    if (missedUntil && missedUntil > Date.now()) return null;
    const ref = db().collection('images').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
        rememberImageMiss(id);
        return null;
    }
    const data = snap.data();
    let buffer;
    if (!data.chunked) {
        buffer = Buffer.from(data.data || '', 'base64');
    } else {
        const chunks = await ref.collection('chunks').orderBy('index').get();
        buffer = Buffer.concat(chunks.docs.map((doc) => Buffer.from(doc.data().data || '', 'base64')));
    }
    const value = {
        buffer,
        contentType: data.contentType || 'application/octet-stream',
        etag: data.etag,
    };
    rememberImage(id, value);
    return value;
}

/* ------------------------------------------------------------
   Users
   ------------------------------------------------------------ */

async function createUser({ name, email, phone, passwordHash }) {
    const normalized = String(email || '').trim().toLowerCase();
    const emailRef = db().collection('user_emails').doc(normalized);
    return db().runTransaction(async (tx) => {
        const existing = await tx.get(emailRef);
        if (existing.exists) throw uniqueEmailError();
        const counterSnap = await tx.get(countersRef());
        const id = ((counterSnap.exists && counterSnap.data().users) || 0) + 1;
        const row = {
            id,
            name,
            email: normalized,
            phone: phone || null,
            password_hash: passwordHash,
            delivery_address: null,
            is_admin: 0,
            unread_notifications: 0,
            created_at: sqlNow(),
        };
        tx.set(countersRef(), { users: id }, { merge: true });
        tx.set(db().collection('users').doc(String(id)), row);
        tx.set(emailRef, { userId: id });
        return id;
    });
}

async function getUserByEmail(email) {
    const key = String(email || '').trim().toLowerCase();
    if (!key) return undefined;
    const pointer = await db().collection('user_emails').doc(key).get();
    if (!pointer.exists) return undefined;
    const user = await db().collection('users').doc(String(pointer.data().userId)).get();
    return user.exists ? user.data() : undefined;
}

async function getUserById(id) {
    const n = Number(id);
    if (!Number.isInteger(n) || n < 1) return undefined;
    const snap = await db().collection('users').doc(String(n)).get();
    if (!snap.exists) return undefined;
    const row = snap.data();
    return {
        id: row.id,
        name: row.name,
        email: row.email,
        phone: row.phone == null ? null : row.phone,
        delivery_address: row.delivery_address == null ? null : row.delivery_address,
        created_at: row.created_at,
        is_admin: row.is_admin ? 1 : 0,
    };
}

async function updateUserProfile(id, { name, phone, deliveryAddress }) {
    const ref = db().collection('users').doc(String(id));
    const snap = await ref.get();
    if (!snap.exists) return false;
    await ref.update({
        name,
        phone: phone || null,
        delivery_address: deliveryAddress || null,
    });
    return true;
}

async function setUserAdmin(id, isAdmin) {
    const ref = db().collection('users').doc(String(id));
    const snap = await ref.get();
    if (!snap.exists) return false;
    await ref.update({ is_admin: isAdmin ? 1 : 0 });
    return true;
}

async function promoteExistingAdminEmails() {
    const emails = (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
    for (const email of emails) {
        const user = await getUserByEmail(email);
        if (!user) {
            console.warn(
                `ADMIN_EMAILS lists ${email}, but no account has that address. ` +
                'Admin was not granted. Sign up with that address first, then restart. ' +
                'A later signup does not become admin on its own.'
            );
            continue;
        }
        if (!user.is_admin) {
            await setUserAdmin(user.id, true);
            console.log(`Admin granted to existing account ${user.email}.`);
        }
    }
}

/* ------------------------------------------------------------
   Orders
   ------------------------------------------------------------ */

async function createOrder({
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
    return db().runTransaction(async (tx) => {
        const counterSnap = await tx.get(countersRef());
        const counters = counterSnap.exists ? counterSnap.data() : {};
        const orderId = (counters.orders || 0) + 1;
        const historyId = (counters.history || 0) + 1;
        const createdAt = sqlNow();
        tx.set(countersRef(), { orders: orderId, history: historyId }, { merge: true });
        tx.set(db().collection('orders').doc(String(orderId)), {
            id: orderId,
            customer_name: customerName,
            email,
            phone: phone || null,
            delivery_address: deliveryAddress || null,
            delivery_lat: deliveryLat == null ? null : deliveryLat,
            delivery_lng: deliveryLng == null ? null : deliveryLng,
            items_json: JSON.stringify(items),
            total_zmw: totalZmw,
            status: 'pending',
            notified: 0,
            user_id: userId == null ? null : Number(userId),
            created_at: createdAt,
        });
        tx.set(db().collection('order_status_history').doc(String(historyId)), {
            id: historyId,
            order_id: orderId,
            status: 'placed',
            created_at: createdAt,
        });
        return orderId;
    });
}

async function markOrderNotified(id) {
    const ref = db().collection('orders').doc(String(id));
    try {
        await ref.update({ notified: 1 });
    } catch (err) {
        if (err.code !== 5 && err.code !== 'not-found') throw err;
    }
}

async function getUnnotifiedOrderIds() {
    const snap = await db().collection('orders').where('notified', '==', 0).orderBy('id').limit(200).get();
    return snap.docs.map((doc) => doc.data().id);
}

async function getOrder(id) {
    const n = Number(id);
    if (!Number.isInteger(n) || n < 1) return null;
    const snap = await db().collection('orders').doc(String(n)).get();
    return snap.exists ? unpackOrder(snap.data()) : null;
}

async function listOrders() {
    const snap = await db().collection('orders').orderBy('id', 'desc').limit(200).get();
    return snap.docs.map((doc) => unpackOrder(doc.data()));
}

/* One paged read of the orders collection, not a document get per
   order. The desk holds the result in memory for a short while so
   a refresh does not spend the free-tier read again. */
async function listAllOrders() {
    const out = [];
    let last = null;
    for (;;) {
        let query = db().collection('orders').orderBy('id').limit(300);
        if (last) query = query.startAfter(last);
        const page = await query.get();
        if (page.empty) break;
        page.docs.forEach((doc) => out.push(unpackOrder(doc.data())));
        last = page.docs[page.docs.length - 1];
        if (page.size < 300) break;
    }
    return out;
}

async function listUsersPublic() {
    const snap = await db().collection('users')
        .select('id', 'name', 'email', 'phone', 'created_at', 'is_admin')
        .get();
    return snap.docs.map((doc) => {
        const row = doc.data() || {};
        return {
            id: row.id,
            name: row.name || '',
            email: row.email || '',
            phone: row.phone == null ? null : row.phone,
            created_at: row.created_at || null,
            is_admin: row.is_admin ? 1 : 0,
        };
    });
}

function emptySettings() {
    return { monthly_target_zmw: null, yearly_target_zmw: null, updated_at: null };
}

async function getDeskSettings() {
    const snap = await db().collection('meta').doc('desk').get();
    if (!snap.exists) return emptySettings();
    const data = snap.data() || {};
    return {
        monthly_target_zmw: data.monthly_target_zmw == null ? null : Number(data.monthly_target_zmw),
        yearly_target_zmw: data.yearly_target_zmw == null ? null : Number(data.yearly_target_zmw),
        updated_at: data.updated_at || null,
    };
}

async function saveDeskSettings({ monthlyTargetZmw, yearlyTargetZmw }) {
    const next = {
        monthly_target_zmw: monthlyTargetZmw == null ? null : Number(monthlyTargetZmw),
        yearly_target_zmw: yearlyTargetZmw == null ? null : Number(yearlyTargetZmw),
        updated_at: sqlNow(),
    };
    await db().collection('meta').doc('desk').set(next, { merge: true });
    return next;
}

async function updateOrderStatus(id, status) {
    const n = Number(id);
    return db().runTransaction(async (tx) => {
        const ref = db().collection('orders').doc(String(n));
        const snap = await tx.get(ref);
        if (!snap.exists) return false;
        if (snap.data().status === status) return true;
        const counterSnap = await tx.get(countersRef());
        const historyId = ((counterSnap.exists && counterSnap.data().history) || 0) + 1;
        tx.set(countersRef(), { history: historyId }, { merge: true });
        tx.update(ref, { status });
        tx.set(db().collection('order_status_history').doc(String(historyId)), {
            id: historyId,
            order_id: n,
            status,
            created_at: sqlNow(),
        });
        return true;
    });
}

async function listOrdersForUser(userId, { status, orderId, limit, offset }) {
    const uid = Number(userId);
    if (orderId != null) {
        const order = await getOrder(orderId);
        if (!order || Number(order.user_id) !== uid) return [];
        if (status && order.status !== status) return [];
        if (offset > 0) return [];
        return [order];
    }
    let query = db().collection('orders').where('user_id', '==', uid);
    if (status) query = query.where('status', '==', status);
    query = query.orderBy('created_at', 'desc').orderBy('id', 'desc');
    if (offset > 0) query = query.offset(offset);
    const snap = await query.limit(limit).get();
    return snap.docs.map((doc) => unpackOrder(doc.data()));
}

async function countOrdersForUser(userId, filters = {}) {
    if (filters.orderId != null) {
        const rows = await listOrdersForUser(userId, {
            status: filters.status,
            orderId: filters.orderId,
            limit: 1,
            offset: 0,
        });
        return rows.length;
    }
    let query = db().collection('orders').where('user_id', '==', Number(userId));
    if (filters.status) query = query.where('status', '==', filters.status);
    const snap = await query.count().get();
    return Number(snap.data().count) || 0;
}

async function getOrderHistoryMap(orderIds) {
    const map = {};
    const ids = [...new Set(orderIds.map(Number))].filter((id) => Number.isInteger(id) && id > 0);
    if (!ids.length) return map;
    for (let i = 0; i < ids.length; i += 30) {
        const chunk = ids.slice(i, i + 30);
        const snap = await db().collection('order_status_history')
            .where('order_id', 'in', chunk)
            .orderBy('created_at')
            .orderBy('id')
            .get();
        snap.docs.forEach((doc) => {
            const row = doc.data();
            const key = Number(row.order_id);
            if (!map[key]) map[key] = [];
            map[key].push({ status: row.status, created_at: row.created_at });
        });
    }
    return map;
}

async function submitOrderPayment(id, userId, { reference, note }) {
    const n = Number(id);
    const uid = Number(userId);
    return db().runTransaction(async (tx) => {
        const ref = db().collection('orders').doc(String(n));
        const snap = await tx.get(ref);
        if (!snap.exists || Number(snap.data().user_id) !== uid) return { error: 'missing' };
        if (snap.data().status !== 'awaiting_payment') return { error: 'status' };
        const patch = {
            payment_submitted: 1,
            payment_reference: reference,
            payment_note: note || '',
            payment_submitted_at: sqlNow(),
            payment_rejection: '',
            payment_rejected_at: '',
        };
        tx.update(ref, patch);
        return { order: unpackOrder({ ...snap.data(), ...patch }) };
    });
}

async function rejectOrderPayment(id, reason) {
    const n = Number(id);
    return db().runTransaction(async (tx) => {
        const ref = db().collection('orders').doc(String(n));
        const snap = await tx.get(ref);
        if (!snap.exists) return { error: 'missing' };
        if (snap.data().status !== 'awaiting_payment') return { error: 'status' };
        const patch = {
            payment_submitted: 0,
            payment_rejection: reason,
            payment_rejected_at: sqlNow(),
        };
        tx.update(ref, patch);
        return { order: unpackOrder({ ...snap.data(), ...patch }) };
    });
}

async function getAppSetting(key) {
    const snap = await db().collection('settings').doc(String(key)).get();
    if (!snap.exists) return null;
    const value = snap.data().value;
    return value && typeof value === 'object' ? value : null;
}

async function setAppSetting(key, value) {
    await db().collection('settings').doc(String(key)).set({
        value,
        updated_at: sqlNow(),
    });
    return value;
}

async function createNotification({ userId, orderId, type, title, body, href, highlight }) {
    const uid = Number(userId);
    return db().runTransaction(async (tx) => {
        const counterSnap = await tx.get(countersRef());
        const userRef = db().collection('users').doc(String(uid));
        const userSnap = await tx.get(userRef);
        const id = ((counterSnap.exists && counterSnap.data().notifications) || 0) + 1;
        const current = userSnap.exists ? Number(userSnap.data().unread_notifications) || 0 : 0;
        tx.set(countersRef(), { notifications: id }, { merge: true });
        tx.set(db().collection('notifications').doc(String(id)), {
            id,
            user_id: uid,
            order_id: orderId == null ? null : Number(orderId),
            type,
            title,
            body,
            href: href || '',
            highlight: highlight ? 1 : 0,
            read: 0,
            created_at: sqlNow(),
        });
        tx.set(userRef, { unread_notifications: current + 1 }, { merge: true });
        return id;
    });
}

async function listNotifications(userId, { limit, beforeId } = {}) {
    const uid = Number(userId);
    let query = db().collection('notifications').where('user_id', '==', uid).orderBy('id', 'desc');
    if (beforeId) query = query.where('id', '<', Number(beforeId));
    const snap = await query.limit(limit).get();
    return snap.docs.map((doc) => doc.data());
}

async function countUnreadNotifications(userId) {
    const snap = await db().collection('users').doc(String(Number(userId))).get();
    if (!snap.exists) return 0;
    return Math.max(0, Number(snap.data().unread_notifications) || 0);
}

async function markNotificationRead(userId, id) {
    const uid = Number(userId);
    const n = Number(id);
    return db().runTransaction(async (tx) => {
        const ref = db().collection('notifications').doc(String(n));
        const userRef = db().collection('users').doc(String(uid));
        const snap = await tx.get(ref);
        const userSnap = await tx.get(userRef);
        if (!snap.exists || Number(snap.data().user_id) !== uid) return false;
        if (snap.data().read) return true;
        const current = userSnap.exists ? Number(userSnap.data().unread_notifications) || 0 : 0;
        tx.update(ref, { read: 1 });
        tx.set(userRef, { unread_notifications: Math.max(0, current - 1) }, { merge: true });
        return true;
    });
}

async function markAllNotificationsRead(userId) {
    const uid = Number(userId);
    for (;;) {
        const snap = await db().collection('notifications')
            .where('user_id', '==', uid)
            .where('read', '==', 0)
            .limit(200)
            .get();
        if (snap.empty) break;
        const batch = db().batch();
        snap.docs.forEach((doc) => batch.update(doc.ref, { read: 1 }));
        await batch.commit();
        if (snap.size < 200) break;
    }
    await db().collection('users').doc(String(uid)).set({ unread_notifications: 0 }, { merge: true });
    return true;
}

async function backfillPlacedHistory() {
    const stateRef = db().collection('meta').doc('backfill');
    const state = await stateRef.get();
    if (state.exists && state.data().placed === true) return;
    let last = null;
    for (;;) {
        let query = db().collection('orders').orderBy('id').limit(100);
        if (last) query = query.startAfter(last);
        const page = await query.get();
        if (page.empty) break;
        const ids = page.docs.map((doc) => doc.data().id);
        const history = await getOrderHistoryMap(ids);
        const missing = page.docs.filter((doc) => {
            const list = history[doc.data().id];
            return !list || list.length === 0;
        });
        if (missing.length) {
            await db().runTransaction(async (tx) => {
                const counterSnap = await tx.get(countersRef());
                let next = (counterSnap.exists && counterSnap.data().history) || 0;
                missing.forEach((doc) => {
                    const order = doc.data();
                    next += 1;
                    tx.set(db().collection('order_status_history').doc(String(next)), {
                        id: next,
                        order_id: order.id,
                        status: 'placed',
                        created_at: order.created_at || sqlNow(),
                    });
                });
                tx.set(countersRef(), { history: next }, { merge: true });
            });
        }
        last = page.docs[page.docs.length - 1];
        if (page.size < 100) break;
    }
    await stateRef.set({ placed: true }, { merge: true });
}

/* ------------------------------------------------------------
   Contact messages and password resets
   ------------------------------------------------------------ */

async function insertMessage({ name, email, subject, message }) {
    return db().runTransaction(async (tx) => {
        const counterSnap = await tx.get(countersRef());
        const id = ((counterSnap.exists && counterSnap.data().messages) || 0) + 1;
        tx.set(countersRef(), { messages: id }, { merge: true });
        tx.set(db().collection('contact_messages').doc(String(id)), {
            id,
            name,
            email,
            subject: subject || null,
            message,
            emailed: 0,
            created_at: sqlNow(),
        });
        return id;
    });
}

async function markEmailed(id) {
    const ref = db().collection('contact_messages').doc(String(id));
    try {
        await ref.update({ emailed: 1 });
    } catch (err) {
        if (err.code !== 5 && err.code !== 'not-found') throw err;
    }
}

async function getAllMessages() {
    const snap = await db().collection('contact_messages').orderBy('created_at', 'desc').limit(500).get();
    return snap.docs.map((doc) => doc.data());
}

async function createPasswordReset(userId, tokenHash, minutes = 60) {
    const uid = Number(userId);
    const cutoff = sqlNow(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const [expired, live] = await Promise.all([
        db().collection('password_resets').where('expires_at', '<', cutoff).limit(50).get(),
        db().collection('password_resets').where('user_id', '==', uid).where('used_at', '==', null).get(),
    ]);
    await db().runTransaction(async (tx) => {
        const counterSnap = await tx.get(countersRef());
        const id = ((counterSnap.exists && counterSnap.data().resets) || 0) + 1;
        const now = sqlNow();
        tx.set(countersRef(), { resets: id }, { merge: true });
        expired.docs.forEach((doc) => tx.delete(doc.ref));
        live.docs.forEach((doc) => tx.update(doc.ref, { used_at: now }));
        tx.set(db().collection('password_resets').doc(tokenHash), {
            id,
            user_id: uid,
            token_hash: tokenHash,
            expires_at: sqlNow(new Date(Date.now() + minutes * 60 * 1000)),
            used_at: null,
            created_at: now,
        });
    });
}

async function getValidPasswordReset(tokenHash) {
    const snap = await db().collection('password_resets').doc(String(tokenHash)).get();
    if (!snap.exists) return undefined;
    const row = snap.data();
    if (row.used_at) return undefined;
    if (!row.expires_at || row.expires_at <= sqlNow()) return undefined;
    return { id: row.id, user_id: row.user_id };
}

async function completePasswordReset(userId, passwordHash) {
    const uid = Number(userId);
    const live = await db().collection('password_resets').where('user_id', '==', uid).where('used_at', '==', null).get();
    const batch = db().batch();
    const now = sqlNow();
    live.docs.forEach((doc) => batch.update(doc.ref, { used_at: now }));
    batch.update(db().collection('users').doc(String(uid)), { password_hash: passwordHash });
    await batch.commit();
}

/* ------------------------------------------------------------
   Catalogue. The whole list is cached; writes drop the cache.
   ------------------------------------------------------------ */

function productRow(data) {
    return {
        id: data.id,
        name: data.name,
        description: data.description || '',
        price_zmw: data.priceZmw,
        compare_at_zmw: data.compareAtZmw == null ? null : data.compareAtZmw,
        price_prefix: data.pricePrefix || '',
        category: data.category,
        collection: data.collection || '',
        fit: data.fit || '',
        badge: data.badge || null,
        image: data.image || '',
        colors_json: JSON.stringify(data.variants || []),
        sizes_json: JSON.stringify(data.sizes || []),
        stock: data.stock == null ? null : data.stock,
        availability: data.availability || 'unknown',
        featured: data.featured ? 1 : 0,
        published: data.published ? 1 : 0,
        archived: data.archived ? 1 : 0,
        sort_order: data.sortOrder,
        updated_at: sqlNow(),
    };
}

async function getProductRow(id) {
    const rows = await allProductRows();
    return rows.find((row) => row.id === id);
}

async function listProductRows({ includeArchived = true, publishedOnly = false } = {}) {
    const rows = await allProductRows();
    if (publishedOnly) return rows.filter((row) => row.published && !row.archived);
    if (!includeArchived) return rows.filter((row) => !row.archived);
    return rows;
}

async function countProducts() {
    const rows = await allProductRows();
    return rows.length;
}

async function writeProduct(data, previousId) {
    const row = productRow(data);
    const batch = db().batch();
    if (previousId && previousId !== data.id) {
        batch.delete(db().collection('products').doc(String(previousId)));
    }
    batch.set(db().collection('products').doc(String(data.id)), row);
    await batch.commit();
    invalidateProducts();
    return row;
}

async function updateProductImage(id, image) {
    const row = await getProductRow(id);
    if (!row) return false;
    await db().collection('products').doc(String(id)).update({ image, updated_at: sqlNow() });
    invalidateProducts();
    return true;
}

async function archiveProduct(id) {
    const row = await getProductRow(id);
    if (!row) return false;
    await db().collection('products').doc(String(id)).update({
        archived: 1,
        published: 0,
        updated_at: sqlNow(),
    });
    invalidateProducts();
    return true;
}

async function deleteProduct(id) {
    const row = await getProductRow(id);
    if (!row) return false;
    await db().collection('products').doc(String(id)).delete();
    invalidateProducts();
    return true;
}

const productApi = {
    getProductRow,
    listProductRows,
    countProducts,
    writeProduct,
    updateProductImage,
    archiveProduct,
    deleteProduct,
};

function openFirestore() {
    return db();
}

module.exports = {
    openFirestore,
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
    completePasswordReset,
    productApi,
    saveImage,
    getImage,
    writeImageDoc,
    UPLOAD_MAX_BYTES,
    invalidateProducts,
};
