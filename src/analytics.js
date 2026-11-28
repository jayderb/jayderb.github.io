/* Seller-desk numbers. Pure: the route loads orders, accounts and
   pieces once, then this file does the maths. Dates on orders are
   UTC in the SQLite form "YYYY-MM-DD HH:MM:SS". The seller's
   calendar is Africa/Lusaka, which stays two hours ahead of UTC.

   Revenue is paid, confirmed and delivered orders only. Pending
   and cancelled orders stay in the status chart and the order
   count, and out of revenue, average order value and product sales. */

const REVENUE_STATUSES = ['paid', 'confirmed', 'delivered'];
const STATUSES = ['pending', 'confirmed', 'paid', 'delivered', 'cancelled'];
const REVENUE_RULE = 'Revenue counts paid, confirmed and delivered orders. Pending and cancelled orders are left out.';
const LUSAKA_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function countsAsRevenue(status) {
    return REVENUE_STATUSES.includes(status);
}

function pad(n) {
    return String(n).padStart(2, '0');
}

function round1(n) {
    return Math.round(n * 10) / 10;
}

function round2(n) {
    return Math.round(n * 100) / 100;
}

function parseSqlUtc(value) {
    if (value == null || value === '') return null;
    const raw = String(value).trim();
    if (!raw) return null;
    const iso = raw.includes('T') ? raw : raw.replace(' ', 'T');
    const withZone = /Z$|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`;
    const date = new Date(withZone);
    return Number.isNaN(date.getTime()) ? null : date;
}

function lusakaParts(date) {
    const shifted = new Date(date.getTime() + LUSAKA_MS);
    return {
        y: shifted.getUTCFullYear(),
        m: shifted.getUTCMonth(),
        d: shifted.getUTCDate(),
        hh: shifted.getUTCHours(),
        mm: shifted.getUTCMinutes(),
        ss: shifted.getUTCSeconds(),
    };
}

function fromLusaka(y, m, d, hh = 0, mi = 0, ss = 0) {
    return new Date(Date.UTC(y, m, d, hh, mi, ss) - LUSAKA_MS);
}

function daysInMonth(y, m) {
    return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

function addMonths(y, m, delta) {
    const index = y * 12 + m + delta;
    return { y: Math.floor(index / 12), m: ((index % 12) + 12) % 12 };
}

function dateKey(y, m, d) {
    return `${y}-${pad(m + 1)}-${pad(d)}`;
}

function monthKey(y, m) {
    return `${y}-${pad(m + 1)}`;
}

function spanLabel(start, end, now) {
    const a = lusakaParts(start);
    const b = lusakaParts(end);
    const nowP = lusakaParts(now);
    const yearBit = (y) => (y === nowP.y ? '' : ` ${y}`);
    if (a.y === b.y && a.m === b.m && a.d === b.d) {
        return `${a.d} ${MONTHS_SHORT[a.m]}${yearBit(a.y)}`;
    }
    if (a.y === b.y && a.m === b.m) {
        return `${a.d}–${b.d} ${MONTHS_SHORT[a.m]}${yearBit(a.y)}`;
    }
    if (a.y === b.y) {
        return `${a.d} ${MONTHS_SHORT[a.m]} – ${b.d} ${MONTHS_SHORT[b.m]}${yearBit(a.y)}`;
    }
    return `${a.d} ${MONTHS_SHORT[a.m]} ${a.y} – ${b.d} ${MONTHS_SHORT[b.m]} ${b.y}`;
}

function changePct(current, previous) {
    if (current == null || previous == null) return null;
    if (previous === 0) return current === 0 ? 0 : null;
    return round1(((current - previous) / previous) * 100);
}

function inWindow(value, start, end) {
    const date = value instanceof Date ? value : parseSqlUtc(value);
    if (!date) return false;
    const ms = date.getTime();
    return ms >= start.getTime() && ms <= end.getTime();
}

function orderTotal(order) {
    const total = Number(order.total_zmw);
    if (Number.isFinite(total)) return total;
    return (Array.isArray(order.items) ? order.items : []).reduce((sum, item) => sum + lineRevenue(item), 0);
}

function lineUnits(item) {
    const qty = Number(item && item.qty);
    return Number.isFinite(qty) ? qty : 0;
}

function lineRevenue(item) {
    const line = Number(item && item.lineTotalZmw);
    if (Number.isFinite(line)) return line;
    const unit = Number(item && item.unitPriceZmw);
    return (Number.isFinite(unit) ? unit : 0) * lineUnits(item);
}

function buyerKey(order) {
    if (order.user_id != null && order.user_id !== '') return `u:${Number(order.user_id)}`;
    const email = String(order.email || '').trim().toLowerCase();
    if (email) return `e:${email}`;
    return `o:${order.id}`;
}

function eachDay(start, end) {
    const last = lusakaParts(end);
    let { y, m, d } = lusakaParts(start);
    const out = [];
    for (;;) {
        out.push({ key: dateKey(y, m, d), label: `${d} ${MONTHS_SHORT[m]}` });
        if (y === last.y && m === last.m && d === last.d) break;
        d += 1;
        if (d > daysInMonth(y, m)) {
            d = 1;
            m += 1;
            if (m > 11) {
                m = 0;
                y += 1;
            }
        }
        if (out.length > 400) break;
    }
    return out;
}

function eachMonth(start, end) {
    const last = lusakaParts(end);
    let { y, m } = lusakaParts(start);
    const out = [];
    for (;;) {
        out.push({ key: monthKey(y, m), label: MONTHS_SHORT[m] });
        if (y === last.y && m === last.m) break;
        m += 1;
        if (m > 11) {
            m = 0;
            y += 1;
        }
        if (out.length > 36) break;
    }
    return out;
}

/* Month and year comparisons use the same elapsed point in the
   previous period, capped so a 31st never spills into the next month. */
function calendarWindow(now, unit) {
    const p = lusakaParts(now);
    if (unit === 'year') {
        const start = fromLusaka(p.y, 0, 1);
        const prevDim = daysInMonth(p.y - 1, p.m);
        const day = Math.min(p.d, prevDim);
        const previousStart = fromLusaka(p.y - 1, 0, 1);
        const previousEnd = fromLusaka(p.y - 1, p.m, day, p.hh, p.mm, p.ss);
        return {
            start,
            end: now,
            previousStart,
            previousEnd,
            label: String(p.y),
            bucket: 'month',
        };
    }
    const start = fromLusaka(p.y, p.m, 1);
    const prev = addMonths(p.y, p.m, -1);
    const prevDim = daysInMonth(prev.y, prev.m);
    const day = Math.min(p.d, prevDim);
    const previousStart = fromLusaka(prev.y, prev.m, 1);
    const previousEnd = fromLusaka(prev.y, prev.m, day, p.hh, p.mm, p.ss);
    return {
        start,
        end: now,
        previousStart,
        previousEnd,
        label: `${MONTHS[p.m]} ${p.y}`,
        bucket: 'day',
    };
}

function parseDay(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]) - 1;
    const d = Number(match[3]);
    if (m < 0 || m > 11 || d < 1 || d > daysInMonth(y, m)) return null;
    return { y, m, d };
}

function resolveRange(range, { from, to, now }) {
    const key = ['month', 'year', '30d', 'custom'].includes(range) ? range : 'month';
    if (key === 'month') return { key, ...calendarWindow(now, 'month') };
    if (key === 'year') return { key, ...calendarWindow(now, 'year') };
    if (key === '30d') {
        const start = new Date(now.getTime() - 30 * DAY_MS);
        const previousEnd = new Date(start.getTime() - 1000);
        const previousStart = new Date(previousEnd.getTime() - 30 * DAY_MS);
        return {
            key,
            start,
            end: now,
            previousStart,
            previousEnd,
            label: 'Last 30 days',
            bucket: 'day',
        };
    }
    let a = parseDay(from);
    let b = parseDay(to);
    if (!a || !b) return { key: 'month', ...calendarWindow(now, 'month') };
    if (fromLusaka(b.y, b.m, b.d, 23, 59, 59) < fromLusaka(a.y, a.m, a.d)) {
        const swapParts = a;
        a = b;
        b = swapParts;
    }
    let start = fromLusaka(a.y, a.m, a.d);
    let end = fromLusaka(b.y, b.m, b.d, 23, 59, 59);
    if (end > now) end = now;
    const span = Math.max(0, end.getTime() - start.getTime());
    const previousEnd = new Date(start.getTime() - 1000);
    const previousStart = new Date(previousEnd.getTime() - span);
    const bucket = span > 62 * DAY_MS ? 'month' : 'day';
    return {
        key: 'custom',
        start,
        end,
        previousStart,
        previousEnd,
        label: spanLabel(start, end, now),
        bucket,
    };
}

function metric(current, previous, extra = {}) {
    return {
        current,
        previous,
        changePct: changePct(current, previous),
        ...extra,
    };
}

function sumRevenue(orders, start, end) {
    let revenue = 0;
    let counted = 0;
    let placed = 0;
    orders.forEach((order) => {
        if (!inWindow(order.created_at, start, end)) return;
        placed += 1;
        if (!countsAsRevenue(order.status)) return;
        counted += 1;
        revenue += orderTotal(order);
    });
    return { revenue, counted, placed };
}

function average(revenue, counted) {
    if (!counted) return 0;
    return round2(revenue / counted);
}

function repeatRate(orders, start, end) {
    const counts = new Map();
    orders.forEach((order) => {
        if (!countsAsRevenue(order.status)) return;
        if (!inWindow(order.created_at, start, end)) return;
        const key = buyerKey(order);
        counts.set(key, (counts.get(key) || 0) + 1);
    });
    const buyers = counts.size;
    if (!buyers) return { rate: null, buyers: 0, repeatBuyers: 0 };
    let repeatBuyers = 0;
    counts.forEach((n) => {
        if (n >= 2) repeatBuyers += 1;
    });
    return { rate: round1((repeatBuyers / buyers) * 100), buyers, repeatBuyers };
}

function newCustomers(users, start, end) {
    return users.filter((user) => inWindow(user.created_at, start, end)).length;
}

function customersAsOf(users, end) {
    return users.filter((user) => {
        const created = parseSqlUtc(user.created_at);
        if (!created) return false;
        return created.getTime() <= end.getTime();
    }).length;
}

function daysLeft(now) {
    const p = lusakaParts(now);
    const month = daysInMonth(p.y, p.m) - p.d + 1;
    const nextYear = fromLusaka(p.y + 1, 0, 1);
    const today = fromLusaka(p.y, p.m, p.d);
    const year = Math.round((nextYear.getTime() - today.getTime()) / DAY_MS);
    return { month, year };
}

function targetBlock(target, revenue, days) {
    if (target == null) {
        return { target: null, revenue, percent: null, remaining: null, daysLeft: days };
    }
    const percent = target > 0 ? round1((revenue / target) * 100) : (revenue > 0 ? null : 100);
    return {
        target,
        revenue,
        percent,
        remaining: Math.max(0, target - revenue),
        daysLeft: days,
    };
}

function bucketOf(order, bucket) {
    const date = parseSqlUtc(order.created_at);
    if (!date) return '';
    const p = lusakaParts(date);
    return bucket === 'month' ? monthKey(p.y, p.m) : dateKey(p.y, p.m, p.d);
}

function buildSeries(orders, window, bucket) {
    const slots = bucket === 'month' ? eachMonth(window.start, window.end) : eachDay(window.start, window.end);
    const map = new Map(slots.map((slot) => [slot.key, { ...slot, revenue: 0, orders: 0, placed: 0 }]));
    orders.forEach((order) => {
        if (!inWindow(order.created_at, window.start, window.end)) return;
        const slot = map.get(bucketOf(order, bucket));
        if (!slot) return;
        slot.placed += 1;
        if (!countsAsRevenue(order.status)) return;
        slot.orders += 1;
        slot.revenue += orderTotal(order);
    });
    return slots.map((slot) => map.get(slot.key));
}

function statusCounts(orders, window) {
    const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));
    orders.forEach((order) => {
        if (!inWindow(order.created_at, window.start, window.end)) return;
        if (Object.prototype.hasOwnProperty.call(counts, order.status)) counts[order.status] += 1;
    });
    return STATUSES.map((status) => ({ status, count: counts[status] }));
}

function addGroup(map, name, units, revenue) {
    const key = String(name || '').trim();
    if (!key || units <= 0) return;
    const row = map.get(key) || { name: key, units: 0, revenue: 0 };
    row.units += units;
    row.revenue += revenue;
    map.set(key, row);
}

function topGroups(orders, window, pick) {
    const map = new Map();
    orders.forEach((order) => {
        if (!countsAsRevenue(order.status)) return;
        if (!inWindow(order.created_at, window.start, window.end)) return;
        (Array.isArray(order.items) ? order.items : []).forEach((item) => {
            addGroup(map, pick(item), lineUnits(item), lineRevenue(item));
        });
    });
    return [...map.values()].sort((a, b) => b.revenue - a.revenue || b.units - a.units || a.name.localeCompare(b.name));
}

function topProducts(orders, window, products) {
    const names = new Map((products || []).map((product) => [product.id, product.name]));
    const labels = new Map();
    orders.forEach((order) => {
        (Array.isArray(order.items) ? order.items : []).forEach((item) => {
            if (item && item.id && item.name && !labels.has(item.id)) labels.set(item.id, item.name);
        });
    });
    const rows = topGroups(orders, window, (item) => item && (item.id || item.name));
    return rows.slice(0, 5).map((row) => ({
        id: row.name,
        name: names.get(row.name) || labels.get(row.name) || row.name,
        units: row.units,
        revenue: row.revenue,
    }));
}

function quietProducts(orders, window, products) {
    const units = new Map();
    orders.forEach((order) => {
        if (!countsAsRevenue(order.status)) return;
        if (!inWindow(order.created_at, window.start, window.end)) return;
        (Array.isArray(order.items) ? order.items : []).forEach((item) => {
            const id = item && item.id;
            if (!id) return;
            units.set(id, (units.get(id) || 0) + lineUnits(item));
        });
    });
    const live = (products || []).filter((product) => product.published && !product.archived);
    const ranked = live.map((product) => ({
        id: product.id,
        name: product.name,
        image: product.image || '',
        price: product.price,
        units: units.get(product.id) || 0,
    })).sort((a, b) => a.units - b.units || a.name.localeCompare(b.name));
    const unsold = ranked.filter((product) => product.units === 0);
    if (unsold.length) return unsold.slice(0, 6).map((product) => ({ ...product, reason: 'unsold' }));
    if (ranked.length < 2) return [];
    const top = ranked[ranked.length - 1].units;
    const low = ranked.filter((product) => product.units * 2 < top).slice(0, 4);
    return low.map((product) => ({ ...product, reason: 'low' }));
}

function recentOrders(orders) {
    return orders.slice().sort((a, b) => {
        const ta = parseSqlUtc(a.created_at);
        const tb = parseSqlUtc(b.created_at);
        const delta = (tb ? tb.getTime() : 0) - (ta ? ta.getTime() : 0);
        if (delta) return delta;
        return Number(b.id) - Number(a.id);
    }).slice(0, 6).map((order) => ({
        id: order.id,
        number: `KT-${String(order.id).padStart(4, '0')}`,
        customerName: order.customer_name || '',
        status: order.status,
        totalZmw: orderTotal(order),
        createdAt: order.created_at,
        countsAsRevenue: countsAsRevenue(order.status),
    }));
}

function asTarget(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.round(n);
}

function computeAnalytics({
    orders = [],
    users = [],
    products = [],
    settings = {},
    range = 'month',
    from,
    to,
    now = new Date(),
} = {}) {
    const window = resolveRange(range, { from, to, now });
    const month = calendarWindow(now, 'month');
    const year = calendarWindow(now, 'year');
    const monthNow = sumRevenue(orders, month.start, month.end);
    const monthPrev = sumRevenue(orders, month.previousStart, month.previousEnd);
    const yearNow = sumRevenue(orders, year.start, year.end);
    const yearPrev = sumRevenue(orders, year.previousStart, year.previousEnd);
    const current = sumRevenue(orders, window.start, window.end);
    const previous = sumRevenue(orders, window.previousStart, window.previousEnd);
    const repeatNow = repeatRate(orders, window.start, window.end);
    const repeatPrev = repeatRate(orders, window.previousStart, window.previousEnd);
    const left = daysLeft(now);
    const versus = spanLabel(window.previousStart, window.previousEnd, now);

    return {
        currency: 'ZMW',
        revenueRule: REVENUE_RULE,
        generatedAt: now.toISOString(),
        range: {
            key: window.key,
            from: dateKey(lusakaParts(window.start).y, lusakaParts(window.start).m, lusakaParts(window.start).d),
            to: dateKey(lusakaParts(window.end).y, lusakaParts(window.end).m, lusakaParts(window.end).d),
            label: window.label,
            versus,
            bucket: window.bucket,
        },
        kpis: {
            revenueMonth: metric(monthNow.revenue, monthPrev.revenue, {
                versus: spanLabel(month.previousStart, month.previousEnd, now),
            }),
            revenueYear: metric(yearNow.revenue, yearPrev.revenue, {
                versus: spanLabel(year.previousStart, year.previousEnd, now),
            }),
            orders: metric(current.placed, previous.placed, {
                counted: current.counted,
                previousCounted: previous.counted,
                versus,
            }),
            averageOrderValue: metric(average(current.revenue, current.counted), average(previous.revenue, previous.counted), {
                versus,
            }),
            newCustomers: metric(newCustomers(users, window.start, window.end), newCustomers(users, window.previousStart, window.previousEnd), {
                versus,
            }),
            totalCustomers: metric(customersAsOf(users, window.end), customersAsOf(users, window.previousEnd), {
                versus,
            }),
            repeatRate: {
                current: repeatNow.rate,
                previous: repeatPrev.rate,
                changePts: repeatNow.rate == null || repeatPrev.rate == null
                    ? null
                    : round1(repeatNow.rate - repeatPrev.rate),
                buyers: repeatNow.buyers,
                repeatBuyers: repeatNow.repeatBuyers,
                versus,
            },
        },
        targets: {
            monthly: {
                ...targetBlock(asTarget(settings.monthlyTargetZmw), monthNow.revenue, left.month),
                label: month.label,
            },
            yearly: {
                ...targetBlock(asTarget(settings.yearlyTargetZmw), yearNow.revenue, left.year),
                label: year.label,
            },
        },
        series: buildSeries(orders, window, window.bucket),
        statuses: statusCounts(orders, window),
        topProducts: topProducts(orders, window, products),
        byColour: topGroups(orders, window, (item) => item && (item.color || item.colour)).slice(0, 6),
        bySize: topGroups(orders, window, (item) => item && item.size).slice(0, 6),
        recentOrders: recentOrders(orders),
        quietProducts: quietProducts(orders, window, products),
    };
}

function summarizeCustomers(users, orders) {
    const stats = new Map();
    (orders || []).forEach((order) => {
        if (order.user_id == null || order.user_id === '') return;
        const id = Number(order.user_id);
        const row = stats.get(id) || { orderCount: 0, totalSpentZmw: 0, lastOrderAt: null };
        row.orderCount += 1;
        if (countsAsRevenue(order.status)) row.totalSpentZmw += orderTotal(order);
        const created = parseSqlUtc(order.created_at);
        const last = parseSqlUtc(row.lastOrderAt);
        if (created && (!last || created > last)) row.lastOrderAt = order.created_at;
        stats.set(id, row);
    });

    return (users || []).map((user) => {
        const row = stats.get(Number(user.id)) || { orderCount: 0, totalSpentZmw: 0, lastOrderAt: null };
        return {
            id: user.id,
            name: user.name || '',
            email: user.email || '',
            phone: user.phone || '',
            createdAt: user.created_at || null,
            staff: Boolean(user.is_admin),
            orderCount: row.orderCount,
            totalSpentZmw: row.totalSpentZmw,
            lastOrderAt: row.lastOrderAt,
        };
    }).sort((a, b) => b.totalSpentZmw - a.totalSpentZmw || a.name.localeCompare(b.name));
}

module.exports = {
    REVENUE_STATUSES,
    REVENUE_RULE,
    STATUSES,
    countsAsRevenue,
    computeAnalytics,
    summarizeCustomers,
    resolveRange,
};
