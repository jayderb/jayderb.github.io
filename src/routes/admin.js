const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { signAdminToken } = require('../auth');
const { requireAdmin } = require('../middleware/requireAdmin');
const { listOrders, getOrder, getAppSetting, setAppSetting, rejectOrderPayment } = require('../db/database');
const { changeOrderStatus, notifyRejection } = require('../order-notices');
const {
    ORDER_STATUSES,
    REVENUE_STATUSES,
    revenueZmw,
    cleanPaymentSettings,
    paymentSettingsError,
    paymentPayload,
} = require('../order-flow');
const { listOrders, updateOrderStatus, getDeskSettings, saveDeskSettings } = require('../db/database');
const { route } = require('../http');
const { loadDeskSnapshot, invalidateDeskCache } = require('../desk-snapshot');
const { computeAnalytics, summarizeCustomers, REVENUE_RULE } = require('../analytics');

const router = express.Router();

const STATUSES = ORDER_STATUSES;
const STATUSES = ['pending', 'confirmed', 'paid', 'delivered', 'cancelled'];
const RANGES = ['month', 'year', '30d', 'custom'];
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

// Only failed attempts count, so signing in normally never burns your allowance
const adminLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
    standardHeaders: true,
    legacyHeaders: false,
});

// Hash both sides first so timingSafeEqual gets equal-length buffers
function passwordMatches(candidate) {
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected) return false;
    const a = crypto.createHash('sha256').update(String(candidate || '')).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(a, b);
}

function readTarget(value) {
    if (value == null || value === '') return { ok: true, value: null };
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 1000000000) return { ok: false };
    return { ok: true, value: n };
}

function settingsPayload(row) {
    return {
        monthlyTargetZmw: row.monthly_target_zmw == null ? null : Number(row.monthly_target_zmw),
        yearlyTargetZmw: row.yearly_target_zmw == null ? null : Number(row.yearly_target_zmw),
        updatedAt: row.updated_at || null,
    };
}

// This data is personal information: never let a browser or proxy cache it
router.use('/admin', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});

router.get('/admin/session', requireAdmin, route(async (req, res) => {
    res.json({ ok: true, email: req.admin && req.admin.email ? req.admin.email : '' });
}));

router.post('/admin/login', adminLoginLimiter, route(async (req, res) => {
    if (!process.env.ADMIN_PASSWORD) {
        return res.status(404).json({ error: 'Not found.' });   // stays off until configured
    }
    if (!passwordMatches(req.body && req.body.password)) {
        return res.status(401).json({ error: 'Incorrect password.' });
    }
    return res.json({ success: true, token: signAdminToken() });
}));

router.get('/admin/orders', requireAdmin, route(async (req, res) => {
    const orders = await listOrders();
    res.json({
        orders,
        statuses: STATUSES,
        // Paid and delivered only. Confirmed and awaiting_payment are not revenue.
        revenue_zmw: revenueZmw(orders),
        revenue_statuses: REVENUE_STATUSES,
    });
}));

router.patch('/admin/orders/:id', requireAdmin, route(async (req, res) => {
    const id = Number(req.params.id);
    const status = String((req.body && req.body.status) || '');

    if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: 'Invalid order id.' });
    }
    if (!STATUSES.includes(status)) {
        return res.status(400).json({ error: 'Unknown status.' });
    }
    const order = await changeOrderStatus(id, status);
    if (!order) {
        return res.status(404).json({ error: 'Order not found.' });
    }
    return res.json({ success: true, id, status: order.status });
}));

router.post('/admin/orders/:id/approve-payment', requireAdmin, route(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: 'Invalid order id.' });
    }
    const current = await getOrder(id);
    if (!current) return res.status(404).json({ error: 'Order not found.' });
    if (current.status !== 'awaiting_payment') {
        return res.status(409).json({
            error: 'Payment can only be approved while the order is awaiting payment.',
        });
    }
    const order = await changeOrderStatus(id, 'paid');
    return res.json({ success: true, id, status: 'paid', order });
}));

