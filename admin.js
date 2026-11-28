/* ============================================================
   KRINT TUFWALE: admin.js (seller orders page)
   ============================================================ */
(() => {
    const TOKEN_KEY = 'kt_admin_token';   // passphrase sessions
    const ACCOUNT_KEY = 'kt_token';       // same key the shop uses

    const $ = (id) => document.getElementById(id);
    const loginBox = $('adminLogin');
    const loginForm = $('adminLoginForm');
    const accountForm = $('adminAccountForm');
    const loginStatus = $('adminLoginStatus');
    const passwordInput = $('adminPassword');
    const ordersBox = $('adminOrders');
    const desk = $('adminDesk');
    const actions = $('adminActions');
    const filtersEl = $('adminFilters');
    const listEl = $('adminList');
    const statusEl = $('adminStatus');
    const updatedEl = $('adminUpdated');

    let orders = [];
    let statuses = [];
    let filter = 'all';

    /* ---------- helpers ---------- */

    // Escape anything a customer typed before it goes into innerHTML
    function esc(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    const formatZMW = (n) => `ZMW ${Number(n).toLocaleString('en-US')}`;
    const ref = (id) => `KT-${String(id).padStart(4, '0')}`;
    const STATUS_LABELS = {
        all: 'All',
        pending: 'Pending',
        confirmed: 'Confirmed',
        awaiting_payment: 'Awaiting payment',
        paid: 'Paid',
        delivered: 'Delivered',
        cancelled: 'Cancelled',
    };
    const label = (s) => STATUS_LABELS[s] || (s.charAt(0).toUpperCase() + s.slice(1));

    // Google Maps URLs need no API key
    function mapLinks(o) {
        if (o.delivery_lat == null || o.delivery_lng == null) return '';
        const point = `${Number(o.delivery_lat)},${Number(o.delivery_lng)}`;
        return `<p><a href="https://www.google.com/maps/search/?api=1&query=${point}" target="_blank" rel="noopener">Open map pin</a>`
            + ` · <a href="https://www.google.com/maps/dir/?api=1&destination=${point}" target="_blank" rel="noopener">Directions</a></p>`;
    }
    function waLink(phone) {
        let digits = String(phone || '').replace(/\D/g, '');
        if (digits.startsWith('0')) digits = '260' + digits.slice(1);
        return digits.length >= 11 ? `https://wa.me/${digits}` : null;
    }

    // SQLite stores UTC without a marker; show it in the seller's local time
    function fmtDate(sqlDate) {
        const d = new Date(String(sqlDate).replace(' ', 'T') + 'Z');
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleString('en-GB', {
            day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
        });
    }

    function setText(el, message) {
        el.textContent = message;
        el.hidden = !message;
    }

    /* ---------- api ---------- */

    function currentToken() {
        return sessionStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(ACCOUNT_KEY) || '';
    }

    async function api(path, options = {}) {
        const token = currentToken();
        let res;
        try {
            res = await fetch(`${API_BASE}${path}`, {
                ...options,
                headers: {
                    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
            });
        } catch (err) {
            throw new Error('Could not reach the server.');
        }

        let data = {};
        try { data = await res.json(); } catch (err) { /* empty body */ }

        if (res.status === 401 && token) {
            signOut('Your session expired. Please sign in again.');
            throw new Error('Session expired.');
        }
        if (!res.ok) throw new Error(data.error || 'Something went wrong.');
        return data;
    }

    /* ---------- views ---------- */

    function signOut(message = '') {
        sessionStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem(ACCOUNT_KEY);
        orders = [];
        if (desk) desk.hidden = true;
        ordersBox.hidden = true;
        actions.hidden = true;
        loginBox.hidden = false;
        window.KTAdmin.ready = false;
        document.title = 'Seller | Krint Tufwale';
        setText(loginStatus, message);
    }

    function renderFilters() {
        const tabs = ['all', ...statuses];
        filtersEl.innerHTML = tabs.map((s) => {
            const count = s === 'all' ? orders.length : orders.filter((o) => o.status === s).length;
            return `<button type="button" class="admin-filter${s === filter ? ' active' : ''}" data-filter="${s}">
                        ${label(s)}<span>${count}</span>
                    </button>`;
        }).join('');

        // A pinned tab then shows how many orders are waiting
        const pending = orders.filter((o) => o.status === 'pending').length;
        document.title = pending ? `(${pending}) Orders | Krint Tufwale` : 'Orders | Krint Tufwale';
    }

    function orderCard(o) {
        const wa = waLink(o.phone);
        const lines = o.items.map((i) => `
            <li>
                <span>${esc(i.name)} <em>× ${i.qty}</em><small class="admin-line-variants">${i.size ? `Size: ${esc(i.size)}` : ""}${i.size && i.color ? " · " : ""}${i.color ? `Colour: ${esc(i.color)}` : ""}</small></span>
                <span>${formatZMW(i.lineTotalZmw)}</span>
            </li>`).join('');
        const options = statuses.map((s) =>
            `<option value="${s}"${s === o.status ? ' selected' : ''}>${label(s)}</option>`
        ).join('');

        return `
        <article class="admin-order" data-id="${o.id}" data-status="${esc(o.status)}">
            <div class="admin-order-head">
                <div>
                    <h2>${ref(o.id)}</h2>
                    <p class="admin-muted">${esc(fmtDate(o.created_at))}</p>
                </div>
                <select data-action="status" aria-label="Order status">${options}</select>
            </div>
            <div class="admin-order-body">
                <div class="admin-customer">
                    <p><strong>${esc(o.customer_name)}</strong></p>
                    <p><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></p>
                    <p>${esc(o.phone || '—')}${wa ? ` · <a href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</p>
                    <p class="admin-address">${esc(o.delivery_address || 'No address on file')}</p>
                    ${mapLinks(o)}
                </div>
                <ul class="admin-lines">${lines}</ul>
            </div>
            ${window.KTAdminPayments ? KTAdminPayments.block(o) : ''}
            <div class="admin-order-foot">
                <span>Total</span>
                <strong>${formatZMW(o.total_zmw)}</strong>
            </div>
        </article>`;
    }

    function renderList() {
        listEl.removeAttribute('aria-busy');
        const shown = filter === 'all' ? orders : orders.filter((o) => o.status === filter);
        listEl.innerHTML = shown.length
            ? shown.map(orderCard).join('')
            : '<p class="admin-empty">No orders here yet.</p>';
    }

    async function load({ quiet = false } = {}) {
        if (!quiet && listEl && !listEl.querySelector('.admin-order') && window.KTUX) {
            KTUX.fillSkeleton(listEl, 3, 'orders', 'Loading orders…');
        }
        const data = await api('/admin/orders');
        orders = data.orders;
        statuses = data.statuses;

        // Don't rebuild the list under the seller's cursor while a dropdown is open
        if (quiet && listEl.contains(document.activeElement)) return;

        renderFilters();
        renderList();
        if (window.KTAdminPayments) {
            KTAdminPayments.bind(listEl, api);
            KTAdminPayments.revenue(data.revenue_zmw);
        }
        updatedEl.textContent = `Updated ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
        setText(statusEl, '');
    }

    function showDesk(which) {
        const products = which !== 'orders';
        $('adminProducts').hidden = !products;
        ordersBox.hidden = products;
        $('deskProducts').setAttribute('aria-selected', String(products));
        $('deskOrders').setAttribute('aria-selected', String(!products));
    }

    async function start() {
        loginBox.hidden = true;
        if (desk) desk.hidden = false;
        ordersBox.hidden = true;
        actions.hidden = false;
        showDesk('products');
        window.KTAdmin.ready = true;
        if (window.KTAdminPayments) KTAdminPayments.mountSettings(api);
        document.dispatchEvent(new Event('kt-admin-ready'));
        try {
            await load();
        } catch (err) {
            if (!loginBox.hidden) return;   // signOut() already took over
            if (window.KTUX) KTUX.clearSkeleton(listEl);
            setText(statusEl, err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        }
    }

    /* ---------- events ---------- */

    accountForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        setText(loginStatus, '');
        const email = $('adminEmail').value.trim();
        const password = $('adminAccountPassword').value;
        if (!email || !password) {
            setText(loginStatus, 'Enter the email and password for an admin account.');
            return;
        }
        const button = accountForm.querySelector('button[type="submit"]');
        if (window.KTUX) KTUX.busy(button, true, 'Signing in…');
        try {
            const res = await fetch(`${API_BASE}/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                const message = data.error || 'Could not sign in.';
                setText(loginStatus, message);
                if (window.KTUX) KTUX.toast(message, { type: 'error' });
                return;
            }
            sessionStorage.setItem(ACCOUNT_KEY, data.token);
            sessionStorage.removeItem(TOKEN_KEY);
            $('adminAccountPassword').value = '';
            const session = await fetch(`${API_BASE}/admin/session`, {
                headers: { Authorization: `Bearer ${data.token}` },
            });
            if (session.status === 403) {
                window.location.replace('/index.html');
                return;
            }
            if (!session.ok) {
                setText(loginStatus, 'Could not open the seller desk.');
                if (window.KTUX) KTUX.toast('Could not open the seller desk.', { type: 'error' });
                return;
            }
            await start();
        } catch (err) {
            setText(loginStatus, 'Could not reach the server.');
            if (window.KTUX) KTUX.toast("The store didn't respond. Please try again.", { type: 'error' });
        } finally {
            if (window.KTUX) KTUX.busy(button, false);
        }
    });

    $('deskProducts').addEventListener('click', () => showDesk('products'));
    $('deskOrders').addEventListener('click', () => showDesk('orders'));

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        setText(loginStatus, '');

        if (!passwordInput.value) {
            setText(loginStatus, 'Enter the password.');
            return;
        }

        const button = loginForm.querySelector('button[type="submit"]');
        if (window.KTUX) KTUX.busy(button, true, 'Signing in…');
        try {
            const { token } = await api('/admin/login', {
                method: 'POST',
                body: JSON.stringify({ password: passwordInput.value }),
            });
            sessionStorage.setItem(TOKEN_KEY, token);
            passwordInput.value = '';
            await start();
        } catch (err) {
            setText(loginStatus, err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        } finally {
            if (window.KTUX) KTUX.busy(button, false);
        }
    });

    filtersEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-filter]');
        if (!btn) return;
        filter = btn.dataset.filter;
        renderFilters();
        renderList();
    });

    listEl.addEventListener('change', async (e) => {
        const select = e.target.closest('select[data-action="status"]');
        if (!select) return;

        const card = select.closest('.admin-order');
        const id = card.dataset.id;
        const previous = card.dataset.status;
        const next = select.value;

        select.disabled = true;
        try {
            await api(`/admin/orders/${id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: next }),
            });
            card.dataset.status = next;
            const order = orders.find((o) => String(o.id) === id);
            if (order) order.status = next;
            renderFilters();
            if (filter !== 'all' && filter !== next) renderList();   // it no longer belongs in this tab
            if (window.KTUX) KTUX.toast('Order updated.', { type: 'success' });
        } catch (err) {
            select.value = previous;
            setText(statusEl, err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        } finally {
            select.disabled = false;
        }
    });

    $('adminRefresh').addEventListener('click', () => {
        load().catch((err) => {
            if (window.KTUX) KTUX.clearSkeleton(listEl);
            setText(statusEl, err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        });
    });

    $('adminSignOut').addEventListener('click', () => signOut());

    document.addEventListener('kt-orders-reload', () => {
        load().catch((err) => {
            setText(statusEl, err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        });
    });

    // Pick up new orders without a manual refresh
    setInterval(() => {
        if (!document.hidden && currentToken()) {
            load({ quiet: true }).catch(() => {});
        }
    }, 60 * 1000);

    window.KTAdmin = { api, esc, formatZMW, ready: false };

    if (currentToken()) {
        fetch(`${API_BASE}/admin/session`, { headers: { Authorization: `Bearer ${currentToken()}` } })
            .then(async (res) => {
                if (res.status === 403) {
                    window.location.replace('/index.html');
                    return;
                }
                if (res.ok) await start();
            })
            .catch(() => {});
    }
})();