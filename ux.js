/* ============================================================
   KRINT TUFWALE — ux.js
   Small storefront feedback layer. No dependencies.

   Loaded before config.js so the health ping and every later
   API call share one progress bar. Page navigations use the
   same bar. A request that is still open after a few seconds
   shows a cold-start notice (Render's free tier sleeps).

   Exposed as window.KTUX:
     toast(message, { type, later })
     busy(button, on, label)
     upload(url, { method, headers, body, onProgress })
     fillSkeleton(el, count, variant, label)
     showProductSkeleton()
     clearSkeleton(el)
     markNavigation()
   ============================================================ */

(() => {
    const WAKE_MS = 3000;
    const BAR_DELAY_MS = 90;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let bar = null;
    let barFill = null;
    let notice = null;
    let noticeText = null;
    let noticeRetry = null;
    let toasts = null;

    let apiPending = 0;
    let navPending = 0;
    let value = 0;
    let barOn = false;
    let barTimer = null;
    let trickleTimer = null;
    let wakeTimer = null;
    let hideToken = 0;
    let locked = false;
    let waking = false;
    let failure = null;

    function ensure() {
        if (bar || !document.body) return;

        bar = document.createElement("div");
        bar.className = "kt-bar";
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-label", "Loading");
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", "0");
        bar.hidden = true;
        barFill = document.createElement("span");
        bar.appendChild(barFill);

        notice = document.createElement("div");
        notice.className = "kt-notice";
        notice.setAttribute("role", "status");
        notice.setAttribute("aria-live", "polite");
        notice.hidden = true;
        noticeText = document.createElement("p");
        noticeRetry = document.createElement("button");
        noticeRetry.type = "button";
        noticeRetry.className = "kt-notice-retry";
        noticeRetry.textContent = "Try again";
        noticeRetry.hidden = true;
        noticeRetry.addEventListener("click", () => {
            markNavigation();
            window.location.reload();
        });
        const dismiss = document.createElement("button");
        dismiss.type = "button";
        dismiss.className = "kt-notice-dismiss";
        dismiss.setAttribute("aria-label", "Dismiss");
        dismiss.textContent = "×";
        dismiss.addEventListener("click", () => {
            failure = null;
            waking = false;
            renderNotice();
        });
        notice.append(noticeText, noticeRetry, dismiss);

        toasts = document.createElement("div");
        toasts.className = "kt-toasts";
        toasts.setAttribute("aria-live", "polite");
        toasts.setAttribute("aria-relevant", "additions");

        const offline = document.createElement("div");
        offline.className = "kt-offline";
        offline.hidden = navigator.onLine;
        offline.setAttribute("role", "status");
        offline.textContent = "You're offline. The shop will reconnect when the network is back.";

        document.body.append(bar, notice, toasts, offline);

        window.addEventListener("online", () => {
            offline.hidden = true;
            renderNotice();
        });
        window.addEventListener("offline", () => {
            offline.hidden = false;
            renderNotice();
        });
    }

    function paint() {
        if (!barFill) return;
        const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
        barFill.style.width = pct + "%";
        bar.setAttribute("aria-valuenow", String(pct));
    }

    function stopTrickle() {
        clearTimeout(trickleTimer);
        trickleTimer = null;
    }

    function trickle() {
        if (locked || !barOn) return;
        const step = value < 0.25 ? 0.07 : value < 0.55 ? 0.035 : value < 0.8 ? 0.018 : 0.006;
        value = Math.min(value + step, 0.94);
        paint();
        trickleTimer = setTimeout(trickle, reducedMotion ? 400 : 200);
    }

    function revealBar() {
        ensure();
        if (!bar) return;
        hideToken += 1;
        barOn = true;
        bar.hidden = false;
        if (value < 0.08) value = 0.08;
        paint();
        if (!trickleTimer && !locked) trickle();
    }

    function armBar() {
        if (barOn) {
            if (!trickleTimer && !locked) trickle();
            return;
        }
        if (barTimer) return;
        barTimer = setTimeout(() => {
            barTimer = null;
            if (apiPending + navPending > 0) revealBar();
        }, BAR_DELAY_MS);
    }

    function finishBar() {
        clearTimeout(barTimer);
        barTimer = null;
        stopTrickle();
        locked = false;
        if (!barOn) {
            value = 0;
            return;
        }
        value = 1;
        paint();
        const token = ++hideToken;
        setTimeout(() => {
            if (token !== hideToken) return;
            if (apiPending + navPending > 0) return;
            barOn = false;
            if (bar) bar.hidden = true;
            value = 0;
            paint();
        }, reducedMotion ? 0 : 220);
    }

    function renderNotice() {
        ensure();
        if (!notice) return;
        if (!navigator.onLine) {
            notice.hidden = true;
            return;
        }
        if (failure) {
            const retryable = failure.method === "GET" || failure.method === "HEAD";
            noticeText.textContent = retryable
                ? "The store didn't respond."
                : "The store didn't respond. Please try again.";
            noticeRetry.hidden = !retryable;
            notice.hidden = false;
            notice.classList.add("is-error");
            return;
        }
        notice.classList.remove("is-error");
        if (waking && apiPending > 0) {
            noticeText.textContent = "Waking up the store… This can take a moment.";
            noticeRetry.hidden = true;
            notice.hidden = false;
            return;
        }
        notice.hidden = true;
    }

    function scheduleWake() {
        if (wakeTimer || failure) return;
        wakeTimer = setTimeout(() => {
            wakeTimer = null;
            if (apiPending > 0 && !failure && navigator.onLine) {
                waking = true;
                renderNotice();
            }
        }, WAKE_MS);
    }

    function fail(method) {
        failure = { method: method || "GET" };
        waking = false;
        renderNotice();
    }

    function begin(kind, immediate) {
        const restart = value >= 1;
        if (kind === "api") {
            apiPending += 1;
            if (apiPending === 1) scheduleWake();
        } else {
            navPending += 1;
        }
        if (restart) value = 0.28;
        else if (apiPending + navPending === 1) value = Math.max(value, 0.08);
        if (immediate) revealBar();
        else armBar();
    }

    function end(kind) {
        if (kind === "api") apiPending = Math.max(0, apiPending - 1);
        else navPending = Math.max(0, navPending - 1);
        if (apiPending === 0) {
            clearTimeout(wakeTimer);
            wakeTimer = null;
            waking = false;
        }
        renderNotice();
        if (apiPending + navPending === 0) finishBar();
    }

    function isHealth(url) {
        try {
            return new URL(String(url), location.href).pathname.endsWith("/health");
        } catch (err) {
            return false;
        }
    }

    function isApiUrl(url) {
        const raw = String(url || "");
        if (!raw || raw.startsWith("data:") || raw.startsWith("blob:")) return false;
        try {
            const parsed = new URL(raw, location.href);
            if (parsed.pathname === "/health" || parsed.pathname.endsWith("/health")) return true;
            if (parsed.pathname === "/api" || parsed.pathname.startsWith("/api/")) return true;
            if (parsed.port === "4000") return true;
            if (/(^|\.)onrender\.com$/.test(parsed.hostname)) return true;
            if (typeof API_BASE === "string" && raw.indexOf(API_BASE) === 0) return true;
        } catch (err) {
            return false;
        }
        return false;
    }

    function requestUrl(input) {
        if (typeof input === "string") return input;
        if (input && typeof input.url === "string") return input.url;
        return "";
    }

    function requestMethod(input, init) {
        const method = (init && init.method) || (input && input.method) || "GET";
        return String(method).toUpperCase();
    }

    const nativeFetch = window.fetch.bind(window);
    window.fetch = function ktFetch(input, init) {
        const url = requestUrl(input);
        if (!isApiUrl(url)) return nativeFetch(input, init);

        const method = requestMethod(input, init);
        const quiet = isHealth(url);
        // The bell polls unread count. Skip the progress bar so a
        // 45-second check does not look like the page is loading.
        if (/\/notifications\/unread(?:\?|$)/.test(url)) return nativeFetch(input, init);
        begin("api", false);

        return nativeFetch(input, init).then((res) => {
            if (!quiet) {
                if (res.status === 502 || res.status === 503 || res.status === 504) fail(method);
                else failure = null;
            }
            return res;
        }, (err) => {
            if (!quiet && (!err || err.name !== "AbortError")) fail(method);
            throw err;
        }).finally(() => end("api"));
    };

    function markNavigation() {
        try { sessionStorage.setItem("kt_nav", "1"); } catch (err) { /* private mode */ }
        begin("nav", true);
    }

    document.addEventListener("click", (event) => {
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = event.target.closest && event.target.closest("a[href]");
        if (!link) return;
        if (link.target && link.target !== "_self") return;
        if (link.hasAttribute("download")) return;
        const href = link.getAttribute("href") || "";
        if (!href || href.charAt(0) === "#" || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) return;
        let url;
        try { url = new URL(link.href, location.href); } catch (err) { return; }
        if (url.origin !== location.origin) return;
        if (url.pathname === location.pathname && url.search === location.search) return;
        markNavigation();
    });

    window.addEventListener("pageshow", (event) => {
        if (!event.persisted) return;
        apiPending = 0;
        navPending = 0;
        waking = false;
        stopTrickle();
        barOn = false;
        if (bar) bar.hidden = true;
        value = 0;
        renderNotice();
    });

    try {
        if (sessionStorage.getItem("kt_nav") === "1") {
            sessionStorage.removeItem("kt_nav");
            begin("nav", true);
            window.addEventListener("load", () => setTimeout(() => end("nav"), 160));
        }
    } catch (err) { /* storage blocked */ }

    function showToast(message, type) {
        ensure();
        if (!toasts) return;
        const item = document.createElement("div");
        item.className = "kt-toast kt-toast-" + (type || "info");
        item.setAttribute("role", type === "error" ? "alert" : "status");
        const text = document.createElement("p");
        text.textContent = message;
        const close = document.createElement("button");
        close.type = "button";
        close.className = "kt-toast-close";
        close.setAttribute("aria-label", "Dismiss");
        close.textContent = "×";
        close.addEventListener("click", () => item.remove());
        item.append(text, close);
        toasts.appendChild(item);
        while (toasts.children.length > 3) toasts.removeChild(toasts.firstChild);
        const life = type === "error" ? 6400 : 4200;
        setTimeout(() => {
            item.classList.add("is-leaving");
            setTimeout(() => item.remove(), reducedMotion ? 0 : 200);
        }, life);
    }

    function toast(message, options) {
        const opts = options || {};
        const text = String(message || "").trim();
        if (!text) return;
        if (opts.later) {
            try {
                sessionStorage.setItem("kt_toast", JSON.stringify({ message: text, type: opts.type || "success" }));
            } catch (err) { /* show it now if we cannot keep it */ showToast(text, opts.type); }
            return;
        }
        showToast(text, opts.type || "info");
    }

    try {
        const saved = sessionStorage.getItem("kt_toast");
        if (saved) {
            sessionStorage.removeItem("kt_toast");
            const data = JSON.parse(saved);
            if (data && data.message) showToast(String(data.message), data.type || "success");
        }
    } catch (err) { /* ignore a bad stored toast */ }

    function busy(button, on, label) {
        if (!button) return;
        if (on) {
            if (button.dataset.ktBusy === "1") return;
            button.dataset.ktBusy = "1";
            button.dataset.ktLabel = button.textContent;
            button.disabled = true;
            button.setAttribute("aria-busy", "true");
            button.classList.add("kt-busy");
            if (label) button.textContent = label;
            return;
        }
        if (button.dataset.ktBusy !== "1") return;
        button.classList.remove("kt-busy");
        button.removeAttribute("aria-busy");
        if (button.dataset.ktLabel != null) button.textContent = button.dataset.ktLabel;
        delete button.dataset.ktBusy;
        delete button.dataset.ktLabel;
        button.disabled = false;
    }

    function upload(url, options) {
        const opts = options || {};
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            begin("api", true);
            xhr.open(opts.method || "POST", url);
            const headers = opts.headers || {};
            Object.keys(headers).forEach((key) => {
                if (headers[key]) xhr.setRequestHeader(key, headers[key]);
            });
            xhr.upload.onprogress = (event) => {
                if (!event.lengthComputable || !event.total) return;
                const fraction = event.loaded / event.total;
                locked = true;
                stopTrickle();
                value = Math.max(value, Math.min(0.98, fraction));
                if (!barOn) revealBar();
                else paint();
                if (typeof opts.onProgress === "function") opts.onProgress(fraction);
            };
            xhr.onload = () => {
                if (xhr.status === 502 || xhr.status === 503 || xhr.status === 504) fail("POST");
                else failure = null;
                end("api");
                resolve({
                    ok: xhr.status >= 200 && xhr.status < 300,
                    status: xhr.status,
                    json() {
                        try { return Promise.resolve(JSON.parse(xhr.responseText || "{}")); }
                        catch (err) { return Promise.resolve({}); }
                    },
                });
            };
            xhr.onerror = () => {
                fail("POST");
                end("api");
                reject(new Error("Could not upload that image."));
            };
            xhr.onabort = () => {
                end("api");
                reject(new Error("Upload cancelled."));
            };
            xhr.send(opts.body == null ? null : opts.body);
        });
    }

    function skeletonCard(variant) {
        if (variant === "orders" || variant === "products") {
            return '<div class="kt-skel-block" aria-hidden="true"><span class="kt-skel kt-skel-line"></span><span class="kt-skel kt-skel-line short"></span></div>';
        }
        const home = variant === "home" ? " is-home" : "";
        return '<article class="kt-skel-card' + home + '" aria-hidden="true"><div class="kt-skel kt-skel-media"></div><span class="kt-skel kt-skel-line"></span><span class="kt-skel kt-skel-line short"></span></article>';
    }

    function fillSkeleton(el, count, variant, label) {
        if (!el) return;
        const n = count || 3;
        el.setAttribute("aria-busy", "true");
        let html = '<p class="kt-sr">' + (label || "Loading…") + "</p>";
        for (let i = 0; i < n; i += 1) html += skeletonCard(variant);
        el.innerHTML = html;
    }

    function showProductSkeleton() {
        const detail = document.getElementById("productDetail");
        if (!detail || !detail.hidden || document.getElementById("ktProductSkeleton")) return;
        const el = document.createElement("div");
        el.id = "ktProductSkeleton";
        el.className = "kt-product-skeleton";
        el.setAttribute("role", "status");
        el.setAttribute("aria-busy", "true");
        el.innerHTML = '<p class="kt-sr">Loading this piece…</p>'
            + '<div class="kt-skel kt-skel-media" aria-hidden="true"></div>'
            + '<div aria-hidden="true"><span class="kt-skel kt-skel-line short"></span><span class="kt-skel kt-skel-title"></span><span class="kt-skel kt-skel-line"></span><span class="kt-skel kt-skel-line short"></span></div>';
        detail.insertAdjacentElement("beforebegin", el);
    }

    function clearSkeleton(el) {
        if (!el) return;
        el.removeAttribute("aria-busy");
        if (el.querySelector(".kt-skel, .kt-skel-card, .kt-skel-block")) el.innerHTML = "";
    }

    function armImage(img) {
        if (!img || img.dataset.ktImg === "1") return;
        if (img.getAttribute("loading") !== "lazy") return;
        img.dataset.ktImg = "1";
        const reveal = () => img.classList.add("kt-ready");
        if (img.complete) {
            img.classList.add("kt-lazy", "kt-ready");
            return;
        }
        img.classList.add("kt-lazy", "kt-fade");
        img.addEventListener("load", reveal, { once: true });
        img.addEventListener("error", reveal, { once: true });
    }

    function armTree(node) {
        if (!node || node.nodeType !== 1) return;
        if (node.matches && node.matches("img[loading='lazy']")) armImage(node);
        if (node.querySelectorAll) node.querySelectorAll("img[loading='lazy']").forEach(armImage);
    }

    armTree(document);
    if (window.MutationObserver && document.documentElement) {
        const watcher = new MutationObserver((records) => {
            records.forEach((record) => record.addedNodes.forEach(armTree));
        });
        watcher.observe(document.documentElement, { childList: true, subtree: true });
    }

    window.KTUX = {
        toast,
        busy,
        upload,
        fillSkeleton,
        showProductSkeleton,
        clearSkeleton,
        markNavigation,
    };
})();
