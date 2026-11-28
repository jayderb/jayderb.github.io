/* ============================================================
   KRINT TUFWALE — cart.js
   Shopping cart module. No dependencies, no frameworks.

   The cart lives in localStorage as [{ id, qty }] pairs only —
   never full product objects. Prices, names and images are
   always joined fresh from products.js when totals are needed,
   so a price change in the catalog is reflected immediately
   for every open bag.

   Exposed API (used by script.js and the cart page):
     Cart.addToCart(id, qty)
     Cart.removeFromCart(id)
     Cart.clear()
     Cart.updateQuantity(id, qty)
     Cart.getCart()
     Cart.getCartCount()
     Cart.getCartTotal()
     Cart.getCartLines()
     Cart.renderCartBadge()
   ============================================================ */

const CART_STORAGE_KEY = "kt_cart";

const Cart = (() => {

    /* --------------------------------------------------------
       STORAGE — read/write the { id, qty } pairs
    -------------------------------------------------------- */

    function read() {
        try {
            const raw = localStorage.getItem(CART_STORAGE_KEY);
            if (!raw) return [];

            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];

            // Keep only well-formed entries; drop anything corrupted
            return parsed
                .filter((entry) => entry && typeof entry.id === "string")
                .map((entry) => ({
                    id: entry.id,
                    size: typeof entry.size === "string" ? entry.size : null,
                    color: typeof entry.color === "string" ? entry.color : null,
                    qty: Number.isInteger(entry.qty) && entry.qty > 0 ? entry.qty : 1,
                }));
        } catch (err) {
            // Private browsing / corrupted data — start with an empty bag
            return [];
        }
    }

    function write(cart) {
        try {
            localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
        } catch (err) {
            console.error("Krint Tufwale: could not save cart.", err);
        }
    }


    /* --------------------------------------------------------
       ACTIONS
    -------------------------------------------------------- */

    function lineKey(entry) {
        return [entry.id, entry.size || "", entry.color || ""].join("::");
    }

    function addToCart(id, qty = 1, variants = {}) {
        if (typeof getProductById !== "function" || !getProductById(id)) {
            console.error(`Krint Tufwale: unknown product "${id}" — not added.`);
            return false;
        }

        const cart = read();
        const amount = Number.isInteger(qty) && qty > 0 ? qty : 1;
        const size = variants.size || null;
        const color = variants.color || null;
        const key = lineKey({ id, size, color });
        const existing = cart.find((entry) => lineKey(entry) === key);

        if (existing) {
            existing.qty += amount;
        } else {
            cart.push({ id, size, color, qty: amount });
        }

        write(cart);
        renderCartBadge();
        if (!(variants && variants.quiet) && typeof window !== "undefined" && window.KTUX && typeof getProductById === "function") {
            const product = getProductById(id);
            const name = product && product.name ? product.name : "Piece";
            KTUX.toast("Added " + name + " to your bag.", { type: "success" });
        }
        return true;
    }

    function removeFromCart(key) {
        const cart = read().filter((entry) => lineKey(entry) !== key);
        write(cart);
        renderCartBadge();
    }

    /* Empty the bag entirely (used after an order is placed) */
    function clear() {
        write([]);
        renderCartBadge();
    }

    /* Setting a quantity of 0 or less removes the line */
    function updateQuantity(key, qty) {
        const cart = read();
        const entry = cart.find((line) => lineKey(line) === key);
        if (!entry) return;

        if (!Number.isInteger(qty) || qty <= 0) {
            removeFromCart(key);
            return;
        }

        entry.qty = Math.min(qty, 99); // sane upper bound per line
        write(cart);
        renderCartBadge();
    }


    /* --------------------------------------------------------
       READ-ONLY HELPERS — joined against products.js
    -------------------------------------------------------- */

    function getCart() {
        return read();
    }

    /* Total number of units across all lines (what the badge shows) */
    function getCartCount() {
        return read().reduce((sum, entry) => sum + entry.qty, 0);
    }

    /* Lines enriched with the live product data, for the cart page.
       Unknown ids (e.g. a product removed from the catalog) are dropped. */
    function getCartLines() {
        if (typeof getProductById !== "function") return [];

        return read()
            .map((entry) => {
                const product = getProductById(entry.id);
                if (!product) return null;
                return {
                    product,
                    size: entry.size,
                    color: entry.color,
                    lineKey: lineKey(entry),
                    qty: entry.qty,
                    lineTotal: product.price * entry.qty,
                };
            })
            .filter(Boolean);
    }

    /* Subtotal in ZMW, computed from the current catalog prices */
    function getCartTotal() {
        return getCartLines().reduce((sum, line) => sum + line.lineTotal, 0);
    }


    /* --------------------------------------------------------
       BADGE — the .cart-count element in the navbar bag icon
    -------------------------------------------------------- */

    let paintedCount = null;

    function renderCartBadge() {
        if (typeof document === "undefined") return;

        const badges = document.querySelectorAll(".cart-count");
        const count = getCartCount();
        const changed = paintedCount !== null && paintedCount !== count;
        paintedCount = count;
        const motion = typeof window !== "undefined"
            && window.matchMedia
            && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        badges.forEach((badge) => {
            badge.textContent = count > 99 ? "99+" : String(count);
            badge.classList.toggle("has-items", count > 0);
            if (changed && !motion) {
                badge.classList.remove("kt-bump");
                void badge.offsetWidth;
                badge.classList.add("kt-bump");
            }
        });
    }


    return {
        addToCart,
        removeFromCart,
        clear,
        updateQuantity,
        getCart,
        getCartCount,
        getCartTotal,
        getCartLines,
        renderCartBadge,
    };
})();

/* Exposed on window so the cart is inspectable in devtools
   and available to any script on the page */
window.Cart = Cart;


/* Paint the badge as soon as the module loads (script tag sits
   at the end of <body>, so the navbar already exists) */
if (typeof document !== "undefined") {
    Cart.renderCartBadge();
}