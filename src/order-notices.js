/* In-app notices for the shopper. Seller email stays in notifications.js.
   A notice is written on a real status change, a payment request,
   an approval, or a rejection. The customer's "I've paid" flag does not
   move the order to paid and does not count as a status change. */

const { getOrder, updateOrderStatus, createNotification } = require('./db/database');
const { noticeForStatus, noticeForRejection } = require('./order-flow');

async function publishNotice(userId, orderId, notice) {
    if (!notice || !userId) return null;
    return createNotification({
        userId: Number(userId),
        orderId: Number(orderId),
        type: notice.type,
        title: notice.title,
        body: notice.body,
        href: `/order.html?id=${Number(orderId)}`,
        highlight: notice.highlight ? 1 : 0,
    });
}

async function notifyStatusChange(order, status) {
    if (!order || order.user_id == null) return null;
    return publishNotice(order.user_id, order.id, noticeForStatus(order, status));
}

async function notifyRejection(order, reason) {
    if (!order || order.user_id == null) return null;
    return publishNotice(order.user_id, order.id, noticeForRejection(order, reason));
}

async function notifyPlaced(orderId) {
    try {
        const order = await getOrder(orderId);
        if (order) await notifyStatusChange(order, 'pending');
    } catch (err) {
        console.error('Order notice failed:', err);
    }
}

/* Returns the updated order, or null when the id does not exist.
   The same status twice does not add history or a notice. */
async function changeOrderStatus(id, status) {
    const before = await getOrder(id);
    if (!before) return null;
    const ok = await updateOrderStatus(id, status);
    if (!ok) return null;
    if (before.status !== status) {
        try {
            await notifyStatusChange(before, status);
        } catch (err) {
            console.error('Order notice failed:', err);
        }
    }
    return getOrder(id);
}

module.exports = {
    notifyStatusChange,
    notifyRejection,
    notifyPlaced,
    changeOrderStatus,
};
