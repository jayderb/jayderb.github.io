/* ============================================================
   KRINT TUFWALE — src/routes/orders.js
   POST /api/orders       — place an order (requires sign-in)
   GET  /api/orders/mine  — this account's orders, newest first
   GET  /api/orders/:id   — one of this account's orders

   Prices are NEVER taken from the request body: items are
   validated against src/products-catalog.js and the total is
   recalculated server-side. Customer identity comes from the
   session, never from the request body. A lookup for someone
   else's order is a 404, so the API never confirms it exists.
   ============================================================ */
const { notifySeller } = require('../notifications');
const { notifyPlaced } = require('../order-notices');
const express = require('express');
const rateLimit = require('express-rate-limit');
const {
    createOrder,
    getOrder,
    getUserById,
    updateUserProfile,
    listOrdersForUser,
    countOrdersForUser,
    getOrderHistoryMap,
    submitOrderPayment,
    getAppSetting,
} = require('../db/database');
const { requireAuth } = require('../middleware/requireAuth');
const catalog = require('../products-catalog');
const {
    ORDER_STATUSES,
    paymentState,
    paymentPayload,
} = require('../order-flow');
const { route } = require('../http');

const router = express.Router();

// Limit each IP to 10 orders per 15 minutes
const orderLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: 'Too many orders placed. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
});

const PHONE_REGEX = /^[+\d][\d\s\-()]{6,19}$/; // loose: +260 97..., 097..., etc.
const MAX_QTY_PER_LINE = 10;
const MAX_LINES = 50;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const REFERENCE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._\-/]{1,79}$/;

// "I've paid" only flags the order. It never sets status to paid.
const paymentLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: { error: 'Too many payment updates. Please try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
});

function privateOrder(req, res, next) {
    res.set('Cache-Control', 'private, no-store');
    next();
}

function orderNumber(id) {
    return `KT-${String(id).padStart(4, '0')}`;
}

function presentOrder(order, history) {
    const items = Array.isArray(order.items) ? order.items : [];
    const itemCount = items.reduce((sum, item) => {
        const qty = Number(item && item.qty);
        return sum + (Number.isFinite(qty) ? qty : 0);
    }, 0);

    return {
        id: Number(order.id),
        number: orderNumber(order.id),
        customer_name: order.customer_name,
        email: order.email,
        phone: order.phone || '',
        delivery_address: order.delivery_address || '',
        delivery_lat: order.delivery_lat == null ? null : order.delivery_lat,
        delivery_lng: order.delivery_lng == null ? null : order.delivery_lng,
        items,
        item_count: itemCount,
        total_zmw: order.total_zmw,
        status: order.status,
        created_at: order.created_at,
        history: Array.isArray(history) ? history : [],
        payment: paymentState(order),
    };
}

function parseOrderQuery(raw) {
    const q = typeof raw === 'string' ? raw.trim() : '';
    if (!q) return { active: false };
    if (q.length > 40) return { error: 'Order number is too long.' };
    const match = q.match(/^(?:KT[-\s]*)?0*(\d+)$/i);
    if (!match) return { active: true, impossible: true };
    const orderId = Number(match[1]);
    if (!Number.isInteger(orderId) || orderId < 1) return { active: true, impossible: true };
    return { active: true, orderId };
}

function parsePage(raw, fallback, max) {
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || (max && value > max)) return null;
    return value;
}

async function rememberDelivery(userId, phone, deliveryAddress) {
    try {
        const account = await getUserById(userId);
        if (!account || (account.phone && account.delivery_address)) return;
        await updateUserProfile(userId, {
            name: account.name,
            phone: account.phone || phone,
            deliveryAddress: account.delivery_address || deliveryAddress,
        });
    } catch (err) {
        console.error('Could not store delivery details on the account:', err);
    }
}

async function validateOrderItems(rawItems) {
    const errors = {};
    const items = [];

    if (!Array.isArray(rawItems) || rawItems.length === 0) {
        errors.items = 'Your bag is empty.';
        return { errors, items };
    }

    if (rawItems.length > MAX_LINES) {
        errors.items = `Too many lines (max ${MAX_LINES}).`;
        return { errors, items };
    }

    for (const raw of rawItems) {
        const product = await catalog.getProductById(raw && raw.id);
        const qty = Number(raw && raw.qty);
        const size = raw && typeof raw.size === "string" ? raw.size : "";
        const color = raw && typeof raw.color === "string" ? raw.color : "";

        if (!product) {
            errors.items = `Unknown product: ${(raw && raw.id) || '(missing id)'}`;
            break;
        }
        if (product.availability === 'out_of_stock') {
            errors.items = `${product.name} is sold out.`;
            break;
        }
        if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
            errors.items = `Invalid quantity for ${product.name} (1–${MAX_QTY_PER_LINE}).`;
            break;
        }

        if (!product.sizes.includes(size)) {
            errors.items = `Please choose a valid size for ${product.name}.`;
            break;
        }
        if (!product.colors.includes(color)) {
            errors.items = `Please choose a valid colour for ${product.name}.`;
            break;
        }

        const existing = items.find((item) => item.id === product.id && item.size === size && item.color === color);
        if (existing) {
            existing.qty += qty;
            existing.lineTotalZmw = existing.unitPriceZmw * existing.qty;
        } else {
            items.push({
                id: product.id,
                name: product.name,
                size,
                color,
                qty,
                unitPriceZmw: product.priceZmw,
                lineTotalZmw: product.priceZmw * qty,
            });
        }
    }

    return { errors, items };
}

