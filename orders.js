/* ============================================================
   KRINT TUFWALE — orders.js
   Profile, order tracking and printable receipts.

   Loaded only on profile.html, order.html and receipt.html.
   Talks to GET /api/orders/mine and GET /api/orders/:id.
   Fetches go through KTAuth.authFetch, which uses the shared
   fetch wrapper in ux.js (progress bar and cold-start notice).
   Waiting states are skeletons. Results also use toasts.
   Empty, missing and no-match states stay on the page.
   ============================================================ */

(() => {
    const page = document.body && document.body.dataset.ordersPage;
    if (!page || typeof KTAuth === "undefined") return;

    const STATUSES = ["pending", "confirmed", "awaiting_payment", "paid", "delivered", "cancelled"];
    const STEPS = [
        { key: "placed", label: "Placed", full: "Placed", rank: 0 },
        { key: "confirmed", label: "Confirmed", full: "Confirmed", rank: 1 },
        { key: "awaiting_payment", label: "Payment", full: "Awaiting payment", rank: 2 },
        { key: "paid", label: "Paid", full: "Paid", rank: 3 },
        { key: "delivered", label: "Delivered", full: "Delivered", rank: 4 },
    ];
    const RANK = {
        placed: 0,
        pending: 0,
        confirmed: 1,
        awaiting_payment: 2,
        paid: 3,
        delivered: 4,
    };
    const PAGE_SIZE = 10;

    const STATUS_LABEL = {
        pending: "Pending",
        confirmed: "Confirmed",
        awaiting_payment: "Awaiting payment",
        paid: "Paid",
        delivered: "Delivered",
        cancelled: "Cancelled",
        placed: "Placed",
    };

    let paymentSettingsPromise = null;

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, (character) => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;",
        }[character]));
    }

    function money(amount) {
        if (typeof formatZMW === "function") return formatZMW(amount);
        return `ZMW ${Number(amount).toLocaleString("en-US")}`;
    }

    function parseSqlDate(sqlDate) {
        const date = new Date(String(sqlDate || "").replace(" ", "T") + "Z");
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function formatDate(sqlDate) {
        const date = parseSqlDate(sqlDate);
        if (!date) return "";
        return date.toLocaleDateString("en-GB", {
            day: "numeric",
            month: "long",
            year: "numeric",
        });
    }

    function formatWhen(sqlDate) {
        const date = parseSqlDate(sqlDate);
        if (!date) return "";
        return date.toLocaleString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });
    }

    function statusLabel(status) {
        return STATUS_LABEL[status] || "Pending";
    }

    function badge(status) {
        const key = STATUSES.includes(status) ? status : "pending";
        return `<span class="order-badge order-badge-${key}">${escapeHtml(statusLabel(key))}</span>`;
    }

    function showOnly(ids, name) {
        ids.forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.hidden = id !== name;
        });
    }

    function orderIdFromLocation() {
        const id = Number(new URLSearchParams(location.search).get("id"));
        return Number.isInteger(id) && id > 0 ? id : null;
    }

    function signInAgain() {
        const next = location.pathname + location.search;
        if (window.KTUX) KTUX.markNavigation();
        location.href = `login.html?next=${encodeURIComponent(next)}`;
    }

    function toast(message, type) {
        if (window.KTUX && message) KTUX.toast(message, { type: type || "info" });
    }

    async function readOrder(id) {
        const res = await KTAuth.authFetch(`${API_BASE}/orders/${id}`);
        if (res.status === 401) return { auth: false };
        if (res.status === 404) return { missing: true };
        if (!res.ok) return { error: true };
        const data = await res.json();
        return { order: data.order };
    }

    function firstWhen(history, key) {
        const names = key === "placed" ? ["placed", "pending"] : [key];
        const hit = (history || []).find((entry) => names.includes(entry.status));
        return hit ? hit.created_at : "";
    }

    function reachedRank(order) {
        if (order.status !== "cancelled") return RANK[order.status] ?? 0;
        let max = 0;
        (order.history || []).forEach((entry) => {
            if (entry.status === "cancelled") return;
            if (RANK[entry.status] != null) max = Math.max(max, RANK[entry.status]);
        });
        return max;
    }

    function datedRank(history) {
        let max = -1;
        (history || []).forEach((entry) => {
            if (RANK[entry.status] != null) max = Math.max(max, RANK[entry.status]);
        });
        return max;
    }

    function renderProgress(order, options) {
        const withDates = Boolean(options && options.dates);
        const rank = reachedRank(order);
        const cancelled = order.status === "cancelled";
        const steps = STEPS.map((step) => {
            const done = cancelled ? step.rank <= rank : step.rank < rank;
            const current = !cancelled && step.rank === rank;
            const when = firstWhen(order.history, step.key);
            const classes = [
                "order-progress-step",
                done ? "is-done" : "",
                current ? "is-current" : "",
            ].filter(Boolean).join(" ");
            const label = withDates ? step.full : step.label;
            const date = withDates && when
                ? `<span class="order-progress-date">${escapeHtml(formatWhen(when))}</span>`
                : "";
            return `
                <li class="${classes}"${current ? ' aria-current="step"' : ""}>
                    <span class="order-progress-label" title="${escapeHtml(step.full)}">${escapeHtml(label)}</span>
                    ${date}
                </li>
            `;
        }).join("");

        let note = "";
        if (cancelled) {
            const when = (order.history || []).find((entry) => entry.status === "cancelled");
            note = `<p class="order-cancelled">${when && when.created_at
                ? `Cancelled ${escapeHtml(formatWhen(when.created_at))}.`
                : "Cancelled."}</p>`;
        } else if (withDates && rank > datedRank(order.history)) {
            note = `<p class="order-history-note">Some earlier updates were saved before dates were kept, so only the steps we have a time for are dated.</p>`;
        }

        return `${note}<ol class="order-progress${cancelled ? " is-cancelled" : ""}" aria-label="Order progress">${steps}</ol>`;
    }

    function loadPaymentSettings() {
        if (!paymentSettingsPromise) {
            paymentSettingsPromise = KTAuth.authFetch(`${API_BASE}/payment-settings`)
                .then(async (res) => {
                    if (!res.ok) throw new Error("settings");
                    return res.json();
                })
                .catch(() => {
                    paymentSettingsPromise = null;
                    return {
                        configured: false,
                        instructions: null,
                        whatsapp: "",
                        fallback: "The seller will contact you with payment details.",
                    };
                });
        }
        return paymentSettingsPromise;
    }

    function renderPayment(order, settings) {
        if (!order || order.status !== "awaiting_payment") return "";
        const payment = order.payment || {};
        const instructions = settings && settings.configured ? settings.instructions : null;
        let how = "";
        if (instructions && instructions.name && instructions.number) {
            const network = instructions.network ? `${escapeHtml(instructions.network)} · ` : "";
            how = `
                <p class="payment-how"><strong>${escapeHtml(instructions.name)}</strong></p>
                <p class="payment-how">${network}${escapeHtml(instructions.number)}</p>
                ${instructions.note ? `<p class="payment-how">${escapeHtml(instructions.note)}</p>` : ""}
            `;
        } else {
            const fallback = (settings && settings.fallback) || "The seller will contact you with payment details.";
            const whatsapp = settings && settings.whatsapp
                ? ` <a href="${escapeHtml(settings.whatsapp)}" target="_blank" rel="noopener">WhatsApp the seller</a>`
                : "";
            how = `<p class="payment-how">${escapeHtml(fallback)}${whatsapp}</p>`;
        }

        const rejected = Boolean(payment.rejection);
        const waitingOnSeller = payment.submitted && !rejected;
        const rejection = rejected
            ? `<p class="payment-rejection">${escapeHtml(payment.rejection)}</p>`
            : "";
        const form = waitingOnSeller
            ? `<p class="payment-sent">We've noted your reference <strong>${escapeHtml(payment.reference)}</strong>. The order stays at payment until the seller confirms it. It is not marked paid yet.</p>`
            : `
                <form class="payment-form" data-order-id="${escapeHtml(order.id)}">
                    <label>Transaction reference
                        <input name="reference" required maxlength="80" autocomplete="off" value="${escapeHtml(payment.reference || "")}">
                    </label>
                    <label>Note <span>(optional)</span>
                        <textarea name="note" maxlength="300">${escapeHtml(payment.note || "")}</textarea>
                    </label>
                    <button type="submit" class="orders-save">I've paid</button>
                    <p class="payment-form-status" role="status" hidden></p>
                </form>
            `;

        return `
            <section class="payment-needed" aria-label="Payment needed">
                <p class="payment-kicker">Payment needed</p>
                <p class="payment-amount">${escapeHtml(money(order.total_zmw))}</p>
                ${how}
                <p class="payment-ref">Use <strong>${escapeHtml(order.number)}</strong> as the payment reference.</p>
                ${rejection}
                ${form}
            </section>
        `;
    }

    async function sendPayment(form, done) {
        const id = form.dataset.orderId;
        const status = form.querySelector(".payment-form-status");
        const button = form.querySelector("button[type='submit']");
        const reference = form.elements.reference.value.trim();
        const note = form.elements.note.value.trim();
        if (status) {
            status.hidden = true;
            status.textContent = "";
        }
        if (window.KTUX) KTUX.busy(button, true, "Sending…");
        try {
            const res = await KTAuth.authFetch(`${API_BASE}/orders/${encodeURIComponent(id)}/payment`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reference, note }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.status === 401) {
                signInAgain();
                return;
            }
            if (res.status === 429) {
                const message = data.error || "Too many payment updates. Please try again later.";
                if (status) {
                    status.hidden = false;
                    status.textContent = message;
                }
                toast(message, "error");
                return;
            }
            if (!res.ok) {
                const message = data.error || "Could not send that reference.";
                if (status) {
                    status.hidden = false;
                    status.textContent = message;
                }
                toast(message, "error");
                return;
            }
            if (data.order && data.order.status === "paid") {
                toast("The order was marked paid unexpectedly. Please refresh.", "error");
                return;
            }
            toast("Payment reference sent. The seller still has to confirm it.", "success");
            if (done) await done();
        } catch (err) {
            const message = "Network error. Please try again.";
            if (status) {
                status.hidden = false;
                status.textContent = message;
            }
            toast(message, "error");
        } finally {
            if (window.KTUX) KTUX.busy(button, false);
        }
    }

    function variantLine(item) {
        const parts = [];
        if (item.size) parts.push(`Size ${item.size}`);
        if (item.color) parts.push(`Colour ${item.color}`);
        parts.push(`Qty ${item.qty}`);
        return parts.join(" · ");
    }

    function renderItems(items) {
        return (items || []).map((item) => `
            <article class="order-line">
                <div>
                    <h3>${escapeHtml(item.name)}</h3>
                    <p>${escapeHtml(variantLine(item))} × ${escapeHtml(money(item.unitPriceZmw))}</p>
                </div>
                <span>${escapeHtml(money(item.lineTotalZmw))}</span>
            </article>
        `).join("");
    }

    function deliveryText(order) {
        const parts = [order.delivery_address, order.phone];
        if (order.delivery_lat != null && order.delivery_lng != null) parts.push("Map pin shared");
        return parts.filter(Boolean).join(" · ");
    }

    function helpHref(order) {
        return `contact.html?order=${encodeURIComponent(order.number || `KT-${String(order.id).padStart(4, "0")}`)}`;
    }

    function unavailableReason(product, item) {
        if (!product) return "no longer sold";
        if (product.availability === "out_of_stock") return "sold out";
        if (item.size && Array.isArray(product.sizes) && !product.sizes.includes(item.size)) {
            return "that size is no longer offered";
        }
        if (item.color && Array.isArray(product.colors) && !product.colors.includes(item.color)) {
            return "that colour is no longer offered";
        }
        return "";
    }

    function buyAgain(order, notice) {
        const skipped = [];
        let added = 0;
        (order.items || []).forEach((item) => {
            const product = typeof getProductById === "function" ? getProductById(item.id) : null;
            const reason = unavailableReason(product, item);
            if (reason) {
                skipped.push(`${item.name} (${reason})`);
                return;
            }
            const ok = window.Cart && Cart.addToCart(item.id, Number(item.qty) || 1, {
                size: item.size,
                color: item.color,
                quiet: true,
            });
            if (ok) added += 1;
            else skipped.push(`${item.name} (could not be added)`);
        });

        let message = "";
        let type = "info";
        if (added && skipped.length) {
            message = `Added ${added} ${added === 1 ? "piece" : "pieces"} to your bag. Skipped: ${skipped.join("; ")}.`;
        } else if (added) {
            message = `Added ${added} ${added === 1 ? "piece" : "pieces"} to your bag.`;
            type = "success";
        } else {
            message = `Nothing was added. ${skipped.join("; ")}.`;
            type = "error";
        }
        if (notice) {
            notice.hidden = false;
            notice.textContent = message;
        }
        toast(message, type);
    }

    /* --------------------------------------------------------
       Profile + order list
    -------------------------------------------------------- */

    function initProfile(user) {
        const form = document.getElementById("profileForm");
        const loading = document.getElementById("profileLoading");
        if (!form) return;

        form.elements.name.value = user.name || "";
        form.elements.phone.value = user.phone || "";
        form.elements.email.value = user.email || "";
        form.elements.deliveryAddress.value = user.deliveryAddress || "";
        if (loading) loading.hidden = true;
        form.hidden = false;

        const passwordLink = document.getElementById("profilePassword");
        if (passwordLink && user.email) {
            passwordLink.href = `forgot-password.html?email=${encodeURIComponent(user.email)}`;
        }

        const status = document.getElementById("profileStatus");
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (status) {
                status.hidden = true;
                status.textContent = "";
            }
            const button = form.querySelector("button[type='submit']");
            if (window.KTUX) KTUX.busy(button, true, "Saving…");
            else if (button) button.disabled = true;
            try {
                const res = await KTAuth.authFetch(`${API_BASE}/auth/me`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        name: form.elements.name.value.trim(),
                        phone: form.elements.phone.value.trim(),
                        deliveryAddress: form.elements.deliveryAddress.value.trim(),
                    }),
                });
                const data = await res.json().catch(() => ({}));
                if (res.status === 401) {
                    signInAgain();
                    return;
                }
                if (!res.ok) {
                    const detail = data.details ? Object.values(data.details)[0] : data.error;
                    const message = detail || "Could not save your details.";
                    if (status) {
                        status.hidden = false;
                        status.textContent = message;
                    }
                    toast(message, "error");
                    return;
                }
                if (data.user) KTAuth.setUser(data.user);
                if (status) {
                    status.hidden = false;
                    status.textContent = "Saved.";
                }
                toast("Details saved.", "success");
            } catch (err) {
                const message = "Network error. Please try again.";
                if (status) {
                    status.hidden = false;
                    status.textContent = message;
                }
                toast(message, "error");
            } finally {
                if (window.KTUX) KTUX.busy(button, false);
                else if (button) button.disabled = false;
            }
        });
    }

    function initList() {
        const search = document.getElementById("ordersSearch");
        const list = document.getElementById("ordersList");
        const meta = document.getElementById("ordersMeta");
        const pager = document.getElementById("ordersPager");
        const states = ["ordersLoading", "ordersEmpty", "ordersError", "ordersNoMatch", "ordersListWrap"];
        let pageNumber = 1;
        let timer = null;

        function setState(name) {
            showOnly(states, name);
        }

        function renderPager(data) {
            if (!pager) return;
            if (!data.pages || data.pages < 2) {
                pager.hidden = true;
                pager.innerHTML = "";
                return;
            }
            pager.hidden = false;
            pager.innerHTML = `
                <button type="button" data-page="prev"${data.page <= 1 ? " disabled" : ""}>Previous</button>
                <span>Page ${data.page} of ${data.pages}</span>
                <button type="button" data-page="next"${data.page >= data.pages ? " disabled" : ""}>Next</button>
            `;
        }

        async function load() {
            setState("ordersLoading");
            const params = new URLSearchParams();
            params.set("page", String(pageNumber));
            params.set("limit", String(PAGE_SIZE));
            const query = search ? search.value.trim() : "";
            if (query) params.set("q", query);

            try {
                const [res, settings] = await Promise.all([
                    KTAuth.authFetch(`${API_BASE}/orders/mine?${params}`),
                    loadPaymentSettings(),
                ]);
                if (res.status === 401) {
                    signInAgain();
                    return;
                }
                if (!res.ok) {
                    setState("ordersError");
                    toast("We couldn't load your orders.", "error");
                    return;
                }
                const data = await res.json();
                const orders = Array.isArray(data.orders) ? data.orders : [];
                const filtering = Boolean(query);

                if (!orders.length) {
                    setState(filtering ? "ordersNoMatch" : "ordersEmpty");
                    if (meta) meta.textContent = "";
                    renderPager(data);
                    return;
                }

                list.innerHTML = orders.map((order) => {
                    const count = Number(order.item_count) || (order.items || []).length;
                    return `
                        <article class="order-card">
                            <a class="order-card-link" href="order.html?id=${encodeURIComponent(order.id)}">
                                <span class="order-card-top">
                                    <span class="order-row-number">${escapeHtml(order.number)}</span>
                                    <span class="order-row-date">${escapeHtml(formatDate(order.created_at))}</span>
                                    ${badge(order.status)}
                                </span>
                                <span class="order-card-meta">${count} ${count === 1 ? "item" : "items"} · ${escapeHtml(money(order.total_zmw))}</span>
                                ${renderProgress(order)}
                            </a>
                            ${renderPayment(order, settings)}
                        </article>
                    `;
                }).join("");

                const start = (data.page - 1) * data.limit + 1;
                const end = start + orders.length - 1;
                if (meta) meta.textContent = `Showing ${start}–${end} of ${data.total}`;
                renderPager(data);
                setState("ordersListWrap");
            } catch (err) {
                setState("ordersError");
                toast("We couldn't load your orders.", "error");
            }
        }

        if (list) {
            list.addEventListener("submit", (event) => {
                const form = event.target.closest(".payment-form");
                if (!form) return;
                event.preventDefault();
                sendPayment(form, load);
            });
        }
        if (search) {
            search.addEventListener("input", () => {
                pageNumber = 1;
                clearTimeout(timer);
                timer = setTimeout(load, 250);
            });
        }
        if (pager) {
            pager.addEventListener("click", (event) => {
                const button = event.target.closest("button[data-page]");
                if (!button || button.disabled) return;
                pageNumber += button.dataset.page === "next" ? 1 : -1;
                if (pageNumber < 1) pageNumber = 1;
                load();
            });
        }
        const retry = document.getElementById("ordersRetry");
        if (retry) retry.addEventListener("click", load);

        load();
    }

    /* --------------------------------------------------------
       Detail
    -------------------------------------------------------- */

    function paintDetail(order) {
        document.getElementById("orderNumber").textContent = order.number;
        document.getElementById("orderPlaced").textContent = formatDate(order.created_at);
        document.getElementById("orderStatus").innerHTML = badge(order.status);
        document.getElementById("orderStepper").innerHTML = renderProgress(order, { dates: true });
        const pay = document.getElementById("orderPayment");
        if (pay) pay.innerHTML = renderPayment(order, paintDetail.settings || {});
        document.getElementById("orderItems").innerHTML = renderItems(order.items);
        document.getElementById("orderTotal").textContent = money(order.total_zmw);
        document.getElementById("orderDelivery").textContent = deliveryText(order);
        const help = document.getElementById("orderHelp");
        if (help) help.href = helpHref(order);
        const receipt = document.getElementById("orderReceipt");
        if (receipt) receipt.href = `receipt.html?id=${encodeURIComponent(order.id)}`;
        const again = document.getElementById("orderBuyAgain");
        const notice = document.getElementById("orderNotice");
        if (again) {
            again.onclick = () => buyAgain(order, notice);
        }
    }

    async function initDetail() {
        const states = ["orderLoading", "orderError", "orderMissing", "orderView"];
        const id = orderIdFromLocation();

        async function load() {
            showOnly(states, "orderLoading");
            if (!id) {
                showOnly(states, "orderMissing");
                return;
            }
            try {
                const result = await readOrder(id);
                if (result.auth === false) {
                    signInAgain();
                    return;
                }
                if (result.missing) {
                    showOnly(states, "orderMissing");
                    return;
                }
                if (result.error || !result.order) {
                    showOnly(states, "orderError");
                    toast("We couldn't load this order.", "error");
                    return;
                }
                paintDetail.settings = await loadPaymentSettings();
                paintDetail(result.order);
                showOnly(states, "orderView");
            } catch (err) {
                showOnly(states, "orderError");
                toast("We couldn't load this order.", "error");
            }
        }

        const retry = document.getElementById("orderRetry");
        if (retry) retry.addEventListener("click", load);
        const view = document.getElementById("orderView");
        if (view) {
            view.addEventListener("submit", (event) => {
                const form = event.target.closest(".payment-form");
                if (!form) return;
                event.preventDefault();
                sendPayment(form, load);
            });
        }
        load();
    }

    /* --------------------------------------------------------
       Receipt
    -------------------------------------------------------- */

    function renderReceipt(order) {
        const rows = (order.items || []).map((item) => `
            <tr>
                <td>
                    <strong>${escapeHtml(item.name)}</strong>
                    <span>${escapeHtml(variantLine(item))}</span>
                </td>
                <td>${escapeHtml(money(item.unitPriceZmw))}</td>
                <td>${escapeHtml(money(item.lineTotalZmw))}</td>
            </tr>
        `).join("");

        const pin = order.delivery_lat != null && order.delivery_lng != null
            ? `<p>Map pin shared</p>`
            : "";

        return `
            <header class="receipt-brand">
                <img src="images/logo.png" alt="" width="46" height="64">
                <div>
                    <p class="receipt-name">Krint Tufwale</p>
                    <p>Tufwale Nokusansamuka</p>
                    <p>Lusaka, Zambia</p>
                </div>
            </header>
            <p class="receipt-kicker">Receipt</p>
            <h1>${escapeHtml(order.number)}</h1>
            <p class="receipt-date">${escapeHtml(formatDate(order.created_at))}</p>
            <dl class="receipt-meta">
                <div><dt>Payment status</dt><dd>${escapeHtml(statusLabel(order.status))}</dd></div>
                <div><dt>Bill to</dt><dd>${escapeHtml(order.customer_name)}<br>${escapeHtml(order.email)}<br>${escapeHtml(order.phone || "—")}</dd></div>
                <div><dt>Deliver to</dt><dd>${escapeHtml(order.delivery_address || "—")}${pin}</dd></div>
            </dl>
            <table class="receipt-table">
                <thead>
                    <tr><th>Piece</th><th>Price</th><th>Line</th></tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
            <p class="receipt-total"><span>Total</span><strong>${escapeHtml(money(order.total_zmw))}</strong></p>
            <p class="receipt-note">Prices are in Zambian kwacha. Payment is arranged directly with Krint Tufwale. This receipt is the record of the order on your account.</p>
        `;
    }

    async function initReceipt() {
        const states = ["receiptLoading", "receiptError", "receiptMissing", "receiptReady"];
        const id = orderIdFromLocation();

        async function load() {
            showOnly(states, "receiptLoading");
            if (!id) {
                showOnly(states, "receiptMissing");
                return;
            }
            try {
                const result = await readOrder(id);
                if (result.auth === false) {
                    signInAgain();
                    return;
                }
                if (result.missing) {
                    showOnly(states, "receiptMissing");
                    return;
                }
                if (result.error || !result.order) {
                    showOnly(states, "receiptError");
                    toast("We couldn't load this receipt.", "error");
                    return;
                }
                document.getElementById("receiptSheet").innerHTML = renderReceipt(result.order);
                document.title = `Receipt ${result.order.number} | Krint Tufwale`;
                showOnly(states, "receiptReady");
            } catch (err) {
                showOnly(states, "receiptError");
                toast("We couldn't load this receipt.", "error");
            }
        }

        const printBtn = document.getElementById("receiptPrint");
        if (printBtn) printBtn.addEventListener("click", () => window.print());
        const retry = document.getElementById("receiptRetry");
        if (retry) retry.addEventListener("click", load);
        load();
    }

    document.addEventListener("kt:auth", () => {
        if (!KTAuth.isLoggedIn()) signInAgain();
    });

    KTAuth.ready.then((user) => {
        if (!user) {
            signInAgain();
            return;
        }
        if (page === "list") {
            initProfile(user);
            initList();
        } else if (page === "detail") {
            initDetail();
        } else if (page === "receipt") {
            initReceipt();
        }
    });
})();
