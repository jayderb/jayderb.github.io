/* ============================================================
   KRINT TUFWALE: admin.js
   Seller desk shell, sign-in, and the orders table.
   ============================================================ */
(() => {
    const TOKEN_KEY = 'kt_admin_token';
    const ACCOUNT_KEY = 'kt_token';

    const $ = (id) => document.getElementById(id);
    const loginBox = $('adminLogin');
    const loginForm = $('adminLoginForm');
    const accountForm = $('adminAccountForm');
    const loginStatus = $('adminLoginStatus');
    const passwordInput = $('adminPassword');
    const app = $('deskApp');
    const filtersEl = $('adminFilters');
    const listEl = $('adminList');
    const statusEl = $('adminStatus');
    const updatedEl = $('adminUpdated');
    const drawer = $('orderDrawer');
    const drawerBody = $('drawerBody');

    const TITLES = {
        dashboard: ['Overview', 'Dashboard'],
        orders: ['Fulfilment', 'Orders'],
        products: ['Catalogue', 'Products'],
        customers: ['Accounts', 'Customers'],
        targets: ['Goals', 'Targets'],
    };

    let orders = [];
    let statuses = [];
    let filter = 'all';
    let query = '';
    let active = 'dashboard';
    let openId = null;
    let ordersLoaded = false;

    function esc(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    const formatZMW = (n) => `ZMW ${Number(n || 0).toLocaleString('en-US')}`;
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
    const label = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';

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

    function fmtDate(sqlDate) {
        const d = new Date(String(sqlDate).replace(' ', 'T') + 'Z');
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleString('en-GB', {
            day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
        });
    }

    function setText(el, message) {
        if (!el) return;
        el.textContent = message;
        el.hidden = !message;
    }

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

    function closeMenu() {
        $('deskSide').classList.remove('is-open');
        $('deskScrim').hidden = true;
    }

    function showView(name) {
        if (!TITLES[name]) return;
        active = name;
        Object.keys(TITLES).forEach((view) => {
            const section = $('view' + view.charAt(0).toUpperCase() + view.slice(1));
            if (section) section.hidden = view !== name;
        });
        document.querySelectorAll('.desk-nav [data-view]').forEach((button) => {
            button.setAttribute('aria-current', button.dataset.view === name ? 'page' : 'false');
        });
        $('deskKicker').textContent = TITLES[name][0];
        $('deskTitle').textContent = TITLES[name][1];
        $('deskRange').hidden = name !== 'dashboard';
        closeMenu();
        if (name === 'orders') {
            const pending = orders.filter((order) => order.status === 'pending').length;
            document.title = pending ? `(${pending}) Orders | Krint Tufwale` : 'Orders | Krint Tufwale';
        } else {
            document.title = `${TITLES[name][1]} | Krint Tufwale`;
        }
        document.dispatchEvent(new CustomEvent('kt-admin-view', { detail: name }));
    }

    function signOut(message = '') {
        sessionStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem(ACCOUNT_KEY);
        orders = [];
        ordersLoaded = false;
        openId = null;
        if (drawer) drawer.hidden = true;
        if (app) app.hidden = true;
        loginBox.hidden = false;
        window.KTAdmin.ready = false;
        document.title = 'Seller | Krint Tufwale';
        setText(loginStatus, message);
    }

    function shownOrders() {
        const q = query.trim().toLowerCase();
        return orders.filter((order) => {
            if (filter !== 'all' && order.status !== filter) return false;
            if (!q) return true;
            const hay = `${ref(order.id)} ${order.customer_name || ''} ${order.email || ''} ${order.phone || ''}`.toLowerCase();
            return hay.includes(q);
        });
    }

    function renderFilters() {
        const tabs = ['all', ...statuses];
        filtersEl.innerHTML = tabs.map((status) => {
            const count = status === 'all' ? orders.length : orders.filter((order) => order.status === status).length;
            return `<button type="button" class="${status === filter ? 'active' : ''}" data-filter="${status}">${label(status)}<span>${count}</span></button>`;
        }).join('');
        if (active === 'orders') {
            const pending = orders.filter((order) => order.status === 'pending').length;
            document.title = pending ? `(${pending}) Orders | Krint Tufwale` : 'Orders | Krint Tufwale';
        }
    }

    function orderRows(list) {
        if (!list.length) {
            const emptySearch = query || filter !== 'all';
            return `<div class="desk-empty">
                <p class="desk-kicker">Orders</p>
                <h2>${emptySearch ? 'Nothing matches' : 'No orders yet'}</h2>
                <p>${emptySearch
                    ? 'Try another name, email or status.'
                    : 'When a customer checks out, the order lands here with its address and pieces.'}</p>
            </div>`;
        }
        const rows = list.map((order) => `
            <tr>
                <td class="desk-num"><strong>${ref(order.id)}</strong></td>
                <td>
                    <strong>${esc(order.customer_name)}</strong>
                    <small class="desk-note">${esc(order.email || '')}</small>
                </td>
                <td>${esc(fmtDate(order.created_at))}</td>
                <td><span class="desk-pill" data-status="${esc(order.status)}">${label(order.status)}</span></td>
                <td class="desk-num">${formatZMW(order.total_zmw)}</td>
                <td><button type="button" class="desk-row-btn" data-open="${order.id}">View</button></td>
            </tr>`).join('');
        return `<div class="desk-table-wrap"><table class="desk-table">
            <thead><tr><th>Order</th><th>Customer</th><th>Placed</th><th>Status</th><th>Total</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
        </table></div>`;
    }

    function drawerHtml(order) {
        const wa = waLink(order.phone);
        const lines = (order.items || []).map((item) => `
            <li>
                <span>${esc(item.name)} <em>× ${esc(item.qty)}</em>
                    <small>${item.size ? `Size: ${esc(item.size)}` : ''}${item.size && item.color ? ' · ' : ''}${item.color ? `Colour: ${esc(item.color)}` : ''}</small>
                </span>
                <span class="desk-num">${formatZMW(item.lineTotalZmw)}</span>
            </li>`).join('');
        const options = statuses.map((status) =>
            `<option value="${status}"${status === order.status ? ' selected' : ''}>${label(status)}</option>`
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
            <p class="desk-kicker">${esc(fmtDate(order.created_at))}</p>
            <h2 id="drawerTitle">${ref(order.id)}</h2>
            <p><span class="desk-pill" data-status="${esc(order.status)}">${label(order.status)}</span></p>
            <label class="desk-field">Status
                <select data-action="status" data-id="${order.id}" aria-label="Order status">${options}</select>
            </label>
            <p><strong>${esc(order.customer_name)}</strong><br>
                <a href="mailto:${esc(order.email)}">${esc(order.email)}</a><br>
                ${esc(order.phone || '—')}${wa ? ` · <a href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
            </p>
            <p>${esc(order.delivery_address || 'No address on file')}</p>
            ${mapLinks(order)}
            <ul class="desk-order-lines">${lines}</ul>
            <p><span class="desk-note">Total</span><br><strong class="desk-num">${formatZMW(order.total_zmw)}</strong></p>`;
    }

    function renderList() {
        listEl.removeAttribute('aria-busy');
        listEl.innerHTML = orderRows(shownOrders());
        if (openId != null) {
            const order = orders.find((item) => String(item.id) === String(openId));
            if (order) drawerBody.innerHTML = drawerHtml(order);
        }
    }

    function openDrawer(id) {
        const order = orders.find((item) => String(item.id) === String(id));
        if (!order) return;
        openId = order.id;
        drawerBody.innerHTML = drawerHtml(order);
        drawer.hidden = false;
        $('drawerClose').focus();
    }

    function closeDrawer() {
        openId = null;
        drawer.hidden = true;
    }

    async function loadOrders({ quiet = false } = {}) {
        if (!quiet && listEl && !listEl.querySelector('table') && window.KTUX) {
            KTUX.fillSkeleton(listEl, 3, 'orders', 'Loading orders…');
        }
        const data = await api('/admin/orders');
        orders = data.orders || [];
        statuses = data.statuses || [];
        ordersLoaded = true;
        if (quiet && (listEl.contains(document.activeElement) || drawer.contains(document.activeElement))) return;
        renderFilters();
        renderList();
        if (window.KTAdminPayments) {
            KTAdminPayments.bind(listEl, api);
            KTAdminPayments.revenue(data.revenue_zmw);
        }
        updatedEl.textContent = `Updated ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
        setText(statusEl, '');
    }

    async function ensureOrders() {
        if (ordersLoaded) return;
        try {
            await loadOrders();
        } catch (err) {
            if (!loginBox.hidden) return;
            if (window.KTUX) KTUX.clearSkeleton(listEl);
            setText(statusEl, err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        }
    }

    async function start() {
        loginBox.hidden = true;
        app.hidden = false;
        window.KTAdmin.ready = true;
        if (window.KTAdminPayments) KTAdminPayments.mountSettings(api);
        document.dispatchEvent(new Event('kt-admin-ready'));
        try {
            const session = await api('/admin/session');
            $('deskWho').textContent = session.email || 'Seller';
        } catch (err) {
            if (!loginBox.hidden) return;
        }
        showView('dashboard');
        document.dispatchEvent(new Event('kt-admin-ready'));
    }

    accountForm.addEventListener('submit', async (event) => {
        event.preventDefault();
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

    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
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

    document.querySelectorAll('.desk-nav [data-view]').forEach((button) => {
        button.addEventListener('click', () => showView(button.dataset.view));
    });

    $('deskMenu').addEventListener('click', () => {
        $('deskSide').classList.add('is-open');
        $('deskScrim').hidden = false;
    });
    $('deskScrim').addEventListener('click', closeMenu);

    filtersEl.addEventListener('click', (event) => {
        const button = event.target.closest('[data-filter]');
        if (!button) return;
        filter = button.dataset.filter;
        renderFilters();
        renderList();
    });

    $('orderSearch').addEventListener('input', () => {
        query = $('orderSearch').value;
        renderList();
    });

    listEl.addEventListener('click', (event) => {
        const button = event.target.closest('[data-open]');
        if (!button) return;
        openDrawer(button.dataset.open);
    });

    drawerBody.addEventListener('change', async (event) => {
        const select = event.target.closest('select[data-action="status"]');
        if (!select) return;
        const id = select.dataset.id;
        const order = orders.find((item) => String(item.id) === String(id));
        const previous = order ? order.status : select.value;
        select.disabled = true;
        try {
            await api(`/admin/orders/${id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: select.value }),
            });
            if (order) order.status = select.value;
            renderFilters();
            renderList();
            if (window.KTUX) KTUX.toast('Order updated.', { type: 'success' });
        } catch (err) {
            select.value = previous;
            setText(statusEl, err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        } finally {
            select.disabled = false;
        }
    });

    $('drawerClose').addEventListener('click', closeDrawer);
    $('drawerScrim').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && drawer && !drawer.hidden) closeDrawer();
    });

    $('adminRefresh').addEventListener('click', () => {
        if (active === 'orders') {
            loadOrders().catch((err) => {
                if (window.KTUX) KTUX.clearSkeleton(listEl);
                setText(statusEl, err.message);
                if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
            });
            return;
        }
        document.dispatchEvent(new CustomEvent('kt-admin-refresh', { detail: active }));
    });

    $('adminSignOut').addEventListener('click', () => signOut());

    document.addEventListener('kt-orders-reload', () => {
        load().catch((err) => {
            setText(statusEl, err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        });
    });

    // Pick up new orders without a manual refresh
    document.addEventListener('kt-admin-view', (event) => {
        if (event.detail === 'orders') ensureOrders();
    });

    setInterval(() => {
        if (document.hidden || !currentToken() || !window.KTAdmin.ready) return;
        if (active === 'orders') loadOrders({ quiet: true }).catch(() => {});
        else document.dispatchEvent(new CustomEvent('kt-admin-refresh', { detail: active }));
    }, 60 * 1000);

    window.KTAdmin = { api, esc, formatZMW, ready: false, showView };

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