router.post('/admin/orders/:id/reject-payment', requireAdmin, route(async (req, res) => {
    const id = Number(req.params.id);
    const reason = String((req.body && req.body.reason) || '').trim().slice(0, 300);
    if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: 'Invalid order id.' });
    }
    if (reason.length < 2) {
        return res.status(400).json({ error: 'Add a short reason so the customer can try again.' });
    }
    const result = await rejectOrderPayment(id, reason);
    if (!result || result.error === 'missing') {
        return res.status(404).json({ error: 'Order not found.' });
    }
    if (result.error === 'status') {
        return res.status(409).json({
            error: 'Payment can only be rejected while the order is awaiting payment.',
        });
    }
    try {
        await notifyRejection(result.order, reason);
    } catch (err) {
        console.error('Payment rejection notice failed:', err);
    }
    return res.json({ success: true, id, status: result.order.status, order: result.order });
}));

router.get('/admin/settings/payment', requireAdmin, route(async (req, res) => {
    const stored = await getAppSetting('payment');
    res.json({ settings: cleanPaymentSettings(stored), public: paymentPayload(stored) });
}));

router.put('/admin/settings/payment', requireAdmin, route(async (req, res) => {
    const settings = cleanPaymentSettings(req.body);
    const error = paymentSettingsError(settings);
    if (error) return res.status(400).json({ error });
    await setAppSetting('payment', settings);
    res.json({ settings, public: paymentPayload(settings) });
    invalidateDeskCache();
    return res.json({ success: true, id, status });
}));

router.get('/admin/analytics', requireAdmin, route(async (req, res) => {
    const range = String(req.query.range || 'month');
    if (!RANGES.includes(range)) {
        return res.status(400).json({ error: 'Unknown range. Use month, year, 30d or custom.' });
    }
    const from = String(req.query.from || '');
    const to = String(req.query.to || '');
    if (range === 'custom' && (!DAY.test(from) || !DAY.test(to))) {
        return res.status(400).json({ error: 'Custom range needs from and to as YYYY-MM-DD.' });
    }
    const snap = await loadDeskSnapshot();
    const settings = settingsPayload(await getDeskSettings());
    res.json(computeAnalytics({
        orders: snap.orders,
        users: snap.users,
        products: snap.products,
        settings,
        range,
        from,
        to,
        now: new Date(),
    }));
}));

router.get('/admin/customers', requireAdmin, route(async (req, res) => {
    const snap = await loadDeskSnapshot();
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
    let customers = summarizeCustomers(snap.users, snap.orders);
    if (q) {
        customers = customers.filter((customer) =>
            customer.name.toLowerCase().includes(q) || customer.email.toLowerCase().includes(q));
    }
    res.json({ customers, revenueRule: REVENUE_RULE });
}));

router.get('/admin/settings', requireAdmin, route(async (req, res) => {
    res.json(settingsPayload(await getDeskSettings()));
}));

router.put('/admin/settings', requireAdmin, route(async (req, res) => {
    const body = req.body || {};
    const current = await getDeskSettings();
    const monthly = Object.prototype.hasOwnProperty.call(body, 'monthlyTargetZmw')
        ? readTarget(body.monthlyTargetZmw)
        : { ok: true, value: current.monthly_target_zmw };
    const yearly = Object.prototype.hasOwnProperty.call(body, 'yearlyTargetZmw')
        ? readTarget(body.yearlyTargetZmw)
        : { ok: true, value: current.yearly_target_zmw };
    if (!monthly.ok || !yearly.ok) {
        return res.status(400).json({ error: 'A target is a whole number of kwacha, or empty to clear it.' });
    }
    const saved = await saveDeskSettings({
        monthlyTargetZmw: monthly.value,
        yearlyTargetZmw: yearly.value,
    });
    invalidateDeskCache();
    return res.json(settingsPayload(saved));
}));

module.exports = router;
