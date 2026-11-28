#!/usr/bin/env node
/* Prove a signed-in shopper can read only their own orders.
   Uses a throwaway SQLite file and never touches data/krint.db. */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-orders-'));
process.env.DATABASE_PATH = path.join(dir, 'orders.db');
process.env.DATA_BACKEND = 'sqlite';
process.env.JWT_SECRET = 'order-access-test-secret';
process.env.PASSWORD_BREACH_CHECK = 'off';
process.env.EMAIL_DISABLED = 'true';
process.env.NODE_ENV = 'test';
process.env.ADMIN_EMAILS = '';

const express = require('express');
const authRoute = require('../src/routes/auth');
const ordersRoute = require('../src/routes/orders');
const adminRoute = require('../src/routes/admin');
const {
    createOrder,
    updateOrderStatus,
    db,
    backfillPlacedHistory,
    setUserAdmin,
} = require('../src/db/database');

const PASSWORD = 'Harbour-lane-48';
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
                resolve({ status: res.statusCode, json, text });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

async function signup(port, name, email) {
    const res = await request(port, 'POST', '/api/auth/signup', {
        body: { name, email, phone: '+260971110001', password: PASSWORD },
    });
    if (res.status !== 201) {
        throw new Error(`Signup failed for ${email}: ${res.status} ${JSON.stringify(res.json)}`);
    }
    return res.json;
}

function sampleItem(name) {
    return {
        id: 'everyday-polo',
        name,
        size: 'M',
        color: 'Black',
        qty: 1,
        unitPriceZmw: 650,
        lineTotalZmw: 650,
    };
}

