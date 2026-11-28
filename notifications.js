/* ============================================================
   KRINT TUFWALE — notifications.js
   Bell in the site header for the signed-in shopper.

   Polls GET /api/notifications/unread about every 45 seconds
   while the tab is visible. Hidden tabs wait. Errors back off
   so a sleeping API is not hammered. The unread request is
   marked quiet in ux.js so it does not flash the progress bar.
   ============================================================ */

(() => {
    if (typeof KTAuth === "undefined") return;

    const BASE_MS = 45000;
    const MAX_MS = 5 * 60 * 1000;
    const ALERTS_KEY = "kt_browser_alerts";

    let root = null;
    let button = null;
    let badge = null;
    let panel = null;
    let list = null;
    let empty = null;
    let alertsButton = null;
    let timer = null;
    let delay = BASE_MS;
    let polling = false;
    let lastUnread = null;
    let seen = new Set();
    let primed = false;
    let open = false;

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, (character) => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;",
        }[character]));
    }

    function safeOrderHref(item) {
        const id = Number(item && item.order_id);
        if (!Number.isInteger(id) || id < 1) return "/profile.html";
        return `/order.html?id=${id}`;
    }

    function bellMarkup() {
        return `
            <div class="kt-bell" data-kt-bell hidden>
                <button type="button" class="kt-bell-btn" aria-label="Notifications" aria-haspopup="true" aria-expanded="false">
                    <i class="fa-solid fa-bell" aria-hidden="true"></i>
                    <span class="kt-bell-badge" hidden>0</span>
                </button>
                <div class="kt-bell-panel" hidden>
                    <div class="kt-bell-head">
                        <span>Notifications</span>
                        <button type="button" data-bell-read-all>Mark all read</button>
                    </div>
                    <ul class="kt-bell-list"></ul>
                    <p class="kt-bell-empty" hidden>You're up to date.</p>
                    <button type="button" class="kt-bell-enable" data-bell-enable>Turn on browser alerts</button>
                </div>
            </div>
        `;
    }

    function mount() {
        root = document.querySelector("[data-kt-bell]");
        const icons = document.querySelector("header .icons");
        if (!root && icons) {
            const holder = document.createElement("div");
            holder.innerHTML = bellMarkup();
            const account = icons.querySelector('a[aria-label="User account"], a.account-active');
            root = holder.firstElementChild;
            if (account) icons.insertBefore(root, account);
            else icons.appendChild(root);
        }
        if (!root) return false;
        button = root.querySelector(".kt-bell-btn");
        badge = root.querySelector(".kt-bell-badge");
        panel = root.querySelector(".kt-bell-panel");
        list = root.querySelector(".kt-bell-list");
        empty = root.querySelector(".kt-bell-empty");
        alertsButton = root.querySelector("[data-bell-enable]");
        return Boolean(button && panel && list);
    }

    function paintBadge(unread) {
        if (!badge || !button) return;
        const count = Math.max(0, Number(unread) || 0);
        if (!count) {
            badge.hidden = true;
            badge.textContent = "0";
            button.setAttribute("aria-label", "Notifications");
            return;
        }
        badge.hidden = false;
        badge.textContent = count > 9 ? "9+" : String(count);
        button.setAttribute("aria-label", `Notifications, ${count} unread`);
    }

    function setOpen(next) {
        open = next;
        if (!panel || !button) return;
        panel.hidden = !open;
        button.setAttribute("aria-expanded", open ? "true" : "false");
        if (open) loadList({ toastNew: false });
    }

    function alertsEnabled() {
        try {
            return localStorage.getItem(ALERTS_KEY) === "1"
                && typeof Notification !== "undefined"
                && Notification.permission === "granted";
        } catch (err) {
            return false;
        }
    }

    function paintAlertsButton() {
        if (!alertsButton) return;
        if (typeof Notification === "undefined") {
            alertsButton.hidden = true;
            return;
        }
        alertsButton.hidden = false;
        if (Notification.permission === "denied") {
            alertsButton.textContent = "Browser alerts are blocked";
            alertsButton.disabled = true;
            return;
        }
        alertsButton.disabled = false;
        alertsButton.textContent = alertsEnabled() ? "Browser alerts are on" : "Turn on browser alerts";
    }

    function browserAlert(item) {
        if (!alertsEnabled()) return;
        try {
            const note = new Notification(item.title || "Krint Tufwale", {
                body: item.body || "",
                tag: `kt-${item.id}`,
            });
            note.onclick = () => {
                window.focus();
                location.href = safeOrderHref(item);
            };
        } catch (err) { /* the tab can still show the toast */ }
    }

    function announce(item) {
        const payment = item.highlight || item.type === "payment_request" || item.type === "payment_rejected";
        const message = payment ? `${item.title}. ${item.body}` : `${item.title}. ${item.body}`;
        if (window.KTUX) KTUX.toast(message, { type: payment ? "payment" : "info" });
        browserAlert(item);
    }

    function renderList(items) {
        if (!list) return;
        const rows = Array.isArray(items) ? items : [];
        if (empty) empty.hidden = rows.length > 0;
        list.innerHTML = rows.map((item) => {
            const payment = item.highlight || item.type === "payment_request" || item.type === "payment_rejected";
            return `
                <li class="kt-bell-item${item.read ? "" : " is-unread"}${payment ? " is-payment" : ""}">
                    <a href="${escapeHtml(safeOrderHref(item))}" data-notice-id="${escapeHtml(item.id)}">
                        <strong>${escapeHtml(item.title)}</strong>
                        <span>${escapeHtml(item.body)}</span>
                    </a>
                </li>
            `;
        }).join("");
    }

    async function loadList({ toastNew }) {
        const res = await KTAuth.authFetch(`${API_BASE}/notifications?limit=20`);
        if (res.status === 401) {
            stop();
            return null;
        }
        if (!res.ok) throw new Error("list");
        const data = await res.json();
        const items = Array.isArray(data.notifications) ? data.notifications : [];
        if (toastNew) {
            items.filter((item) => !item.read && !seen.has(item.id)).forEach(announce);
        }
        items.forEach((item) => seen.add(item.id));
        renderList(items);
        paintBadge(data.unread);
        lastUnread = Number(data.unread) || 0;
        return data;
    }

    function schedule() {
        clearTimeout(timer);
        if (!polling) return;
        timer = setTimeout(tick, delay);
    }

    async function tick() {
        if (!polling) return;
        if (document.hidden) {
            schedule();
            return;
        }
        try {
            const res = await KTAuth.authFetch(`${API_BASE}/notifications/unread`);
            if (res.status === 401) {
                stop();
                return;
            }
            if (!res.ok) throw new Error("unread");
            const data = await res.json();
            const unread = Number(data.unread) || 0;
            paintBadge(unread);
            if (primed && lastUnread != null && unread > lastUnread) {
                await loadList({ toastNew: true });
            } else {
                lastUnread = unread;
            }
            primed = true;
            delay = BASE_MS;
        } catch (err) {
            delay = Math.min(delay * 2, MAX_MS);
        }
        schedule();
    }

    function stop() {
        polling = false;
        clearTimeout(timer);
        if (root) root.hidden = true;
        setOpen(false);
    }

    async function start() {
        if (!KTAuth.isLoggedIn()) {
            stop();
            return;
        }
        if (!mount()) return;
        root.hidden = false;
        paintAlertsButton();
        polling = true;
        delay = BASE_MS;
        try {
            await loadList({ toastNew: false });
            primed = true;
        } catch (err) {
            delay = Math.min(BASE_MS * 2, MAX_MS);
        }
        schedule();
    }

    function onVisibility() {
        if (!polling) return;
        if (document.hidden) {
            clearTimeout(timer);
            return;
        }
        delay = BASE_MS;
        tick();
    }

    document.addEventListener("click", (event) => {
        if (!root || root.hidden) return;
        if (event.target.closest("[data-bell-read-all]")) {
            event.preventDefault();
            KTAuth.authFetch(`${API_BASE}/notifications/read-all`, { method: "POST" })
                .then(async (res) => {
                    if (!res.ok) return;
                    lastUnread = 0;
                    paintBadge(0);
                    await loadList({ toastNew: false });
                })
                .catch(() => {});
            return;
        }
        if (event.target.closest("[data-bell-enable]")) {
            event.preventDefault();
            if (typeof Notification === "undefined") return;
            Notification.requestPermission().then((permission) => {
                try {
                    if (permission === "granted") localStorage.setItem(ALERTS_KEY, "1");
                    else localStorage.removeItem(ALERTS_KEY);
                } catch (err) { /* private mode can block storage */ }
                paintAlertsButton();
            }).catch(() => {});
            return;
        }
        const link = event.target.closest("[data-notice-id]");
        if (link) {
            const id = link.dataset.noticeId;
            KTAuth.authFetch(`${API_BASE}/notifications/${encodeURIComponent(id)}/read`, {
                method: "POST",
                keepalive: true,
            }).catch(() => {});
        }
        if (button && (event.target === button || button.contains(event.target))) {
            event.preventDefault();
            setOpen(!open);
            return;
        }
        if (open && panel && !panel.contains(event.target)) setOpen(false);
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && open) setOpen(false);
    });

    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("kt:auth", () => {
        if (KTAuth.isLoggedIn()) start();
        else stop();
    });

    KTAuth.ready.then(() => {
        if (KTAuth.isLoggedIn()) start();
    });
})();
