/* ============================================================
   KRINT TUFWALE — live catalogue

   products.js is the static fallback. When the API is up, this
   replaces window.KT_PRODUCTS with the published SQLite rows
   and asks the page to draw again. A product saved in the
   seller desk then shows up without a code change.

   If the API is asleep or unreachable, the static list stays.
   ============================================================ */

(() => {
    if (typeof API_BASE === "undefined") return;

    let pending = null;

    function apply(products) {
        window.KT_PRODUCTS = products;
        if (typeof window.ktRenderStorefront === "function") {
            window.ktRenderStorefront();
            return;
        }
        if (pending) return;
        pending = true;
        document.addEventListener("kt-storefront-ready", () => {
            if (typeof window.ktRenderStorefront === "function") window.ktRenderStorefront();
        }, { once: true });
    }

    fetch(`${API_BASE}/products`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
            if (!data || !Array.isArray(data.products)) return;
            apply(data.products);
        })
        .catch(() => {});
})();
