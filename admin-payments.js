/* ============================================================
   KRINT TUFWALE — admin-payments.js
   Payment approval for the current seller desk.

   Kept apart from admin.js on purpose. Another change is
   redesigning the desk, and these functions only need a list
   root plus the desk's api() helper to move across.
     KTAdminPayments.block(order)     HTML for one order
     KTAdminPayments.bind(root, api)  approve / reject clicks
     KTAdminPayments.mountSettings(api)
     KTAdminPayments.revenue(amount)
   ============================================================ */
(() => {
    function esc(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function when(sqlDate) {
        const date = new Date(String(sqlDate || "").replace(" ", "T") + "Z");
        if (Number.isNaN(date.getTime())) return "";
        return date.toLocaleString("en-GB", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
        });
    }

    function money(amount) {
        return `ZMW ${Number(amount || 0).toLocaleString("en-US")}`;
    }

    function block(order) {
        if (!order) return "";
        const waiting = order.status === "awaiting_payment";
        const submitted = Number(order.payment_submitted) === 1;
        const rejection = order.payment_rejection || "";
        if (!waiting && !submitted && !rejection) return "";

        const reference = order.payment_reference
            ? `<p>Reference <strong>${esc(order.payment_reference)}</strong></p>`
            : "<p>No payment reference yet.</p>";
        const note = order.payment_note ? `<p>Note: ${esc(order.payment_note)}</p>` : "";
        const sent = order.payment_submitted_at
            ? `<p class="admin-muted">Submitted ${esc(when(order.payment_submitted_at))}</p>`
            : "";
        const why = rejection ? `<p class="admin-payment-reject">Last rejection: ${esc(rejection)}</p>` : "";
        const actions = waiting ? `
            <div class="admin-payment-actions">
                <button type="button" data-payment-approve="${esc(order.id)}">Approve payment</button>
                <button type="button" data-payment-reject="${esc(order.id)}">Reject</button>
            </div>
            <form class="admin-reject-form" data-reject-for="${esc(order.id)}" hidden>
                <label>Reason
                    <input name="reason" maxlength="300" required placeholder="What should they send again?">
                </label>
                <button type="submit">Send rejection</button>
            </form>
        ` : "";

        return `
            <section class="admin-payment" data-payment-for="${esc(order.id)}">
                <p class="admin-payment-kicker">${submitted ? "Payment submitted" : "Awaiting payment"} · ${esc(money(order.total_zmw))}</p>
                ${reference}
                ${note}
                ${sent}
                ${why}
                ${actions}
            </section>
        `;
    }

    function toast(message, type) {
        if (window.KTUX) KTUX.toast(message, { type: type || "info" });
    }

    function reload() {
        document.dispatchEvent(new Event("kt-orders-reload"));
    }

    function bind(root, api) {
        if (!root || root.dataset.paymentBound === "1" || typeof api !== "function") return;
        root.dataset.paymentBound = "1";

        root.addEventListener("click", async (event) => {
            const approve = event.target.closest("[data-payment-approve]");
            if (approve) {
                approve.disabled = true;
                try {
                    await api(`/admin/orders/${approve.dataset.paymentApprove}/approve-payment`, { method: "POST" });
                    toast("Payment approved. The customer has been notified.", "success");
                    reload();
                } catch (err) {
                    toast(err.message, "error");
                    approve.disabled = false;
                }
                return;
            }
            const reject = event.target.closest("[data-payment-reject]");
            if (!reject) return;
            const form = root.querySelector(`[data-reject-for="${reject.dataset.paymentReject}"]`);
            if (form) {
                form.hidden = false;
                const input = form.elements.reason;
                if (input) input.focus();
            }
        });

        root.addEventListener("submit", async (event) => {
            const form = event.target.closest("[data-reject-for]");
            if (!form) return;
            event.preventDefault();
            const reason = form.elements.reason.value.trim();
            const button = form.querySelector("button[type='submit']");
            if (button) button.disabled = true;
            try {
                await api(`/admin/orders/${form.dataset.rejectFor}/reject-payment`, {
                    method: "POST",
                    body: JSON.stringify({ reason }),
                });
                toast("The customer has been asked to try the payment again.", "success");
                reload();
            } catch (err) {
                toast(err.message, "error");
                if (button) button.disabled = false;
            }
        });
    }

    async function mountSettings(api) {
        const form = document.getElementById("adminPaymentForm");
        if (!form || form.dataset.ready === "1" || typeof api !== "function") return;
        form.dataset.ready = "1";
        const status = document.getElementById("adminPaymentStatus");

        function say(message) {
            if (!status) return;
            status.hidden = !message;
            status.textContent = message || "";
        }

        try {
            const data = await api("/admin/settings/payment");
            const settings = data.settings || {};
            form.elements.name.value = settings.name || "";
            form.elements.number.value = settings.number || "";
            form.elements.network.value = settings.network || "";
            form.elements.note.value = settings.note || "";
        } catch (err) {
            say(err.message);
        }

        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            say("");
            const button = form.querySelector("button[type='submit']");
            if (button) button.disabled = true;
            try {
                await api("/admin/settings/payment", {
                    method: "PUT",
                    body: JSON.stringify({
                        name: form.elements.name.value,
                        number: form.elements.number.value,
                        network: form.elements.network.value,
                        note: form.elements.note.value,
                    }),
                });
                say("Saved. Shoppers see these details when an order is awaiting payment.");
                toast("Payment details saved.", "success");
            } catch (err) {
                say(err.message);
                toast(err.message, "error");
            } finally {
                if (button) button.disabled = false;
            }
        });
    }

    function revenue(amount) {
        const el = document.getElementById("adminRevenue");
        if (!el) return;
        el.textContent = `Revenue from paid and delivered orders: ${money(amount)}. Confirmed and awaiting payment are not included.`;
    }

    window.KTAdminPayments = { block, bind, mountSettings, revenue };
})();