async function main() {
    const app = express();
    app.use(express.json());
    app.use('/api', authRoute);
    app.use('/api', ordersRoute);
    app.use('/api', adminRoute);

    const server = await new Promise((resolve) => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const port = server.address().port;

    try {
        const amina = await signup(port, 'Amina Banda', 'amina.reader@example.com');
        const temba = await signup(port, 'Temba Zulu', 'temba.reader@example.com');
        const aminaOrder = createOrder({
            customerName: 'Amina Banda',
            email: 'amina.reader@example.com',
            phone: '+260971110001',
            deliveryAddress: 'Plot 4, Kabulonga, Lusaka',
            deliveryLat: -15.41,
            deliveryLng: 28.31,
            items: [sampleItem('Everyday Polo')],
            totalZmw: 650,
            userId: amina.user.id,
        });
        const tembaOrder = createOrder({
            customerName: 'Temba Zulu',
            email: 'temba.reader@example.com',
            phone: '+260971110002',
            deliveryAddress: 'House 9, Woodlands, Lusaka',
            items: [sampleItem('Temba Polo')],
            totalZmw: 650,
            userId: temba.user.id,
        });
        createOrder({
            customerName: 'Amina Banda',
            email: 'amina.reader@example.com',
            phone: '+260971110001',
            deliveryAddress: 'Plot 4, Kabulonga, Lusaka',
            items: [sampleItem('Second Polo')],
            totalZmw: 650,
            userId: amina.user.id,
        });

        const noToken = await request(port, 'GET', '/api/orders/mine');
        check('mine without a token is 401', noToken.status === 401);

        const noTokenOne = await request(port, 'GET', `/api/orders/${aminaOrder}`);
        check('single order without a token is 401', noTokenOne.status === 401);

        const stolen = await request(port, 'GET', `/api/orders/${aminaOrder}`, { token: temba.token });
        check('another user gets 404 for this order', stolen.status === 404);
        check('404 body does not include the owner email', !stolen.text.includes('amina.reader@example.com'));
        check('404 body does not include the delivery address', !stolen.text.includes('Kabulonga'));

        const stolenList = await request(port, 'GET', `/api/orders/mine?q=KT-${String(aminaOrder).padStart(4, '0')}&userId=${amina.user.id}`, {
            token: temba.token,
        });
        check('searching another order number returns an empty page', stolenList.status === 200 && stolenList.json.total === 0);
        check('a userId query cannot widen the list', !stolenList.text.includes('amina.reader@example.com'));

        const own = await request(port, 'GET', `/api/orders/${aminaOrder}`, { token: amina.token });
        check('the owner can read the order', own.status === 200);
        check('the order includes size and colour', own.json.order.items[0].size === 'M' && own.json.order.items[0].color === 'Black');
        check('the order includes the delivery pin', own.json.order.delivery_lat === -15.41);
        check('placing an order records a placed step', own.json.order.history.some((entry) => entry.status === 'placed'));
        check('the payload omits the internal notified flag', !Object.prototype.hasOwnProperty.call(own.json.order, 'notified'));

        const ownOther = await request(port, 'GET', `/api/orders/${tembaOrder}`, { token: amina.token });
        check('the owner cannot read the other account either', ownOther.status === 404);

        const list = await request(port, 'GET', '/api/orders/mine?limit=1&page=1', { token: amina.token });
        check('the list is paginated', list.status === 200 && list.json.limit === 1 && list.json.total === 2 && list.json.pages === 2);
        check('the first page is the newest order', list.json.orders.length === 1 && list.json.orders[0].id > aminaOrder);
        check('the list stays on this account', list.json.orders.every((order) => order.email === 'amina.reader@example.com'));

        const pageTwo = await request(port, 'GET', '/api/orders/mine?limit=1&page=2', { token: amina.token });
        check('page two is the older order', pageTwo.json.orders.length === 1 && pageTwo.json.orders[0].id === aminaOrder);

        setUserAdmin(amina.user.id, true);
        const patched = await request(port, 'PATCH', `/api/admin/orders/${aminaOrder}`, {
            token: amina.token,
            body: { status: 'confirmed' },
        });
        check('an admin status change is accepted', patched.status === 200);
        const after = await request(port, 'GET', `/api/orders/${aminaOrder}`, { token: amina.token });
        check('the new status is on the order', after.json.order.status === 'confirmed');
        check('the history gained a confirmed step', after.json.order.history.some((entry) => entry.status === 'confirmed'));

        const filtered = await request(port, 'GET', '/api/orders/mine?status=confirmed', { token: amina.token });
        check('status filter returns only that status', filtered.json.total === 1 && filtered.json.orders[0].id === aminaOrder);

        const legacy = db.prepare(`
            INSERT INTO orders (customer_name, email, phone, delivery_address, items_json, total_zmw, status, user_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'delivered', ?, '2026-01-02 10:00:00')
        `).run(
            'Amina Banda',
            'amina.reader@example.com',
            '+260971110001',
            'Plot 4, Kabulonga, Lusaka',
            JSON.stringify([sampleItem('Legacy Polo')]),
            650,
            amina.user.id
        );
        const legacyId = Number(legacy.lastInsertRowid);
        backfillPlacedHistory();
        backfillPlacedHistory();
        const legacyOrder = await request(port, 'GET', `/api/orders/${legacyId}`, { token: amina.token });
        const placed = legacyOrder.json.order.history.filter((entry) => entry.status === 'placed');
        check('a pre-existing order is backfilled with one placed step', legacyOrder.status === 200 && placed.length === 1);
        check('the placed step keeps the original order time', placed[0].created_at === '2026-01-02 10:00:00');
        const legacyStolen = await request(port, 'GET', `/api/orders/${legacyId}`, { token: temba.token });
        check('the backfilled order is still private', legacyStolen.status === 404);

        updateOrderStatus(legacyId, 'delivered');
        const same = await request(port, 'GET', `/api/orders/${legacyId}`, { token: amina.token });
        check('writing the same status does not duplicate history', same.json.order.history.filter((entry) => entry.status === 'delivered').length === 0);

        const bad = await request(port, 'GET', '/api/orders/0', { token: amina.token });
        check('an invalid id is 400', bad.status === 400);

        const profile = await request(port, 'PATCH', '/api/auth/me', {
            token: temba.token,
            body: { name: 'Temba Zulu', phone: '+260977000111', deliveryAddress: 'House 9, Woodlands, Lusaka' },
        });
        check('a shopper can save a delivery address', profile.status === 200 && profile.json.user.deliveryAddress.includes('Woodlands'));
        check('saving a profile does not expose the other account', !JSON.stringify(profile.json).includes('amina.reader@example.com'));
    } finally {
        await new Promise((resolve) => server.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    }

    if (failed) {
        console.error(`${failed} check(s) failed`);
        process.exit(1);
    }
    console.log('All order-access checks passed.');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