router.post('/orders', orderLimiter, requireAuth, route(async (req, res) => {
    const phone = (req.body.phone || '').trim();
    const deliveryAddress = (req.body.deliveryAddress || '').trim();

    const errors = {};

    // Phone + delivery address are required: payment and delivery
    // are arranged with the customer using these details.
    if (!phone) {
        errors.phone = 'Phone number is required.';
    } else if (!PHONE_REGEX.test(phone)) {
        errors.phone = 'Please enter a valid phone number.';
    }

    if (!deliveryAddress) {
        errors.deliveryAddress = 'Delivery address is required.';
    } else if (deliveryAddress.length < 5 || deliveryAddress.length > 300) {
        errors.deliveryAddress = 'Delivery address must be 5–300 characters.';
    }

        // Optional map pin: both coordinates or neither, and they must be real
    // coordinates. Rounded to 6 decimals (about 10 cm), which is plenty.
    let deliveryLat = null;
    let deliveryLng = null;
    const { deliveryLat: lat, deliveryLng: lng } = req.body;

    if (lat !== undefined && lat !== null || lng !== undefined && lng !== null) {
        const valid = typeof lat === 'number' && typeof lng === 'number'
            && Number.isFinite(lat) && Number.isFinite(lng)
            && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

        if (valid) {
            deliveryLat = Math.round(lat * 1e6) / 1e6;
            deliveryLng = Math.round(lng * 1e6) / 1e6;
        } else {
            errors.deliveryLocation = 'The delivery pin is not valid. Please choose it again.';
        }
    }

    const { errors: itemErrors, items } = await validateOrderItems(req.body.items);
    Object.assign(errors, itemErrors);

    if (Object.keys(errors).length > 0) {
        return res.status(400).json({ error: 'Validation failed', details: errors });
    }

    // Total is computed HERE, from the catalog — never from the client.
    // Name/email come from the signed-in session, not the request body.
    const totalZmw = items.reduce((sum, item) => sum + item.lineTotalZmw, 0);
    const orderData = {
        customerName: req.user.name,
        email: req.user.email,
        phone,
        deliveryAddress,
        deliveryLat,
        deliveryLng,
        items,
        totalZmw,
        userId: req.user.id,
    };

    let orderId;
    try {
        orderId = await createOrder(orderData);
    } catch (err) {
        console.error('Order insert failed:', err);
        return res.status(500).json({ error: 'Could not save your order. Please try again.' });
    }

    notifySeller(orderId);   // not awaited: the customer shouldn't wait on Gmail
    await notifyPlaced(orderId);
    await rememberDelivery(req.user.id, phone, deliveryAddress);

    return res.status(201).json({
        success: true,
        orderId,
        totalZmw,
    });
}));

// Registered before /orders/:id so "mine" is never treated as an id.
router.get('/orders/mine', privateOrder, requireAuth, route(async (req, res) => {
    const page = parsePage(req.query.page, 1, 10000);
    const limit = parsePage(req.query.limit, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    if (!page || !limit) {
        return res.status(400).json({ error: 'Invalid page.' });
    }

    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (status && !ORDER_STATUSES.includes(status)) {
        return res.status(400).json({ error: 'Unknown status.' });
    }

    const query = parseOrderQuery(req.query.q);
    if (query.error) return res.status(400).json({ error: query.error });

    const filters = {
        status: status || undefined,
        orderId: query.orderId,
    };

    if (query.impossible) {
        return res.json({ orders: [], page, limit, total: 0, pages: 0 });
    }

    const total = await countOrdersForUser(req.user.id, filters);
    const rows = await listOrdersForUser(req.user.id, {
        ...filters,
        limit,
        offset: (page - 1) * limit,
    });
    const history = await getOrderHistoryMap(rows.map((order) => order.id));
    const orders = rows.map((order) => presentOrder(order, history[Number(order.id)] || []));

    return res.json({
        orders,
        page,
        limit,
        total,
        pages: total === 0 ? 0 : Math.ceil(total / limit),
    });
}));

router.get('/orders/:id', privateOrder, requireAuth, route(async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: 'Invalid order id.' });
    }

    const order = await getOrder(id);

    // 404 (not 403) so the API never confirms other users' orders exist.
    // user_id is compared as a number: SQLite may hand it back as a bigint.
    if (!order || Number(order.user_id) !== Number(req.user.id)) {
        return res.status(404).json({ error: 'Order not found.' });
    }

    const history = await getOrderHistoryMap([order.id]);
    return res.json({ order: presentOrder(order, history[Number(order.id)] || []) });
}));

router.get('/payment-settings', privateOrder, requireAuth, route(async (req, res) => {
    const stored = await getAppSetting('payment');
    res.json(paymentPayload(stored));
}));

router.post('/orders/:id/payment', privateOrder, requireAuth, paymentLimiter, route(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: 'Invalid order id.' });
    }

    const reference = String((req.body && req.body.reference) || '').trim();
    const note = String((req.body && req.body.note) || '').trim().slice(0, 300);
    if (!REFERENCE_RE.test(reference)) {
        return res.status(400).json({
            error: 'Enter the transaction reference from your payment.',
        });
    }

    // status in the body is ignored. Paid is an admin approval, not a customer flag.
    const result = await submitOrderPayment(id, req.user.id, { reference, note });
    if (!result || result.error === 'missing') {
        return res.status(404).json({ error: 'Order not found.' });
    }
    if (result.error === 'status') {
        return res.status(409).json({
            error: 'This order is not waiting for payment.',
        });
    }

    const history = await getOrderHistoryMap([id]);
    return res.json({
        success: true,
        order: presentOrder(result.order, history[id] || []),
    });
}));

module.exports = router;