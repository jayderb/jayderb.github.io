#!/usr/bin/env node
/* Full Firestore flow against the emulator.
   firebase emulators:exec sets FIRESTORE_EMULATOR_HOST before this runs.
   Proves signup, login, admin promote, image upload, an order, its
   history, the receipt payload, a restart, and an idempotent SQLite copy. */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.error('FIRESTORE_EMULATOR_HOST is not set. Run npm run test:firestore.');
    process.exit(1);
}

const repo = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-fs-'));
const sqlitePath = path.join(tmp, 'source.db');
const uploadDir = path.join(repo, 'data', 'uploads');
const smallName = `mig-small-${process.pid}.webp`;
const bigName = `mig-big-${process.pid}.webp`;
const smallBytes = Buffer.from('RIFF-small-webp-test');
const bigBytes = Buffer.alloc(600 * 1024, 7);

process.env.DATABASE_PATH = sqlitePath;
process.env.DATA_BACKEND = 'firestore';
process.env.FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'krinttufwale-001';
process.env.JWT_SECRET = 'firestore-flow-test-secret';
process.env.PASSWORD_BREACH_CHECK = 'off';
process.env.EMAIL_DISABLED = 'true';

const PASSWORD = 'Harbour-lane-48';
const PORT = 4173;
let failed = 0;
let server = null;

function check(name, condition) {
    if (condition) {
        console.log(`ok  ${name}`);
        return;
    }
    failed += 1;
    console.error(`FAIL ${name}`);
}

