/* ============================================================
   KRINT TUFWALE — catalogue routes

   GET  /api/products                 published pieces (public)
   GET  /api/admin/products           every piece, including drafts
   POST /api/admin/products           create
   PUT  /api/admin/products/:id       replace
   DELETE /api/admin/products/:id     archive ( ?hard=1 deletes )
   POST /api/admin/uploads            one image, admin only
   ============================================================ */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const { requireAdmin } = require('../middleware/requireAdmin');
const { backend } = require('../db/backend');
const { route } = require('../http');
const {
    toStorefront,
    getProductRow,
    listProductRows,
    writeProduct,
    archiveProduct,
    deleteProduct,
} = require('../db/products');
const { saveImage, getImage } = backend === 'firestore'
    ? require('../db/firestore-store')
    : { saveImage: null, getImage: null };

const router = express.Router();

const CATEGORIES = ['shirts', 'trousers', 'outerwear', 'knitwear', 'accessories'];
const AVAILABILITY = ['unknown', 'in_stock', 'out_of_stock'];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const IMAGE_PATH = /^(?:images\/products\/[a-z0-9][a-z0-9./_-]*\.(?:webp|jpe?g|png)|\/api\/media\/[a-z0-9][a-z0-9._-]*\.(?:webp|jpe?g|png)|\/api\/images\/[a-z0-9][a-z0-9_-]{7,79})$/i;

const uploadDir = path.join(__dirname, '..', '..', 'data', 'uploads');

const MIME_EXT = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
};

const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    message: { error: 'Too many uploads. Try again in a few minutes.' },
    standardHeaders: true,
    legacyHeaders: false,
});

const imageLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    message: { error: 'Too many requests. Try again in a minute.' },
    standardHeaders: true,
    legacyHeaders: false,
});

