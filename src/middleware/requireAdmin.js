const { verifyAdminToken, verifyToken } = require('../auth');
const { getUserById } = require('../db/database');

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

    Promise.resolve(getUserById(session.id)).then((row) => {
        if (res.headersSent) return;
        if (!row || row.email !== session.email) {
            return res.status(401).json({ error: 'Admin sign-in required.' });
        }

        // The email on the account is not proof of the mailbox, so the
        // ADMIN_EMAILS list is never checked here. is_admin is set only for
        // an account that already exists (grant-admin.js, or once at startup).
        if (!row.is_admin) return res.status(403).json({ error: 'This account is not an admin.' });

        req.user = { id: row.id, name: row.name, email: row.email };
        req.admin = { id: row.id, email: row.email };
        return next();
    }).catch(next);
}

module.exports = { requireAdmin };
