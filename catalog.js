/* ============================================================
   KRINT TUFWALE — live catalogue

   products.js is the static fallback. When the API is up, this
   replaces window.KT_PRODUCTS with the published SQLite rows
   and asks the page to draw again. A product saved in the
   seller desk then shows up without a code change.

   While that request is open, shop and home grids show
   skeletons instead of the saved cards. If the API is asleep
   or unreachable, the static list is drawn and the loading
   layer explains what happened.
   ============================================================ */

(() => {
    if (typeof API_BASE === "undefined") return;

    window.KTCatalog = { status: "loading" };

    const shop = document.getElementById("shopGrid");
    const home = document.getElementById("homeFeaturedGrid");
    if (window.KTUX) {
        if (shop) KTUX.fillSkeleton(shop, 6, "shop", "Loading pieces…");
        if (home) KTUX.fillSkeleton(home, 4, "home", "Loading pieces…");
        KTUX.showProductSkeleton();
    }
    const count = document.getElementById("productCount");
    if (count && shop) count.textContent = "Loading…";

    function reveal(ok) {
        window.KTCatalog.status = ok ? "ready" : "fallback";
        const draw = () => {
            if (typeof window.ktRenderStorefront === "function") window.ktRenderStorefront();
        };
        if (typeof window.ktRenderStorefront === "function") draw();
        else document.addEventListener("kt-storefront-ready", draw, { once: true });
    }

    fetch(`${API_BASE}/products`)
        .then((res) => {
            if (!res.ok) {
                if (window.KTUX && res.status < 502) {
                    KTUX.toast("Could not refresh the catalogue. Showing saved pieces.", { type: "error" });
                }
                return null;
            }
            return res.json();
        })
        .then((data) => {
            if (!data || !Array.isArray(data.products)) {
                reveal(false);
                return;
            }
            window.KT_PRODUCTS = data.products;
            reveal(true);
        })
        .catch(() => reveal(false));
})();
