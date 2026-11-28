#!/usr/bin/env node
/* Local demo orders for the profile page.
   Replaces orders for two example accounts in the dev database.
   Password for both (local only): Harbour-lane-48

     node scripts/seed-orders.js
*/

require('dotenv').config();
// This script writes SQL. It always uses the local SQLite file.
process.env.DATA_BACKEND = 'sqlite';
process.env.PASSWORD_BREACH_CHECK = process.env.PASSWORD_BREACH_CHECK || 'off';

const bcrypt = require('bcryptjs');
const {
    db,
    createUser,
    getUserByEmail,
    updateUserProfile,
    createOrder,
    updateOrderStatus,
    setUserAdmin,
    createNotification,
} = require('../src/db/database');
const { noticeForStatus } = require('../src/order-flow');

const PASSWORD = 'Harbour-lane-48';

const SHOPPERS = [
    {
        name: 'Chanda Mwale',
        email: 'chanda.orders@example.com',
        phone: '+260971112233',
        deliveryAddress: 'Plot 14 Ibex Hill, Lusaka',
    },
    {
        name: 'Luyando Phiri',
        email: 'luyando.empty@example.com',
        phone: '+260971100200',
        deliveryAddress: '',
    },
];

function line(id, name, size, color, qty, unit) {
    return {
        id,
        name,
        size,
        color,
        qty,
        unitPriceZmw: unit,
        lineTotalZmw: unit * qty,
    };
}

const CHANDA_ORDERS = [
    {
        placedAt: '2026-09-02 09:15:00',
        address: 'Plot 14 Ibex Hill, Lusaka',
        items: [line('classic-cotton-shirt', 'Classic Cotton Shirt', 'M', 'Cream', 1, 1100)],
        steps: [
            { status: 'confirmed', at: '2026-09-03 11:00:00' },
            { status: 'paid', at: '2026-09-04 16:20:00' },
            { status: 'delivered', at: '2026-09-12 13:40:00' },
        ],
    },
    {
        placedAt: '2026-10-18 10:05:00',
        address: 'Plot 14 Ibex Hill, Lusaka',
        items: [line('everyday-polo', 'Everyday Polo', 'L', 'Black', 1, 650)],
        steps: [
            { status: 'confirmed', at: '2026-10-19 09:30:00' },
            { status: 'cancelled', at: '2026-10-21 15:10:00' },
        ],
    },
    {
        placedAt: '2026-11-08 08:40:00',
        address: 'Plot 14 Ibex Hill, Lusaka',
        lat: -15.4167,
        lng: 28.2833,
        items: [
            line('structured-jacket', 'Structured Jacket', 'M', 'Black', 1, 1850),
            line('leather-belt', 'Leather Belt', 'One Size', 'Brown', 1, 480),
            line('linen-camp-shirt', 'Linen Camp Shirt', 'M', 'Cream', 1, 900),
        ],
        steps: [
            { status: 'confirmed', at: '2026-11-09 12:15:00' },
            { status: 'paid', at: '2026-11-10 18:05:00' },
        ],
    },
    {
        placedAt: '2026-11-20 17:25:00',
        address: 'Plot 14 Ibex Hill, Lusaka',
        items: [line('straight-leg-trouser', 'Straight Leg Trouser', 'L', 'Black', 1, 980)],
        steps: [
            { status: 'confirmed', at: '2026-11-21 09:50:00' },
        ],
    },
    {
        placedAt: '2026-11-27 14:30:00',
        address: 'Plot 14 Ibex Hill, Lusaka',
        items: [
            line('cotton-overshirt', 'Cotton Overshirt', 'M', 'Green', 1, 1250),
            line('fine-knit-polo', 'Fine Knit Polo', 'M', 'Cream', 1, 850),
        ],
        steps: [],
    },
    {
        placedAt: '2026-11-28 08:10:00',
        address: 'Plot 14 Ibex Hill, Lusaka',
        items: [line('fine-knit-polo', 'Fine Knit Polo', 'M', 'Black', 1, 850)],
        steps: [
            { status: 'confirmed', at: '2026-11-28 08:40:00' },
            { status: 'awaiting_payment', at: '2026-11-28 09:05:00' },
        ],
        payment: {
            reference: 'MP260128.0905.K7',
            note: 'Sent from my phone',
            at: '2026-11-28 09:20:00',
        },
        notices: ['confirmed', 'awaiting_payment'],
    },
    {
        placedAt: '2026-11-28 11:15:00',
        address: 'Plot 14 Ibex Hill, Lusaka',
        items: [line('everyday-polo', 'Everyday Polo', 'M', 'Black', 1, 650)],
        steps: [
            { status: 'confirmed', at: '2026-11-28 11:40:00' },
            { status: 'awaiting_payment', at: '2026-11-28 12:00:00' },
        ],
        notices: ['awaiting_payment'],
    },
];

