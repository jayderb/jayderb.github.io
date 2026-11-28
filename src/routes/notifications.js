/* Shopper notices. The user id always comes from the session.
   Another account's row is a 404, same as a missing one.
   GET /notifications/unread is the cheap poll: one counter read. */

const express = require('express');
const { requireAuth } = require('../middleware/requireAuth');
const { route } = require('../http');
const {
    listNotifications,
    countUnreadNotifications,
    markNotificationRead,
    markAllNotificationsRead,
} = require('../db/database');

const router = express.Router();
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function privateList(req, res, next) {
    res.set('Cache-Control', 'private, no-store');
    next();
}

function present(row) {
    return {
        id: Number(row.id),
        order_id: row.order_id == null ? null : Number(row.order_id),
        type: row.type,
        title: row.title,
        body: row.body,
        href: row.href || '',
        highlight: Boolean(row.highlight),
        read: Boolean(row.read),
        created_at: row.created_at,
    };
}

function parseLimit(raw) {
    if (raw === undefined || raw === '') return DEFAULT_LIMIT;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) return null;
    return value;
}

router.get('/notifications/unread', privateList, requireAuth, route(async (req, res) => {
    const unread = await countUnreadNotifications(req.user.id);
    res.json({ unread });
}));

router.get('/notifications', privateList, requireAuth, route(async (req, res) => {
    const limit = parseLimit(req.query.limit);
    if (!limit) return res.status(400).json({ error: 'Invalid page.' });

    let beforeId = null;
    if (req.query.before !== undefined && req.query.before !== '') {
        beforeId = Number(req.query.before);
        if (!Number.isInteger(beforeId) || beforeId < 1) {
            return res.status(400).json({ error: 'Invalid page.' });
        }
    }

    const rows = await listNotifications(req.user.id, { limit, beforeId });
    const unread = await countUnreadNotifications(req.user.id);
    const next = rows.length === limit ? Number(rows[rows.length - 1].id) : null;
    res.json({
        notifications: rows.map(present),
        unread,
        next,
    });
}));

router.post('/notifications/read-all', privateList, requireAuth, route(async (req, res) => {
    await markAllNotificationsRead(req.user.id);
    res.json({ success: true, unread: 0 });
}));

router.post('/notifications/:id/read', privateList, requireAuth, route(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: 'Invalid notification.' });
    }
    const ok = await markNotificationRead(req.user.id, id);
    if (!ok) return res.status(404).json({ error: 'Notification not found.' });
    const unread = await countUnreadNotifications(req.user.id);
    res.json({ success: true, unread });
}));

module.exports = router;
