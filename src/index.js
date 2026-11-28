require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');

const contactRoute = require('./routes/contact');
const ordersRoute = require('./routes/orders');
const authRoute = require('./routes/auth');
const { retryUnnotifiedOrders } = require('./notifications');
const adminRoute = require('./routes/admin');
const productsRoute = require('./routes/products');
const { seedIfEmpty, retargetGroupThumbnails } = require('./products-seed');
const { promoteExistingAdminEmails } = require('./db/database');
const app = express();
app.set('trust proxy', 1); // trust X-Forwarded-* headers (for rate limiting, etc.)
app.disable('x-powered-by'); // don't reveal the backend framework
const PORT = process.env.PORT || 4000;
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

if (process.env.NODE_ENV === 'production' && allowedOrigins.length === 0) {
    throw new Error('ALLOWED_ORIGINS must be set in production');
}

app.use(cors({
    origin: (origin, callback) => {
        // Allow requests with no origin (curl, Postman, server-to-server)
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        const err = new Error('Origin not allowed.');
        err.status = 403;
        return callback(err);
    },
}));

app.use(express.json({ limit: '100kb' }));

const uploadDir = path.join(__dirname, '..', 'data', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
app.use('/api/media', express.static(uploadDir, {
    index: false,
    dotfiles: 'deny',
    fallthrough: false,
    maxAge: '7d',
}));

app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api', authRoute);
app.use('/api', contactRoute);
app.use('/api', ordersRoute);
app.use('/api', adminRoute);
app.use('/api', productsRoute);

try {
    const seeded = seedIfEmpty();
    if (seeded.inserted) console.log(`Seeded ${seeded.inserted} catalogue piece(s).`);
    const retargeted = retargetGroupThumbnails();
    if (retargeted) console.log(`Pointed ${retargeted} thumbnail(s) at the single-piece photograph.`);
} catch (err) {
    console.error('Catalogue seed failed:', err);
}
try {
    promoteExistingAdminEmails();
} catch (err) {
    console.error('Admin allowlist check failed:', err);
}
// Fallback error handler (e.g. CORS rejection, JSON parse errors)
app.use((err, req, res, next) => {
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || 'Something went wrong.' });
});

app.listen(PORT, () => {
    console.log(`Krint Tufwale backend running on port ${PORT}`);
    retryUnnotifiedOrders();                              // catch anything missed while offline
    setInterval(retryUnnotifiedOrders, 10 * 60 * 1000);   // and retry every 10 minutes
});