function request(method, urlPath, { token, body, headers } = {}) {
    return new Promise((resolve, reject) => {
        const payload = body == null ? null : (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)));
        const req = http.request({
            hostname: '127.0.0.1',
            port: PORT,
            path: urlPath,
            method,
            headers: {
                ...(payload && !Buffer.isBuffer(body) ? {
                    'Content-Type': 'application/json',
                    'Content-Length': payload.length,
                } : {}),
                ...(payload && Buffer.isBuffer(body) ? { 'Content-Length': payload.length } : {}),
                ...(headers || {}),
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
        }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
                const buffer = Buffer.concat(chunks);
                const text = buffer.toString('utf8');
                let json = null;
                try { json = text ? JSON.parse(text) : null; } catch (err) { json = null; }
                resolve({ status: res.statusCode, json, text, buffer, headers: res.headers });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

function startApi() {
    const child = spawn(process.execPath, ['src/index.js'], {
        cwd: repo,
        env: {
            ...process.env,
            PORT: String(PORT),
            DATA_BACKEND: 'firestore',
            JWT_SECRET: 'firestore-flow-test-secret',
            PASSWORD_BREACH_CHECK: 'off',
            EMAIL_DISABLED: 'true',
            ADMIN_EMAILS: 'seller.flow@example.com',
            ADMIN_PASSWORD: 'desk-passphrase-48',
            NODE_ENV: 'test',
            FIREBASE_PROJECT_ID: 'krinttufwale-001',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (chunk) => process.stdout.write(chunk));
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    return child;
}

async function stopApi(child) {
    if (!child || child.exitCode != null || child.killed) return;
    child.kill('SIGTERM');
    await new Promise((resolve) => {
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            resolve();
        }, 4000);
        child.on('exit', () => {
            clearTimeout(timer);
            resolve();
        });
    });
}

async function waitForHealth() {
    for (let i = 0; i < 50; i += 1) {
        try {
            const res = await request('GET', '/health');
            if (res.status === 200) return;
        } catch (err) {
            // the process is still booting
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error('API did not become healthy');
}

function multipart(filename, type, buffer) {
    const boundary = '----ktFirestoreBoundary';
    const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    return {
        body: Buffer.concat([head, buffer, tail]),
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    };
}

async function signup(name, email) {
    const res = await request('POST', '/api/auth/signup', {
        body: { name, email, phone: '+260971110001', password: PASSWORD },
    });
    return res;
}

async function wipe() {
    const firestore = require('../src/db/firestore-store').openFirestore();
    const names = [
        'users', 'user_emails', 'orders', 'order_status_history', 'notifications', 'settings',
        'products', 'contact_messages', 'password_resets', 'images',
    ];
    for (const name of names) {
        const snap = await firestore.collection(name).get();
        for (const doc of snap.docs) {
            const nested = await doc.ref.listCollections();
            for (const sub of nested) {
                const children = await sub.get();
                const batch = firestore.batch();
                children.docs.forEach((child) => batch.delete(child.ref));
                if (!children.empty) await batch.commit();
            }
            await doc.ref.delete();
        }
    }
    await firestore.collection('meta').doc('counters').delete().catch(() => {});
    await firestore.collection('meta').doc('backfill').delete().catch(() => {});
    await firestore.collection('meta').doc('desk').delete().catch(() => {});
    require('../src/db/firestore-store').invalidateProducts();
}

async function seedSqliteAndMigrate() {
    fs.mkdirSync(uploadDir, { recursive: true });
    fs.writeFileSync(path.join(uploadDir, smallName), smallBytes);
    fs.writeFileSync(path.join(uploadDir, bigName), bigBytes);

    const bcrypt = require('bcryptjs');
    const sqlite = require('../src/db/sqlite');
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const userId = sqlite.createUser({
        name: 'Migrated Shopper',
        email: 'migrated.user@example.com',
        phone: '+260971110009',
        passwordHash,
    });
    sqlite.insertMessage({
        name: 'Migrated Shopper',
        email: 'migrated.user@example.com',
        subject: 'Hello',
        message: 'Copied from SQLite.',
    });
    const orderId = sqlite.createOrder({
        customerName: 'Migrated Shopper',
        email: 'migrated.user@example.com',
        phone: '+260971110009',
        deliveryAddress: 'Plot 2, Roma, Lusaka',
        items: [{
            id: 'everyday-polo',
            name: 'Everyday Polo',
            size: 'M',
            color: 'Black',
            qty: 1,
            unitPriceZmw: 650,
            lineTotalZmw: 650,
        }],
        totalZmw: 650,
        userId,
    });
    sqlite.db.prepare(`
        INSERT INTO products (
            id, name, description, price_zmw, compare_at_zmw, price_prefix,
            category, collection, fit, badge, image, colors_json, sizes_json,
            stock, availability, featured, published, archived, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        'migrated-cap',
        'Migrated Cap',
        'Copied with its photograph.',
        300,
        null,
        '',
        'accessories',
        '',
        '',
        null,
        `/api/media/${smallName}`,
        JSON.stringify([{ name: 'Black', hex: '#111111', images: [`/api/media/${smallName}`] }]),
        JSON.stringify(['One Size']),
        null,
        'in_stock',
        0,
        1,
        0,
        9
    );

    const { migrate } = require('../src/db/migrate');
    const first = await migrate({ uploadDir });
    const second = await migrate({ uploadDir });
    check('migration copies the sqlite rows', first.users === 1 && first.orders === 1 && first.products === 1 && first.messages === 1);
    check('migration is idempotent', first.users === second.users && first.orders === second.orders && first.images === second.images && first.images >= 2);

    const store = require('../src/db/firestore-store');
    const copied = await store.getUserByEmail('migrated.user@example.com');
    check('migrated password still matches', copied && await bcrypt.compare(PASSWORD, copied.password_hash));
    const history = await store.getOrderHistoryMap([orderId]);
    check('migrated order kept its placed step', (history[orderId] || []).some((entry) => entry.status === 'placed'));
    const product = await store.productApi.getProductRow('migrated-cap');
    check('product image URL points at the API', product && product.image.startsWith('/api/images/'));
    const imageId = product.image.split('/').pop();
    const image = await store.getImage(imageId);
    check('small upload bytes round-trip', image && image.buffer.equals(smallBytes));
    const bigId = `m${crypto.createHash('sha256').update(bigBytes).digest('hex').slice(0, 20)}`;
    const big = await store.getImage(bigId);
    check('large upload is stored in chunks and reassembled', big && big.buffer.equals(bigBytes));

    let duplicate = false;
    try {
        await store.createUser({
            name: 'Migrated Shopper',
            email: 'migrated.user@example.com',
            phone: null,
            passwordHash,
        });
    } catch (err) {
        duplicate = /UNIQUE constraint/i.test(err.message || '') || String(err.code || '').includes('SQLITE_CONSTRAINT');
    }
    check('a second account with the same email is rejected', duplicate);

    const tokenHash = crypto.createHash('sha256').update('reset-token').digest('hex');
    await store.createPasswordReset(copied.id, tokenHash, 60);
    const reset = await store.getValidPasswordReset(tokenHash);
    check('a password reset can be stored and read', reset && reset.user_id === copied.id);
    await store.completePasswordReset(copied.id, copied.password_hash);
    const burned = await store.getValidPasswordReset(tokenHash);
    check('a used reset link cannot be reused', !burned);

    await wipe();
}

async function main() {
    await seedSqliteAndMigrate();

    server = startApi();
    await waitForHealth();

    const seller = await signup('Ada Banda', 'seller.flow@example.com');
    check('signup works', seller.status === 201 && seller.json.token);
    check('a new account is not admin yet', seller.json.user && seller.json.user.isAdmin === false);

    await stopApi(server);
    server = startApi();
    await waitForHealth();

    const promoted = await request('POST', '/api/auth/login', {
        body: { email: 'seller.flow@example.com', password: PASSWORD },
    });
    check('login works after a restart', promoted.status === 200 && promoted.json.token);
    check('ADMIN_EMAILS promoted the existing account', promoted.json.user && promoted.json.user.isAdmin === true);
    const adminToken = promoted.json.token;

    const passphrase = await request('POST', '/api/admin/login', {
        body: { password: 'desk-passphrase-48' },
    });
    check('ADMIN_PASSWORD still opens the desk', passphrase.status === 200 && passphrase.json.token);

    const photo = multipart('desk.webp', 'image/webp', Buffer.from('webp-bytes-from-the-desk'));
    const uploaded = await request('POST', '/api/admin/uploads', {
        token: adminToken,
        body: photo.body,
        headers: photo.headers,
    });
    check('admin can upload an image', uploaded.status === 201 && typeof uploaded.json.url === 'string' && uploaded.json.url.startsWith('/api/images/'));

    const tooBig = multipart('huge.webp', 'image/webp', Buffer.alloc(301 * 1024, 1));
    const rejected = await request('POST', '/api/admin/uploads', {
        token: adminToken,
        body: tooBig.body,
        headers: tooBig.headers,
    });
    check('an upload over 300 KB is rejected', rejected.status === 400);

    const imageUrl = uploaded.json.url;
    const created = await request('POST', '/api/admin/products', {
        token: adminToken,
        body: {
            name: 'Flow Shirt',
            slug: 'flow-shirt',
            description: 'Made while checking persistence.',
            price: 900,
            category: 'shirts',
            availability: 'in_stock',
            order: 40,
            sizes: ['M'],
            variants: [{ name: 'Black', hex: '#111111', images: [imageUrl] }],
            image: imageUrl,
            published: true,
        },
    });
    check('admin can publish a piece with that image', created.status === 201 && created.json.product && created.json.product.image === imageUrl);

    const catalogue = await request('GET', '/api/products');
    check('the shop can read the new piece', catalogue.status === 200 && catalogue.json.products.some((item) => item.id === 'flow-shirt'));

    const imagePath = imageUrl.replace(/^\/api/, '/api');
    const fetched = await request('GET', imagePath);
    check('the image is served with a long cache and an ETag', fetched.status === 200
        && fetched.buffer.equals(Buffer.from('webp-bytes-from-the-desk'))
        && /immutable/.test(fetched.headers['cache-control'] || '')
        && fetched.headers.etag);
    const cached = await request('GET', imagePath, { headers: { 'If-None-Match': fetched.headers.etag } });
    check('a matching ETag returns 304', cached.status === 304);
    const missing = await request('GET', '/api/images/not-a-real-image-id');
    check('a missing image is a short-cached 404', missing.status === 404 && /max-age=60/.test(missing.headers['cache-control'] || ''));

    const buyer = await signup('Chipo Phiri', 'chipo.buyer@example.com');
    check('a shopper can sign up', buyer.status === 201);
    const ordered = await request('POST', '/api/orders', {
        token: buyer.json.token,
        body: {
            phone: '+260971110001',
            deliveryAddress: 'Plot 4, Kabulonga, Lusaka',
            deliveryLat: -15.41,
            deliveryLng: 28.31,
            items: [{ id: 'everyday-polo', qty: 1, size: 'M', color: 'Black' }],
        },
    });
    check('the shopper can place an order', ordered.status === 201 && ordered.json.orderId);
    const orderId = ordered.json.orderId;

    const changed = await request('PATCH', `/api/admin/orders/${orderId}`, {
        token: adminToken,
        body: { status: 'confirmed' },
    });
    check('admin can change the order status', changed.status === 200);

    const receipt = await request('GET', `/api/orders/${orderId}`, { token: buyer.json.token });
    check('the owner can read the order', receipt.status === 200 && receipt.json.order);
    const order = receipt.json.order || {};
    check('the receipt has the total, lines and number', order.total_zmw === 650 && order.items && order.items.length === 1 && /^KT-\d+$/.test(order.number || ''));
    check('history records placed and confirmed', (order.history || []).some((entry) => entry.status === 'placed') && (order.history || []).some((entry) => entry.status === 'confirmed'));

    const analyticsOpen = await request('GET', '/api/admin/analytics');
    check('analytics without a token is 401', analyticsOpen.status === 401 && /no-store/.test(analyticsOpen.headers['cache-control'] || ''));
    const customersBlocked = await request('GET', '/api/admin/customers', { token: buyer.json.token });
    check('a shopper cannot read the customer list', customersBlocked.status === 403);

    const analytics = await request('GET', '/api/admin/analytics?range=month', { token: adminToken });
    check('the confirmed order counts as revenue', analytics.status === 200 && analytics.json.kpis.revenueMonth.current === 650);
    check('analytics is not stored by the browser', /no-store/.test(analytics.headers['cache-control'] || ''));
    check('analytics does not include a password hash', !analytics.text.includes('password_hash'));

    const customers = await request('GET', '/api/admin/customers', { token: adminToken });
    const chipo = (customers.json.customers || []).find((row) => row.email === 'chipo.buyer@example.com');
    check('the buyer is listed with 650 spent', customers.status === 200 && chipo && chipo.totalSpentZmw === 650 && chipo.orderCount === 1);
    check('customers omit password hashes', !customers.text.includes('password_hash') && !customers.text.includes('passwordHash'));
    check('customers are not stored by the browser', /no-store/.test(customers.headers['cache-control'] || ''));

    const target = await request('PUT', '/api/admin/settings', {
        token: adminToken,
        body: { monthlyTargetZmw: 10000, yearlyTargetZmw: 50000 },
    });
    check('a revenue target can be saved', target.status === 200 && target.json.monthlyTargetZmw === 10000 && /no-store/.test(target.headers['cache-control'] || ''));
    const targeted = await request('GET', '/api/admin/analytics?range=month', { token: adminToken });
    check('the target leaves 9350 to go', targeted.json.targets.monthly.target === 10000 && targeted.json.targets.monthly.remaining === 9350);

    const buyerToken = buyer.json.token;
    await stopApi(server);
    server = startApi();
    await waitForHealth();

    const again = await request('GET', `/api/orders/${orderId}`, { token: buyerToken });
    check('the order is still there after an API restart', again.status === 200 && again.json.order && again.json.order.status === 'confirmed');
    const imageAgain = await request('GET', imagePath);
    check('the image is still there after an API restart', imageAgain.status === 200 && imageAgain.buffer.equals(Buffer.from('webp-bytes-from-the-desk')));
    const signedIn = await request('POST', '/api/auth/login', {
        body: { email: 'chipo.buyer@example.com', password: PASSWORD },
    });
    check('the shopper can sign in after a restart', signedIn.status === 200 && signedIn.json.user && signedIn.json.user.email === 'chipo.buyer@example.com');
    const stillAdmin = await request('GET', '/api/auth/me', { token: adminToken });
    check('the promoted admin is still an admin', stillAdmin.status === 200 && stillAdmin.json.user && stillAdmin.json.user.isAdmin === true);

    const buyerTokenNow = signedIn.json.token;
    const blockedPaid = await request('PATCH', `/api/admin/orders/${orderId}`, {
        token: buyerTokenNow,
        body: { status: 'paid' },
    });
    check('a customer cannot set paid', blockedPaid.status === 403);
    const waiting = await request('PATCH', `/api/admin/orders/${orderId}`, {
        token: adminToken,
        body: { status: 'awaiting_payment' },
    });
    check('admin can set awaiting payment', waiting.status === 200 && waiting.json.status === 'awaiting_payment');
    const notes = await request('GET', '/api/notifications', { token: buyerTokenNow });
    const paymentNote = ((notes.json && notes.json.notifications) || []).find((item) => item.type === 'payment_request' && item.order_id === orderId);
    check('awaiting payment notifies only that shopper', notes.status === 200 && paymentNote && paymentNote.highlight === true);
    const intruder = await signup('Miso Banda', 'miso.reader@example.com');
    const intruderNotes = await request('GET', '/api/notifications', { token: intruder.json.token });
    const leaked = ((intruderNotes.json && intruderNotes.json.notifications) || []).some((item) => item.order_id === orderId);
    check('another account cannot list the notice', intruderNotes.status === 200 && !leaked);
    const stolenRead = await request('POST', `/api/notifications/${paymentNote ? paymentNote.id : 0}/read`, { token: intruder.json.token });
    check('another account cannot mark the notice read', stolenRead.status === 404);
    const flagged = await request('POST', `/api/orders/${orderId}/payment`, {
        token: buyerTokenNow,
        body: { reference: 'MM9TEST', note: 'Sent', status: 'paid' },
    });
    check('I\'ve paid leaves the order awaiting payment', flagged.status === 200 && flagged.json.order.status === 'awaiting_payment' && flagged.json.order.payment.submitted === true);
    const customerApprove = await request('POST', `/api/admin/orders/${orderId}/approve-payment`, { token: buyerTokenNow });
    check('a customer cannot approve payment', customerApprove.status === 403);
    const approved = await request('POST', `/api/admin/orders/${orderId}/approve-payment`, { token: adminToken });
    check('admin approval sets paid', approved.status === 200 && approved.json.status === 'paid');
    const after = await request('GET', `/api/orders/${orderId}`, { token: buyerTokenNow });
    const history = after.json.order.history || [];
    check('paid is in the history after approval', after.json.order.status === 'paid' && history.some((entry) => entry.status === 'paid') && history.some((entry) => entry.status === 'awaiting_payment'));
    const desk = await request('GET', '/api/admin/orders', { token: adminToken });
    check('revenue excludes confirmed and awaiting payment', desk.json.revenue_statuses && desk.json.revenue_statuses.indexOf('paid') !== -1 && desk.json.revenue_statuses.indexOf('confirmed') === -1 && desk.json.revenue_statuses.indexOf('awaiting_payment') === -1);
    const saved = await request('PUT', '/api/admin/settings/payment', {
        token: adminToken,
        body: { name: 'KT Clothing', number: '0977000111', network: 'Airtel' },
    });
    const shown = await request('GET', '/api/payment-settings', { token: buyerTokenNow });
    check('payment instructions round-trip through Firestore', saved.status === 200 && shown.json.instructions && shown.json.instructions.number === '0977000111');
}

main().catch((err) => {
    console.error(err);
    failed += 1;
}).finally(async () => {
    await stopApi(server);
    for (const name of [smallName, bigName]) {
        fs.rmSync(path.join(uploadDir, name), { force: true });
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    if (failed) {
        console.error(`${failed} check(s) failed`);
        process.exit(1);
    }
    console.log('All Firestore flow checks passed.');
});
