/* ============================================================
   KRINT TUFWALE — seller dashboard, customers, targets.
   Charts are drawn as SVG. Nothing else is loaded for them.
   ============================================================ */
(() => {
    const $ = (id) => document.getElementById(id);
    let report = null;
    let customers = [];
    let customerQuery = '';
    let settings = null;

    function esc(value) {
        return window.KTAdmin.esc(value);
    }

    function money(value) {
        return window.KTAdmin.formatZMW(value || 0);
    }

    function toast(message, type) {
        if (window.KTUX) KTUX.toast(message, { type: type || 'info' });
    }

    function chip(current, previous, change, versus, points) {
        let text = '—';
        let tone = '';
        if (points) {
            if (change == null) return '';
            tone = change > 0 ? 'is-up' : change < 0 ? 'is-down' : '';
            text = `${change > 0 ? '+' : ''}${change} pts`;
        } else if (change === 0 && !current && !previous) {
            return '';
        } else if (change == null) {
            text = current ? 'New' : '—';
            tone = current ? 'is-up' : '';
        } else {
            tone = change > 0 ? 'is-up' : change < 0 ? 'is-down' : '';
            text = `${change > 0 ? '+' : ''}${change}%`;
        }
        const title = versus ? ` title="vs ${esc(versus)}"` : '';
        return `<span class="desk-chip ${tone}"${title}>${esc(text)}</span>`;
    }

    function kpi(label, value, note, changeHtml, lead) {
        return `<article class="desk-kpi${lead ? ' desk-kpi-lead' : ''}">
            <p>${esc(label)}</p>
            <strong>${esc(value)}</strong>
            ${changeHtml || ''}
            ${note ? `<small>${esc(note)}</small>` : ''}
        </article>`;
    }

    function ring(percent) {
        const radius = 54;
        const circ = 2 * Math.PI * radius;
        const known = percent != null && Number.isFinite(Number(percent));
        const clamped = known ? Math.max(0, Math.min(100, Number(percent))) : 0;
        const offset = circ * (1 - clamped / 100);
        return `<svg class="desk-ring${known ? '' : ' is-empty'}" viewBox="0 0 140 140" role="img" aria-label="${known ? `${percent}% of target` : 'No target set'}">
            <circle class="desk-ring-track" cx="70" cy="70" r="${radius}"></circle>
            ${known ? `<circle class="desk-ring-value" cx="70" cy="70" r="${radius}" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>` : ''}
            <text x="70" y="74" text-anchor="middle" font-size="18" fill="#20201e" font-family="Georgia, serif">${known ? `${percent}%` : '—'}</text>
        </svg>`;
    }

    function targetCard(title, block, which, link) {
        const set = block.target == null;
        let detail = which === 'yearly' ? 'Set a target to follow the year.' : 'Set a target to follow the month.';
        if (!set) {
            const met = block.remaining === 0;
            detail = met
                ? `${money(block.revenue)} · target met`
                : `${money(block.remaining)} still to go · ${block.daysLeft} ${block.daysLeft === 1 ? 'day' : 'days'} left`;
        }
        return `<article class="desk-target">
            ${ring(block.percent)}
            <div>
                <p class="desk-kicker">${esc(block.label || '')}</p>
                <h2>${esc(title)}</h2>
                <p>${esc(detail)}</p>
                ${set && link ? `<button type="button" class="desk-linkish" data-go="targets">Set a ${which} target</button>` : `<p>${set ? 'Use the form to set this.' : `${money(block.revenue)} of ${money(block.target)}`}</p>`}
            </div>
        </article>`;
    }

    function compact(value) {
        const n = Number(value) || 0;
        if (n >= 1000000) return `${(n / 1000000).toFixed(1)}m`;
        if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
        return String(Math.round(n));
    }

    function seriesChart(series) {
        const width = 720;
        const height = 240;
        const pad = { l: 44, r: 8, t: 16, b: 36 };
        const max = Math.max(1, ...series.map((point) => point.revenue));
        const innerW = width - pad.l - pad.r;
        const innerH = height - pad.t - pad.b;
        const gap = series.length > 20 ? 3 : 8;
        const barW = Math.max(2, (innerW - gap * Math.max(0, series.length - 1)) / Math.max(1, series.length));
        const peak = series.reduce((best, point) => (point.revenue > best ? point.revenue : best), 0);
        const bars = series.map((point, index) => {
            const h = Math.max(point.revenue ? 2 : 0, (point.revenue / max) * innerH);
            const x = pad.l + index * (barW + gap);
            const y = pad.t + innerH - h;
            const peakClass = point.revenue && point.revenue === peak ? ' is-peak' : '';
            return `<rect class="desk-bar${peakClass}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3"><title>${esc(point.label)}: ${money(point.revenue)}</title></rect>`;
        }).join('');
        const labels = series.filter((point, index) => series.length <= 8 || index % Math.ceil(series.length / 6) === 0 || index === series.length - 1);
        const labelSvg = labels.map((point) => {
            const index = series.indexOf(point);
            const x = pad.l + index * (barW + gap) + barW / 2;
            return `<text x="${x.toFixed(1)}" y="${height - 10}" text-anchor="middle">${esc(point.label)}</text>`;
        }).join('');
        const table = series.map((point) => `<tr><td>${esc(point.label)}</td><td>${money(point.revenue)}</td><td>${point.orders}</td></tr>`).join('');
        return `<svg class="desk-chart" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="seriesTitle">
            <text x="${pad.l - 8}" y="${pad.t + 4}" text-anchor="end">${compact(max)}</text>
            <text x="${pad.l - 8}" y="${pad.t + innerH}" text-anchor="end">0</text>
            <line x1="${pad.l}" y1="${pad.t + innerH}" x2="${width - pad.r}" y2="${pad.t + innerH}" stroke="rgba(32,32,30,.15)"/>
            ${bars}
            ${labelSvg}
        </svg>
        <table class="desk-sr"><caption>Revenue by ${report.range.bucket === 'month' ? 'month' : 'day'}</caption><tbody>${table}</tbody></table>`;
    }

    function hbars(rows, value, accent, format) {
        const max = Math.max(1, ...rows.map(value));
        return rows.map((row) => `
            <div class="desk-hbar${accent ? ' is-accent' : ''}">
                <span>${esc(row.name || row.status)}</span>
                <span class="desk-hbar-track"><span style="width:${Math.max(2, (value(row) / max) * 100)}%"></span></span>
                <strong class="desk-num">${esc(format ? format(value(row)) : String(value(row)))}</strong>
            </div>`).join('');
    }

    function emptyPanel(kicker, title, copy) {
        return `<div class="desk-empty"><p class="desk-kicker">${esc(kicker)}</p><h3>${esc(title)}</h3><p>${esc(copy)}</p></div>`;
    }

    function renderDashboard() {
        if (!report) return;
        $('dashRule').textContent = report.revenueRule;
        const k = report.kpis;
        $('dashKpis').innerHTML = [
            kpi('Revenue this month', money(k.revenueMonth.current), '', chip(k.revenueMonth.current, k.revenueMonth.previous, k.revenueMonth.changePct, k.revenueMonth.versus), true),
            kpi('Revenue this year', money(k.revenueYear.current), '', chip(k.revenueYear.current, k.revenueYear.previous, k.revenueYear.changePct, k.revenueYear.versus), true),
            kpi('Orders', String(k.orders.current), `${k.orders.counted} ${k.orders.counted === 1 ? 'counts' : 'count'} toward revenue`, chip(k.orders.current, k.orders.previous, k.orders.changePct, k.orders.versus)),
            kpi('Average order', money(k.averageOrderValue.current), 'Counted orders only', chip(k.averageOrderValue.current, k.averageOrderValue.previous, k.averageOrderValue.changePct, k.averageOrderValue.versus)),
            kpi('New customers', String(k.newCustomers.current), '', chip(k.newCustomers.current, k.newCustomers.previous, k.newCustomers.changePct, k.newCustomers.versus)),
            kpi('Customers', String(k.totalCustomers.current), '', chip(k.totalCustomers.current, k.totalCustomers.previous, k.totalCustomers.changePct, k.totalCustomers.versus)),
            kpi('Repeat customers', k.repeatRate.current == null ? '—' : `${k.repeatRate.current}%`, k.repeatRate.buyers ? `${k.repeatRate.repeatBuyers} of ${k.repeatRate.buyers} buyers` : 'Needs a counted order', chip(k.repeatRate.current, k.repeatRate.previous, k.repeatRate.changePts, k.repeatRate.versus, true)),
        ].join('');

        $('dashRings').innerHTML = targetCard('This month', report.targets.monthly, 'monthly', true)
            + targetCard('This year', report.targets.yearly, 'yearly', true);

        const totalRevenue = report.series.reduce((sum, point) => sum + point.revenue, 0);
        const placed = report.series.reduce((sum, point) => sum + point.placed, 0);
        $('dashSeries').innerHTML = `<h2 id="seriesTitle">${esc(report.range.label)}</h2>
            <p class="desk-note">${totalRevenue ? `${money(totalRevenue)} counted · vs ${esc(report.range.versus)}` : 'Counted revenue, day by day or month by month.'}</p>
            ${placed || totalRevenue ? seriesChart(report.series) : emptyPanel('Sales', 'No counted sales in this period', 'Paid, confirmed and delivered orders draw this chart. Pending and cancelled stay off it.')}`;

        const statusTotal = report.statuses.reduce((sum, row) => sum + row.count, 0);
        $('dashStatus').innerHTML = `<h2>Orders by status</h2><p class="desk-note">Every order placed in this period.</p>`
            + (statusTotal ? hbars(report.statuses.map((row) => ({ ...row, name: row.status.charAt(0).toUpperCase() + row.status.slice(1) })), (row) => row.count) : emptyPanel('Status', 'No orders in this period', 'A new checkout will sort itself into pending until you move it on.'));

        $('dashProducts').innerHTML = `<h2>Top pieces</h2><p class="desk-note">Units and revenue from counted orders.</p>`
            + (report.topProducts.length
                ? hbars(report.topProducts.map((row) => ({ ...row, name: `${row.name} · ${row.units}` })), (row) => row.revenue, true, money)
                : emptyPanel('Pieces', 'Nothing has sold in this period', 'The ranking fills in from the pieces on counted orders.'));

        const colour = report.byColour.length
            ? `<div><h3>By colour</h3>${hbars(report.byColour, (row) => row.units)}</div>` : '';
        const size = report.bySize.length
            ? `<div><h3>By size</h3>${hbars(report.bySize, (row) => row.units)}</div>` : '';
        $('dashSplit').innerHTML = `<h2>Colour and size</h2><p class="desk-note">From the same counted orders.</p>`
            + (colour || size ? `<div class="desk-split">${colour}${size}</div>` : emptyPanel('Breakdown', 'No colour or size yet', 'Those lines appear when a counted order names them.'));

        $('dashRecent').innerHTML = `<h2>Recent orders</h2>`
            + (report.recentOrders.length ? `<div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th>Total</th></tr></thead><tbody>
                ${report.recentOrders.map((order) => `<tr>
                    <td class="desk-num">${esc(order.number)}</td>
                    <td>${esc(order.customerName)}</td>
                    <td><span class="desk-pill" data-status="${esc(order.status)}">${esc(order.status)}</span></td>
                    <td class="desk-num">${money(order.totalZmw)}</td>
                </tr>`).join('')}
            </tbody></table></div>` : emptyPanel('Orders', 'No orders yet', 'The latest six land here, including ones that do not count as revenue.'));

        $('dashQuiet').innerHTML = `<h2>${report.quietProducts.some((row) => row.reason === 'unsold') ? 'Unsold pieces' : 'Quiet pieces'}</h2>
            <p class="desk-note">Published pieces with no counted sales in this period.</p>`
            + (report.quietProducts.length ? report.quietProducts.map((product) => `
                <div class="desk-quiet">
                    ${product.image ? `<img src="${esc(mediaUrl(product.image))}" alt="">` : `<span class="desk-thumb-fallback">${esc((product.name || '?').slice(0, 1))}</span>`}
                    <span><strong>${esc(product.name)}</strong><small class="desk-note">${product.units ? `${product.units} sold` : 'No counted sales'} · ${money(product.price)}</small></span>
                </div>`).join('') : emptyPanel('Catalogue', 'Every live piece has sold', 'Nothing is sitting quietly in this period.'));
    }

    function mediaUrl(url) {
        if (!url) return '';
        if (/^https?:\/\//.test(url)) return url;
        if (url.charAt(0) === '/' && typeof API_BASE === 'string') return API_BASE.replace(/\/api$/, '') + url;
        return url.charAt(0) === '/' ? url : `/${url}`;
    }

    function renderCustomers() {
        const list = $('customerList');
        const q = customerQuery.trim().toLowerCase();
        const shown = customers.filter((customer) => !q || `${customer.name} ${customer.email}`.toLowerCase().includes(q));
        if (!customers.length) {
            list.innerHTML = `<div class="desk-empty"><p class="desk-kicker">Customers</p><h2>No accounts yet</h2><p>When someone creates an account, they appear here with what they have spent. Spent leaves out pending and cancelled orders.</p></div>`;
            return;
        }
        if (!shown.length) {
            list.innerHTML = `<div class="desk-empty"><h2>Nothing matches</h2><p>Try another name or email.</p></div>`;
            return;
        }
        list.innerHTML = `<div class="desk-table-wrap"><table class="desk-table">
            <thead><tr><th>Customer</th><th>Orders</th><th>Spent</th><th>Joined</th></tr></thead>
            <tbody>${shown.map((customer) => `<tr>
                <td><div class="desk-person"><span><strong>${esc(customer.name)}</strong><small>${esc(customer.email)}</small></span></div></td>
                <td class="desk-num">${customer.orderCount}</td>
                <td class="desk-num">${money(customer.totalSpentZmw)}</td>
                <td>${esc(formatJoined(customer.createdAt))}</td>
            </tr>`).join('')}</tbody>
        </table></div>`;
    }

    function formatJoined(value) {
        const date = new Date(String(value || '').replace(' ', 'T') + 'Z');
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }

    function renderTargetPreview() {
        const host = $('targetPreview');
        if (!report) {
            host.innerHTML = '';
            return;
        }
        const month = Number($('targetMonth').value);
        const year = Number($('targetYear').value);
        const monthly = { ...report.targets.monthly };
        const yearly = { ...report.targets.yearly };
        if ($('targetMonth').value !== '' && Number.isInteger(month) && month >= 0) {
            monthly.target = month;
            monthly.percent = month > 0 ? Math.round((monthly.revenue / month) * 1000) / 10 : null;
            monthly.remaining = Math.max(0, month - monthly.revenue);
        }
        if ($('targetYear').value !== '' && Number.isInteger(year) && year >= 0) {
            yearly.target = year;
            yearly.percent = year > 0 ? Math.round((yearly.revenue / year) * 1000) / 10 : null;
            yearly.remaining = Math.max(0, year - yearly.revenue);
        }
        host.innerHTML = `<div class="desk-rings">${targetCard('This month', monthly, 'monthly', false)}${targetCard('This year', yearly, 'yearly', false)}</div>`;
    }

    function fillTargetForm() {
        if (!settings) return;
        $('targetMonth').value = settings.monthlyTargetZmw == null ? '' : settings.monthlyTargetZmw;
        $('targetYear').value = settings.yearlyTargetZmw == null ? '' : settings.yearlyTargetZmw;
        renderTargetPreview();
    }

    function rangeQuery() {
        const range = $('rangeSelect').value || 'month';
        if (range !== 'custom') return `range=${encodeURIComponent(range)}`;
        const from = $('rangeFrom').value;
        const to = $('rangeTo').value;
        if (!from || !to) return '';
        return `range=custom&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    }

    async function loadDashboard() {
        const query = rangeQuery();
        if (!query) return;
        const host = $('dashKpis');
        if (host && !host.querySelector('.desk-kpi') && window.KTUX) {
            KTUX.fillSkeleton(host, 4, 'orders', 'Loading the desk…');
        }
        try {
            report = await window.KTAdmin.api(`/admin/analytics?${query}`);
            if (window.KTUX) KTUX.clearSkeleton(host);
            renderDashboard();
            if (!$('viewTargets').hidden) renderTargetPreview();
        } catch (err) {
            if (window.KTUX) KTUX.clearSkeleton(host);
            host.innerHTML = `<div class="desk-empty"><h2>The desk didn't load</h2><p>${esc(err.message)}</p></div>`;
            toast(err.message, 'error');
        }
    }

    async function loadCustomers() {
        const list = $('customerList');
        if (list && !list.querySelector('table') && window.KTUX) {
            KTUX.fillSkeleton(list, 3, 'orders', 'Loading customers…');
        }
        try {
            const data = await window.KTAdmin.api('/admin/customers');
            customers = data.customers || [];
            $('customerRule').textContent = data.revenueRule || '';
            if (window.KTUX) KTUX.clearSkeleton(list);
            renderCustomers();
        } catch (err) {
            if (window.KTUX) KTUX.clearSkeleton(list);
            list.innerHTML = `<div class="desk-empty"><h2>Customers didn't load</h2><p>${esc(err.message)}</p></div>`;
            toast(err.message, 'error');
        }
    }

    async function loadTargets() {
        try {
            settings = await window.KTAdmin.api('/admin/settings');
            if (!report) await loadDashboard();
            fillTargetForm();
        } catch (err) {
            setTargetError(err.message);
            toast(err.message, 'error');
        }
    }

    function setTargetError(message) {
        const el = $('targetStatus');
        el.textContent = message || '';
        el.hidden = !message;
    }

    function lusakaToday() {
        return new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    }

    $('rangeSelect').addEventListener('change', () => {
        const custom = $('rangeSelect').value === 'custom';
        $('rangeFromWrap').hidden = !custom;
        $('rangeToWrap').hidden = !custom;
        if (custom && !$('rangeFrom').value) {
            const today = lusakaToday();
            $('rangeFrom').value = `${today.slice(0, 8)}01`;
            $('rangeTo').value = today;
        }
        loadDashboard();
    });
    $('rangeFrom').addEventListener('change', loadDashboard);
    $('rangeTo').addEventListener('change', loadDashboard);

    document.addEventListener('click', (event) => {
        const button = event.target.closest('[data-go]');
        if (!button || !window.KTAdmin.showView) return;
        window.KTAdmin.showView(button.dataset.go);
    });

    $('customerSearch').addEventListener('input', () => {
        customerQuery = $('customerSearch').value;
        renderCustomers();
    });

    $('targetMonth').addEventListener('input', renderTargetPreview);
    $('targetYear').addEventListener('input', renderTargetPreview);

    $('targetForm').addEventListener('submit', async (event) => {
        event.preventDefault();
        setTargetError('');
        const monthly = $('targetMonth').value.trim();
        const yearly = $('targetYear').value.trim();
        const button = $('targetSave');
        if (window.KTUX) KTUX.busy(button, true, 'Saving…');
        try {
            settings = await window.KTAdmin.api('/admin/settings', {
                method: 'PUT',
                body: JSON.stringify({
                    monthlyTargetZmw: monthly === '' ? '' : Number(monthly),
                    yearlyTargetZmw: yearly === '' ? '' : Number(yearly),
                }),
            });
            fillTargetForm();
            await loadDashboard();
            toast('Targets saved.', 'success');
        } catch (err) {
            setTargetError(err.message);
            toast(err.message, 'error');
        } finally {
            if (window.KTUX) KTUX.busy(button, false);
        }
    });

    document.addEventListener('kt-admin-view', (event) => {
        if (event.detail === 'dashboard') loadDashboard();
        if (event.detail === 'customers') loadCustomers();
        if (event.detail === 'targets') loadTargets();
    });

    document.addEventListener('kt-admin-refresh', (event) => {
        if (event.detail === 'dashboard') loadDashboard();
        if (event.detail === 'customers') loadCustomers();
        if (event.detail === 'targets') loadTargets();
    });
})();
