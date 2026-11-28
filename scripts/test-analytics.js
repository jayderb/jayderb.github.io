#!/usr/bin/env node
/* Seller-desk totals. Seeds orders across months and statuses in a
   throwaway SQLite file, then checks the pure totals and the admin
   endpoints. Pending and cancelled orders must not count as revenue.
   Customer payloads must not carry password hashes. */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-analytics-'));
process.env.DATABASE_PATH = path.join(dir, 'analytics.db');
process.env.DATA_BACKEND = 'sqlite';
process.env.JWT_SECRET = 'analytics-test-secret';
process.env.PASSWORD_BREACH_CHECK = 'off';
process.env.EMAIL_DISABLED = 'true';
process.env.NODE_ENV = 'test';
process.env.ADMIN_EMAILS = '';
process.env.ADMIN_PASSWORD = 'desk-passphrase-48';
process.env.DESK_CACHE_MS = '0';

const express = require('express');
const authRoute = require('../src/routes/auth');
const adminRoute = require('../src/routes/admin');
const { computeAnalytics } = require('../src/analytics');
const {
    db,
    createUser,
    listAllOrders,
    listUsersPublic,
} = require('../src/db/database');

const FROZEN = new Date('2026-11-28T10:00:00.000Z');
const PASSWORD = 'Harbour-lane-48';
const LEAK = 'super-secret-hash-value';
let failed = 0;

function check(name, condition) {
    if (condition) {
        console.log(`ok  ${name}`);
        return;
    }
    failed += 1;
    console.error(`FAIL ${name}`);
}

