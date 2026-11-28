/* Order stages and the revenue rule.
   Placed (pending) → Confirmed → Awaiting payment → Paid → Delivered.
   Cancelled can happen from any stage.
   Paid is reached only when an admin approves the payment.
   Existing confirmed orders stay confirmed: nothing rewrites them
   into awaiting_payment, and confirmed is not revenue. */

const fs = require('fs');
const path = require('path');

const ORDER_STATUSES = ['pending', 'confirmed', 'awaiting_payment', 'paid', 'delivered', 'cancelled'];
const REVENUE_STATUSES = ['paid', 'delivered'];

const STATUS_LABELS = {
    pending: 'Pending',
    placed: 'Placed',
    confirmed: 'Confirmed',
    awaiting_payment: 'Awaiting payment',
    paid: 'Paid',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
};

function isRevenueStatus(status) {
    return REVENUE_STATUSES.includes(status);
}

function revenueZmw(orders) {
    return (orders || []).reduce((sum, order) => {
        if (!order || !isRevenueStatus(order.status)) return sum;
        const total = Number(order.total_zmw);
        return sum + (Number.isFinite(total) ? total : 0);
    }, 0);
}

function orderNumber(id) {
    return `KT-${String(id).padStart(4, '0')}`;
}

function formatKwacha(amount) {
    const n = Number(amount);
    const formatted = Number.isFinite(n) ? n.toLocaleString('en-US') : '0';
    return `ZMW ${formatted}`;
}

function noticeForStatus(order, status) {
    const number = orderNumber(order.id);
    const amount = formatKwacha(order.total_zmw);
    switch (status) {
        case 'pending':
        case 'placed':
            return {
                type: 'status',
                title: 'Order placed',
                body: `${number} is placed. We'll confirm it shortly.`,
                highlight: 0,
            };
        case 'confirmed':
            return {
                type: 'status',
                title: 'Order confirmed',
                body: `${number} is confirmed.`,
                highlight: 0,
            };
        case 'awaiting_payment':
            return {
                type: 'payment_request',
                title: 'Payment needed',
                body: `Pay ${amount} for ${number}. Use ${number} as the payment reference.`,
                highlight: 1,
            };
        case 'paid':
            return {
                type: 'payment_approved',
                title: 'Payment received',
                body: `We received payment for ${number}. It can move toward delivery.`,
                highlight: 0,
            };
        case 'delivered':
            return {
                type: 'status',
                title: 'Order delivered',
                body: `${number} is delivered.`,
                highlight: 0,
            };
        case 'cancelled':
            return {
                type: 'status',
                title: 'Order cancelled',
                body: `${number} was cancelled.`,
                highlight: 0,
            };
        default:
            return null;
    }
}

function noticeForRejection(order, reason) {
    const number = orderNumber(order.id);
    const why = String(reason || '').trim();
    return {
        type: 'payment_rejected',
        title: 'Payment not confirmed',
        body: why
            ? `We couldn't match the payment for ${number}. ${why} Please try again.`
            : `We couldn't match the payment for ${number}. Please send it again and use ${number} as the reference.`,
        highlight: 1,
    };
}

const EMPTY_PAYMENT_SETTINGS = {
    name: '',
    number: '',
    network: '',
    note: '',
};

function clip(value, max) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanPaymentSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
        name: clip(src.name, 80),
        number: clip(src.number, 24),
        network: clip(src.network, 40),
        note: clip(src.note, 400),
    };
}

const PAYMENT_NUMBER = /^[+\d][\d\s\-()]{6,22}$/;

function paymentSettingsError(settings) {
    const value = cleanPaymentSettings(settings);
    if (!value.number && !value.name && !value.network && !value.note) return '';
    if (value.number && !PAYMENT_NUMBER.test(value.number)) {
        return 'Enter the mobile-money number as digits, or leave it blank.';
    }
    if (value.number && !value.name) return 'Add the name on the mobile-money account.';
    if (value.name && !value.number) return 'Add the mobile-money number, or clear the name.';
    return '';
}

function paymentInstructionsReady(settings) {
    const value = cleanPaymentSettings(settings);
    return Boolean(value.name && value.number && PAYMENT_NUMBER.test(value.number));
}

/* Optional https://wa.me/… link. An empty or non-WhatsApp value is ignored
   so a placeholder phone never becomes a payment instruction. */
function siteWhatsappUrl() {
    try {
        const file = path.join(__dirname, '..', 'site.config.json');
        const config = JSON.parse(fs.readFileSync(file, 'utf8'));
        const url = String(config.whatsapp || '').trim();
        if (!/^https:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(url)) return '';
        return url;
    } catch (err) {
        return '';
    }
}

function paymentPayload(settings) {
    const value = cleanPaymentSettings(settings);
    const configured = paymentInstructionsReady(value);
    return {
        configured,
        instructions: configured ? value : null,
        whatsapp: siteWhatsappUrl(),
        fallback: 'The seller will contact you with payment details.',
    };
}

function paymentState(order) {
    return {
        submitted: Boolean(order && order.payment_submitted),
        reference: (order && order.payment_reference) || '',
        note: (order && order.payment_note) || '',
        submitted_at: (order && order.payment_submitted_at) || '',
        rejection: (order && order.payment_rejection) || '',
        rejected_at: (order && order.payment_rejected_at) || '',
    };
}

module.exports = {
    ORDER_STATUSES,
    REVENUE_STATUSES,
    STATUS_LABELS,
    isRevenueStatus,
    revenueZmw,
    orderNumber,
    formatKwacha,
    noticeForStatus,
    noticeForRejection,
    EMPTY_PAYMENT_SETTINGS,
    cleanPaymentSettings,
    paymentSettingsError,
    paymentInstructionsReady,
    siteWhatsappUrl,
    paymentPayload,
    paymentState,
};
