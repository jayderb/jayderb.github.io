const { verifyAdminToken, verifyToken } = require('../auth');
const { getUserById } = require('../db/database');

function adminEmails() {
    return (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
}

function bearer(req) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return '';
    return header.slice(7).trim();
}

/* Seller routes accept either the legacy passphrase token or a
   customer token whose account is an admin. The account check
   happens here, on every request, not only in the page. */
function requireAdmin(req, res, next) {
    const token = bearer(req);
    if (!token) return res.status(401).json({ error: 'Admin sign-in required.' });

    if (verifyAdminToken(token)) {
        req.admin = { legacy: true };
        return next();
    }

    const session = verifyToken(token);
    if (!session) return res.status(401).json({ error: 'Admin sign-in required.' });

    const row = getUserById(session.id);
    if (!row || row.email !== session.email) {
        return res.status(401).json({ error: 'Admin sign-in required.' });
    }

    const allowed = Boolean(row.is_admin) || adminEmails().includes(String(row.email).toLowerCase());
    if (!allowed) return res.status(403).json({ error: 'This account is not an admin.' });

    req.user = { id: row.id, name: row.name, email: row.email };
    req.admin = { id: row.id, email: row.email };
    return next();
}

module.exports = { requireAdmin };