function request(port, method, urlPath, { token, body } = {}) {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: urlPath,
            method,
            headers: {
                ...(payload ? {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(payload),
                } : {}),
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
        }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8');
                let json = null;
                try { json = text ? JSON.parse(text) : null; } catch (err) { json = { raw: text }; }
                resolve({ status: res.statusCode, json, text, headers: res.headers });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

function item(id, name, size, color, qty, unit, line) {
    return {
        id,
        name,
        size,
        color,
        qty,
        unitPriceZmw: unit,
        lineTotalZmw: line == null ? unit * qty : line,
    };
}

function addUser(name, email, createdAt) {
    const id = Number(createUser({
        name,
        email,
        phone: '+260971110001',
        passwordHash: LEAK,
    }));
    db.prepare(`UPDATE users SET created_at = ? WHERE id = ?`).run(createdAt, id);
    return id;
}

function addOrder({ id, userId, name, email, when, status, total, items }) {
    db.prepare(`
        INSERT INTO orders (
            id, customer_name, email, phone, items_json, total_zmw, status, created_at, user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, name, email, '+260971110001', JSON.stringify(items), total, status, when, userId);
}

function seed() {
    const chanda = addUser('Chanda Mwale', 'chanda.analytics@example.com', '2026-11-01 08:00:00');
    const luyando = addUser('Luyando Phiri', 'luyando.analytics@example.com', '2026-10-04 08:00:00');
    const temba = addUser('Temba Zulu', 'temba.analytics@example.com', '2026-11-18 08:00:00');
    const older = addUser('Older Account', 'older.analytics@example.com', '2025-03-01 08:00:00');

    addOrder({
        id: 1, userId: chanda, name: 'Chanda Mwale', email: 'chanda.analytics@example.com',
        when: '2026-11-02 10:00:00', status: 'paid', total: 1000,
        items: [item('classic-cotton-shirt', 'Classic Cotton Shirt', 'M', 'Black', 1, 1000)],
    });
    addOrder({
        id: 2, userId: luyando, name: 'Luyando Phiri', email: 'luyando.analytics@example.com',
        when: '2026-11-10 10:00:00', status: 'confirmed', total: 500,
        items: [item('everyday-polo', 'Everyday Polo', 'L', 'Cream', 2, 250)],
    });
    addOrder({
        id: 3, userId: temba, name: 'Temba Zulu', email: 'temba.analytics@example.com',
        when: '2026-11-15 10:00:00', status: 'delivered', total: 800,
        items: [item('straight-leg-trouser', 'Straight Leg Trouser', '32', 'Black', 1, 800)],
    });
    addOrder({
        id: 4, userId: chanda, name: 'Chanda Mwale', email: 'chanda.analytics@example.com',
        when: '2026-11-18 10:00:00', status: 'confirmed', total: 250,
        items: [item('leather-belt', 'Leather Belt', 'One Size', 'Brown', 1, 250)],
    });
    addOrder({
        id: 5, userId: chanda, name: 'Chanda Mwale', email: 'chanda.analytics@example.com',
        when: '2026-11-20 10:00:00', status: 'pending', total: 9000,
        items: [item('pending-ghost', 'Pending Ghost', 'S', 'Red', 1, 9000)],
    });
    addOrder({
        id: 6, userId: luyando, name: 'Luyando Phiri', email: 'luyando.analytics@example.com',
        when: '2026-11-22 10:00:00', status: 'cancelled', total: 4000,
        items: [item('cancelled-coat', 'Cancelled Coat', 'XL', 'Navy', 1, 4000)],
    });
    addOrder({
        id: 7, userId: luyando, name: 'Luyando Phiri', email: 'luyando.analytics@example.com',
        when: '2026-10-05 10:00:00', status: 'paid', total: 300,
        items: [item('october-shirt', 'October Shirt', 'M', 'Black', 1, 300)],
    });
    addOrder({
        id: 8, userId: luyando, name: 'Luyando Phiri', email: 'luyando.analytics@example.com',
        when: '2026-10-08 10:00:00', status: 'pending', total: 7000,
        items: [item('october-pending', 'October Pending', 'M', 'Grey', 1, 7000)],
    });
    addOrder({
        id: 9, userId: older, name: 'Older Account', email: 'older.analytics@example.com',
        when: '2025-03-10 10:00:00', status: 'delivered', total: 200,
        items: [item('last-year-polo', 'Last Year Polo', 'M', 'Cream', 1, 200)],
    });
    addOrder({
        id: 10, userId: chanda, name: 'Chanda Mwale', email: 'chanda.analytics@example.com',
        when: '2026-01-15 10:00:00', status: 'paid', total: 150,
        items: [item('january-shirt', 'January Shirt', 'M', 'Olive', 1, 150)],
    });

    db.prepare(`
        INSERT INTO products (
            id, name, description, price_zmw, compare_at_zmw, price_prefix,
            category, collection, fit, badge, image, colors_json, sizes_json,
            stock, availability, featured, published, archived, sort_order
        ) VALUES (?, ?, '', 900, NULL, 'K', 'shirts', '', '', NULL, '', '[]', '[]', NULL, 'unknown', 0, 1, 0, 1)
    `).run('quiet-linen', 'Quiet Linen Shirt');

    return { chanda, luyando, temba, older };
}

function snapshotInputs() {
    const { listProductRows, toStorefront } = require('../src/db/products');
    return {
        orders: listAllOrders(),
        users: listUsersPublic(),
        products: listProductRows().map(toStorefront),
        settings: { monthlyTargetZmw: 5000, yearlyTargetZmw: 20000 },
        now: FROZEN,
    };
}

async function main() {
    seed();
    const inputs = snapshotInputs();
    check('seeded ten orders', inputs.orders.length === 10);
    check('public user rows omit the password hash', inputs.users.every((user) => !Object.prototype.hasOwnProperty.call(user, 'password_hash')));

    const month = computeAnalytics({ ...inputs, range: 'month' });
    check('November revenue is 2550', month.kpis.revenueMonth.current === 2550);
    check('October comparison is 300', month.kpis.revenueMonth.previous === 300);
    check('month change is 750%', month.kpis.revenueMonth.changePct === 750);
    check('year revenue is 3000', month.kpis.revenueYear.current === 3000);
    check('last year to this date is 200', month.kpis.revenueYear.previous === 200);
    check('pending 9000 and cancelled 4000 are outside revenue', month.kpis.revenueMonth.current === 2550 && month.kpis.revenueYear.current === 3000);
    check('November has 6 orders and 4 counted', month.kpis.orders.current === 6 && month.kpis.orders.counted === 4);
    check('average order is 637.5', month.kpis.averageOrderValue.current === 637.5);
    check('two new customers this month', month.kpis.newCustomers.current === 2 && month.kpis.newCustomers.previous === 1);
    check('four customers, two by the end of the comparison', month.kpis.totalCustomers.current === 4 && month.kpis.totalCustomers.previous === 2);
    check('one of three buyers ordered twice', month.kpis.repeatRate.current === 33.3 && month.kpis.repeatRate.repeatBuyers === 1 && month.kpis.repeatRate.buyers === 3);
    check('monthly target is 51% with 2450 left and 3 days', month.targets.monthly.percent === 51 && month.targets.monthly.remaining === 2450 && month.targets.monthly.daysLeft === 3);
    check('yearly target is 15% with 34 days left', month.targets.yearly.percent === 15 && month.targets.yearly.remaining === 17000 && month.targets.yearly.daysLeft === 34);

    const status = Object.fromEntries(month.statuses.map((row) => [row.status, row.count]));
    check('status counts keep every state', status.paid === 1 && status.confirmed === 2 && status.delivered === 1 && status.pending === 1 && status.cancelled === 1);

    const names = month.topProducts.map((row) => row.name);
    check('top piece is the cotton shirt', month.topProducts[0].name === 'Classic Cotton Shirt' && month.topProducts[0].revenue === 1000 && month.topProducts[0].units === 1);
    check('pending and cancelled pieces are not ranked', !names.includes('Pending Ghost') && !names.includes('Cancelled Coat'));
    const black = month.byColour.find((row) => row.name === 'Black');
    check('black sold 2 units and 1800', black && black.units === 2 && black.revenue === 1800);
    check('the newest order is the cancelled one', month.recentOrders[0].id === 6 && month.recentOrders[0].countsAsRevenue === false);
    check('the linen shirt is unsold', month.quietProducts.some((row) => row.id === 'quiet-linen' && row.reason === 'unsold'));
    const nov2 = month.series.find((point) => point.key === '2026-11-02');
    check('2 November shows the paid shirt', nov2 && nov2.revenue === 1000);

    const year = computeAnalytics({ ...inputs, range: 'year' });
    const january = year.series.find((point) => point.key === '2026-01');
    check('the year chart is monthly and keeps January', year.range.bucket === 'month' && january && january.revenue === 150);

    const custom = computeAnalytics({ ...inputs, range: 'custom', from: '2026-11-01', to: '2026-11-15' });
    const customRevenue = custom.series.reduce((sum, point) => sum + point.revenue, 0);
    check('1–15 November revenue is 2300', customRevenue === 2300 && custom.kpis.orders.counted === 3);
    check('that window averages 766.67', custom.kpis.averageOrderValue.current === 766.67);

    const last30 = computeAnalytics({ ...inputs, range: '30d' });
    check('the trailing 30 days are the November sales', last30.kpis.revenueMonth.current === 2550 && last30.series.reduce((sum, point) => sum + point.revenue, 0) === 2550);

    const app = express();
    app.use(express.json());
    app.use('/api', authRoute);
    app.use('/api', adminRoute);
    const server = await new Promise((resolve) => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const port = server.address().port;

    try {
        const open = await request(port, 'GET', '/api/admin/analytics');
        check('analytics without a token is 401', open.status === 401);
        check('a refusal is not cached', /no-store/.test(open.headers['cache-control'] || ''));

        const shopper = await request(port, 'POST', '/api/auth/signup', {
            body: { name: 'Shopper', email: 'shopper.analytics@example.com', phone: '+260971110009', password: PASSWORD },
        });
        check('a shopper can sign up', shopper.status === 201 && shopper.json.token);
        const forbidden = await request(port, 'GET', '/api/admin/analytics', { token: shopper.json.token });
        check('a customer token is 403', forbidden.status === 403);

        const customersOpen = await request(port, 'GET', '/api/admin/customers');
        check('customers without a token is 401', customersOpen.status === 401);

        const login = await request(port, 'POST', '/api/admin/login', {
            body: { password: 'desk-passphrase-48' },
        });
        check('the seller passphrase can sign in', login.status === 200 && login.json.token);
        const token = login.json.token;

        const badRange = await request(port, 'GET', '/api/admin/analytics?range=week', { token });
        check('an unknown range is 400', badRange.status === 400);
        const badCustom = await request(port, 'GET', '/api/admin/analytics?range=custom&from=november', { token });
        check('a custom range needs real dates', badCustom.status === 400);

        const report = await request(port, 'GET', '/api/admin/analytics?range=month', { token });
        const live = computeAnalytics({
            ...snapshotInputs(),
            settings: { monthlyTargetZmw: null, yearlyTargetZmw: null },
            range: 'month',
            now: new Date(),
        });
        check('the endpoint is 200 and matches the computation', report.status === 200 && report.json.kpis.revenueMonth.current === live.kpis.revenueMonth.current);
        check('the endpoint states the revenue rule', report.json.revenueRule && /pending/i.test(report.json.revenueRule) && /cancelled/i.test(report.json.revenueRule));
        check('analytics is not cached', /no-store/.test(report.headers['cache-control'] || ''));
        check('analytics does not leak the password hash', !report.text.includes(LEAK) && !report.text.includes('password_hash'));

        const people = await request(port, 'GET', '/api/admin/customers', { token });
        const chanda = (people.json.customers || []).find((row) => row.email === 'chanda.analytics@example.com');
        check('customers list Chanda at 1400 spent', people.status === 200 && chanda && chanda.totalSpentZmw === 1400 && chanda.orderCount === 4);
        check('customers omit hashes and tokens', !people.text.includes(LEAK) && !people.text.includes('password_hash') && !people.text.includes('"token"'));
        check('customers are not cached', /no-store/.test(people.headers['cache-control'] || ''));
        const found = await request(port, 'GET', '/api/admin/customers?q=luyando', { token });
        check('customer search matches the email', found.json.customers.length === 1 && found.json.customers[0].totalSpentZmw === 800);

        const saved = await request(port, 'PUT', '/api/admin/settings', {
            token,
            body: { monthlyTargetZmw: 5000, yearlyTargetZmw: 20000 },
        });
        check('a target can be saved', saved.status === 200 && saved.json.monthlyTargetZmw === 5000 && saved.json.yearlyTargetZmw === 20000);
        check('settings are not cached', /no-store/.test(saved.headers['cache-control'] || ''));
        const withTarget = await request(port, 'GET', '/api/admin/analytics?range=year', { token });
        check('the saved target is on the year report', withTarget.json.targets.yearly.target === 20000 && withTarget.json.targets.monthly.target === 5000);

        const badTarget = await request(port, 'PUT', '/api/admin/settings', {
            token,
            body: { monthlyTargetZmw: -5 },
        });
        check('a negative target is rejected', badTarget.status === 400);
        const cleared = await request(port, 'PUT', '/api/admin/settings', {
            token,
            body: { monthlyTargetZmw: '', yearlyTargetZmw: null },
        });
        check('an empty target clears it', cleared.status === 200 && cleared.json.monthlyTargetZmw === null && cleared.json.yearlyTargetZmw === null);

        process.env.DESK_CACHE_MS = '60000';
        const cached = await request(port, 'GET', '/api/admin/analytics?range=month', { token });
        const stamp = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const sqlNow = `${stamp.getUTCFullYear()}-${pad(stamp.getUTCMonth() + 1)}-${pad(stamp.getUTCDate())} ${pad(stamp.getUTCHours())}:${pad(stamp.getUTCMinutes())}:${pad(stamp.getUTCSeconds())}`;
        db.prepare(`UPDATE orders SET status = 'paid', created_at = ? WHERE id = 5`).run(sqlNow);
        const still = await request(port, 'GET', '/api/admin/analytics?range=month', { token });
        check('a second read can be served from memory', still.json.kpis.revenueMonth.current === cached.json.kpis.revenueMonth.current);
        const patched = await request(port, 'PATCH', '/api/admin/orders/5', { token, body: { status: 'paid' } });
        const fresh = await request(port, 'GET', '/api/admin/analytics?range=month', { token });
        check('changing a status drops the cache', patched.status === 200 && fresh.json.kpis.revenueMonth.current === cached.json.kpis.revenueMonth.current + 9000);
    } finally {
        await new Promise((resolve) => server.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    }

    if (failed) {
        console.error(`${failed} check(s) failed`);
        process.exit(1);
    }
    console.log('All analytics checks passed.');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