const upload = multer({
    storage: backend === 'firestore'
        ? multer.memoryStorage()
        : multer.diskStorage({
            destination: (req, file, cb) => {
                fs.mkdirSync(uploadDir, { recursive: true });
                cb(null, uploadDir);
            },
            filename: (req, file, cb) => {
                const ext = MIME_EXT[file.mimetype] || '.img';
                cb(null, `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${ext}`);
            },
        }),
    limits: { fileSize: backend === 'firestore' ? 300 * 1024 : 5 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        if (!MIME_EXT[file.mimetype]) {
            const error = new Error('Upload a JPG, PNG or WebP image.');
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

function cleanText(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanMultiline(value, max) {
    return String(value == null ? '' : value).replace(/\r\n/g, '\n').trim().slice(0, max);
}

function imageOk(value) {
    return typeof value === 'string' && IMAGE_PATH.test(value) && !value.includes('..');
}

function validateProduct(body) {
    const errors = {};
    const source = body && typeof body === 'object' ? body : {};

    const name = cleanText(source.name, 80);
    const slug = cleanText(source.slug || source.id, 80).toLowerCase();
    const description = cleanMultiline(source.description, 2000);
    const category = cleanText(source.category, 40).toLowerCase();
    const collection = cleanText(source.collection, 40);
    const fit = cleanText(source.fit, 80);
    const badge = cleanText(source.badge, 24);
    const pricePrefix = source.pricePrefix === 'K' ? 'K' : '';
    const availability = AVAILABILITY.includes(source.availability) ? source.availability : '';

    if (name.length < 2) errors.name = 'Name needs at least 2 characters.';
    if (!SLUG.test(slug)) errors.slug = 'Use a slug like cropped-jacket (lowercase letters, numbers and hyphens).';
    if (!CATEGORIES.includes(category)) errors.category = 'Choose shirts, trousers, outerwear, knitwear or accessories.';
    if (!availability) errors.availability = 'Choose a stock status.';

    const price = Number(source.price);
    if (!Number.isInteger(price) || price < 0 || price > 10000000) {
        errors.price = 'Price is a whole number of kwacha, from 0 up.';
    }

    let compareAt = source.compareAt;
    if (compareAt === '' || compareAt == null) {
        compareAt = null;
    } else {
        compareAt = Number(compareAt);
        if (!Number.isInteger(compareAt) || compareAt < 0 || compareAt > 10000000) {
            errors.compareAt = 'Compare-at price is a whole number of kwacha, or leave it blank.';
        } else if (!errors.price && compareAt <= price) {
            errors.compareAt = 'Compare-at price should be higher than the selling price.';
        }
    }

    let stock = source.stock;
    const stockUnknown = source.stockUnknown === true || stock === '' || stock == null;
    if (stockUnknown) {
        stock = null;
    } else {
        stock = Number(stock);
        if (!Number.isInteger(stock) || stock < 0 || stock > 100000) {
            errors.stock = 'Stock is a whole number, or leave it unknown.';
        }
    }

    const sortOrder = Number(source.order);
    const order = Number.isInteger(sortOrder) && sortOrder >= 0 && sortOrder <= 9999 ? sortOrder : null;
    if (order == null) errors.order = 'Sort order is a whole number from 0 to 9999.';

    const sizes = Array.isArray(source.sizes) ? source.sizes : [];
    const cleanSizes = [];
    sizes.forEach((size) => {
        const label = cleanText(size, 20);
        if (label && !cleanSizes.includes(label)) cleanSizes.push(label);
    });
    if (cleanSizes.length > 12) errors.sizes = 'Use at most 12 sizes.';

    const rawVariants = Array.isArray(source.variants) ? source.variants : [];
    const variants = [];
    const seen = new Set();
    rawVariants.forEach((variant, index) => {
        const variantName = cleanText(variant && variant.name, 40);
        const hex = cleanText(variant && variant.hex, 7);
        const images = Array.isArray(variant && variant.images) ? variant.images : [];
        const cleanImages = [];
        images.forEach((image) => {
            if (imageOk(image) && !cleanImages.includes(image)) cleanImages.push(image);
        });
        if (!variantName && cleanImages.length === 0 && !hex) return;
        if (!variantName) {
            errors[`variant-${index}`] = 'Each colour needs a name.';
            return;
        }
        if (seen.has(variantName.toLowerCase())) {
            errors[`variant-${index}`] = `“${variantName}” is listed twice.`;
            return;
        }
        seen.add(variantName.toLowerCase());
        if (hex && !HEX.test(hex)) {
            errors[`variant-${index}`] = `${variantName} needs a colour chip like #e07d84.`;
            return;
        }
        if (images.length && cleanImages.length !== images.filter(Boolean).length) {
            errors[`variant-${index}`] = `${variantName} has an image that is not on this site.`;
            return;
        }
        if (cleanImages.length > 8) {
            errors[`variant-${index}`] = `${variantName} can have at most 8 images.`;
            return;
        }
        variants.push({ name: variantName, hex: HEX.test(hex) ? hex.toLowerCase() : '#cccccc', images: cleanImages });
    });

    let image = cleanText(source.image, 240);
    if (image && !imageOk(image)) errors.image = 'The main image has to be one uploaded here, or an image already in the catalogue.';
    if (!image && variants[0] && variants[0].images[0]) image = variants[0].images[0];

    const published = Boolean(source.published);
    if (published) {
        if (!image) errors.image = errors.image || 'Add a main image before publishing.';
        if (!variants.length) errors.variants = 'Add at least one colour before publishing.';
        if (!cleanSizes.length) errors.sizes = errors.sizes || 'Add at least one size before publishing.';
        const missingImage = variants.find((variant) => variant.images.length === 0);
        if (missingImage) errors.variants = errors.variants || `${missingImage.name} needs an image before publishing.`;
    }

    return {
        errors,
        data: {
            id: slug,
            name,
            description,
            priceZmw: price,
            compareAtZmw: compareAt,
            pricePrefix,
            category,
            collection,
            fit,
            badge: badge || null,
            image: image || '',
            variants,
            sizes: cleanSizes,
            stock,
            availability: availability || 'unknown',
            featured: Boolean(source.featured),
            published,
            archived: Boolean(source.archived),
            sortOrder: order == null ? 0 : order,
        },
    };
}

function sendValidation(res, errors) {
    const first = Object.values(errors)[0] || 'Check the form and try again.';
    return res.status(400).json({ error: first, details: errors });
}

router.get('/products', route(async (req, res) => {
    const products = (await listProductRows({ publishedOnly: true })).map(toStorefront);
    res.set('Cache-Control', 'no-cache');
    res.json({ products });
}));

function imageNotFound(res) {
    res.set('Cache-Control', 'public, max-age=60');
    return res.status(404).json({ error: 'Image not found.' });
}

router.get('/images/:id', imageLimiter, route(async (req, res) => {
    if (!getImage) return imageNotFound(res);
    const id = String(req.params.id || '');
    if (!/^[a-z0-9][a-z0-9_-]{7,79}$/i.test(id)) return imageNotFound(res);
    const image = await getImage(id);
    if (!image) return imageNotFound(res);
    const etag = `"${image.etag}"`;
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('ETag', etag);
    res.set('Content-Type', image.contentType || 'application/octet-stream');
    res.set('X-Content-Type-Options', 'nosniff');
    const offered = String(req.headers['if-none-match'] || '')
        .split(',')
        .map((part) => part.trim());
    if (offered.includes(etag)) return res.status(304).end();
    return res.send(image.buffer);
}));

router.get('/admin/products', requireAdmin, route(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ products: (await listProductRows()).map(toStorefront) });
}));

router.post('/admin/products', requireAdmin, route(async (req, res) => {
    const { errors, data } = validateProduct(req.body);
    if (Object.keys(errors).length) return sendValidation(res, errors);
    if (await getProductRow(data.id)) {
        return res.status(409).json({ error: 'A piece with this slug already exists.', details: { slug: 'This slug is already used.' } });
    }
    const row = await writeProduct(data);
    return res.status(201).json({ product: toStorefront(row) });
}));

router.put('/admin/products/:id', requireAdmin, route(async (req, res) => {
    const currentId = String(req.params.id || '');
    if (!await getProductRow(currentId)) {
        return res.status(404).json({ error: 'That piece is not in the catalogue.' });
    }
    const { errors, data } = validateProduct(req.body);
    if (Object.keys(errors).length) return sendValidation(res, errors);
    if (data.id !== currentId && await getProductRow(data.id)) {
        return res.status(409).json({ error: 'A piece with this slug already exists.', details: { slug: 'This slug is already used.' } });
    }
    const row = await writeProduct(data, currentId);
    return res.json({ product: toStorefront(row) });
}));

router.delete('/admin/products/:id', requireAdmin, route(async (req, res) => {
    const id = String(req.params.id || '');
    if (!await getProductRow(id)) return res.status(404).json({ error: 'That piece is not in the catalogue.' });
    if (String(req.query.hard || '') === '1') {
        await deleteProduct(id);
        return res.json({ success: true, id, deleted: true });
    }
    await archiveProduct(id);
    return res.json({ success: true, id, archived: true });
}));

router.post('/admin/uploads', requireAdmin, uploadLimiter, (req, res, next) => {
    upload.single('image')(req, res, (err) => {
        if (err) {
            const tooBig = err.code === 'LIMIT_FILE_SIZE';
            const limit = backend === 'firestore' ? '300 KB' : '5 MB';
            return res.status(400).json({
                error: tooBig ? `That image is larger than ${limit}.` : (err.message || 'Could not upload that image.'),
            });
        }
        if (!req.file) return res.status(400).json({ error: 'Choose an image to upload.' });
        if (backend !== 'firestore') {
            return res.status(201).json({ url: `/api/media/${req.file.filename}` });
        }
        saveImage(req.file.buffer, req.file.mimetype).then((id) => {
            res.status(201).json({ url: `/api/images/${id}` });
        }).catch((saveErr) => {
            if (saveErr.status) return res.status(saveErr.status).json({ error: saveErr.message });
            return next(saveErr);
        });
    });
});

module.exports = router;