async function upsertShopper(shopper, passwordHash) {
    let row = getUserByEmail(shopper.email);
    if (!row) {
        const id = createUser({
            name: shopper.name,
            email: shopper.email,
            phone: shopper.phone,
            passwordHash,
        });
        row = getUserByEmail(shopper.email);
        if (!row) row = { id };
    } else {
        db.prepare(`UPDATE users SET name = ?, phone = ?, password_hash = ? WHERE id = ?`)
            .run(shopper.name, shopper.phone, passwordHash, row.id);
    }
    updateUserProfile(row.id, {
        name: shopper.name,
        phone: shopper.phone,
        deliveryAddress: shopper.deliveryAddress,
    });
    return row.id;
}

function clearOrders(userId) {
    const ids = db.prepare(`SELECT id FROM orders WHERE user_id = ?`).all(userId).map((row) => row.id);
    if (!ids.length) return;
    const marks = ids.map(() => '?').join(', ');
    db.prepare(`DELETE FROM order_status_history WHERE order_id IN (${marks})`).run(...ids);
    db.prepare(`DELETE FROM notifications WHERE user_id = ? OR order_id IN (${marks})`).run(userId, ...ids);
    db.prepare(`UPDATE users SET unread_notifications = 0 WHERE id = ?`).run(userId);
    db.prepare(`DELETE FROM orders WHERE user_id = ?`).run(userId);
}

function place(user, spec) {
    const total = spec.items.reduce((sum, item) => sum + item.lineTotalZmw, 0);
    const id = createOrder({
        customerName: user.name,
        email: user.email,
        phone: user.phone,
        deliveryAddress: spec.address,
        deliveryLat: spec.lat,
        deliveryLng: spec.lng,
        items: spec.items,
        totalZmw: total,
        userId: user.id,
    });
    spec.steps.forEach((step) => updateOrderStatus(id, step.status));
    db.prepare(`UPDATE orders SET created_at = ? WHERE id = ?`).run(spec.placedAt, id);
    db.prepare(`UPDATE order_status_history SET created_at = ? WHERE order_id = ? AND status = 'placed'`)
        .run(spec.placedAt, id);
    spec.steps.forEach((step) => {
        db.prepare(`UPDATE order_status_history SET created_at = ? WHERE order_id = ? AND status = ?`)
            .run(step.at, id, step.status);
    });
    if (spec.payment) {
        db.prepare(`
            UPDATE orders
            SET payment_submitted = 1,
                payment_reference = ?,
                payment_note = ?,
                payment_submitted_at = ?
            WHERE id = ?
        `).run(spec.payment.reference, spec.payment.note || null, spec.payment.at, id);
    }
    (spec.notices || []).forEach((status) => {
        const notice = noticeForStatus({ id, total_zmw: total, user_id: user.id }, status);
        if (!notice) return;
        createNotification({
            userId: user.id,
            orderId: id,
            type: notice.type,
            title: notice.title,
            body: notice.body,
            href: `/order.html?id=${id}`,
            highlight: notice.highlight,
        });
    });
    return id;
}

async function main() {
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const chanda = SHOPPERS[0];
    const empty = SHOPPERS[1];
    const chandaId = await upsertShopper(chanda, passwordHash);
    const emptyId = await upsertShopper(empty, passwordHash);
    clearOrders(chandaId);
    clearOrders(emptyId);

    const ids = CHANDA_ORDERS.map((spec) => place({ ...chanda, id: chandaId }, spec));
    const sellerId = await upsertShopper({
        name: 'Seller Desk',
        email: 'seller.demo@example.com',
        phone: '',
        deliveryAddress: '',
    }, passwordHash);
    setUserAdmin(sellerId, true);
    console.log(`Seeded ${ids.length} orders for ${chanda.email} (KT-${String(ids[0]).padStart(4, '0')} is delivered).`);
    console.log('The newest order is awaiting payment. The one before it has a payment reference for the seller to approve.');
    console.log(`${empty.email} has no orders, for the empty state.`);
    console.log('seller.demo@example.com is an admin on this database.');
    console.log('Local password for these accounts: Harbour-lane-48');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
