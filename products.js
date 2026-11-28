/* ============================================================
   KRINT TUFWALE — products.js
   Canonical product catalog for the whole frontend.

   shop.html (grid), product.html (detail page) and cart.html
   (line items + totals) all read from this one list, so names,
   prices and images only ever need to be updated here.

   NOTE FOR THE FUTURE: the shop reads this list first, then
   replaces it with GET /api/products when the API is up. The
   API's SQLite catalogue is what the seller desk edits. This
   file is the static fallback (and the input to `npm run seo`).
   src/products-catalog.js must keep the same ids and prices.
   After a price or product change here, update that file too,
   then run `npm run seo`.
   ============================================================ */

const KT_PRODUCTS = [
    {
        id: "cotton-overshirt",
        sizes: ["S","M","L","XL"],
        colors: ["Cream","Green","Black"],
        name: "Cotton Overshirt",
        category: "shirts",
        price: 1250,
        image: "images/products/overshirt.jpg",
        fit: "Relaxed Fit",
        badge: "New",
        order: 1,
    },
    {
        id: "straight-leg-trouser",
        sizes: ["S","M","L","XL"],
        colors: ["Black","Brown","Grey"],
        name: "Straight Leg Trouser",
        category: "trousers",
        price: 980,
        image: "images/products/trousers.jpg",
        fit: "Tailored Fit",
        badge: null,
        order: 2,
    },
    {
        id: "classic-cotton-shirt",
        sizes: ["S","M","L","XL"],
        colors: ["Cream","Black","Green"],
        name: "Classic Cotton Shirt",
        category: "shirts",
        price: 1100,
        image: "images/products/shirt.jpg",
        fit: "Regular Fit",
        badge: null,
        order: 3,
    },
    {
        id: "fine-knit-polo",
        sizes: ["S","M","L","XL"],
        colors: ["Black","Cream","Brown"],
        name: "Fine Knit Polo",
        category: "knitwear",
        price: 850,
        image: "images/products/knit.jpg",
        fit: "Soft Knit",
        badge: null,
        order: 4,
    },
    {
        id: "structured-jacket",
        sizes: ["S","M","L","XL"],
        colors: ["Black","Brown","Grey"],
        name: "Structured Jacket",
        category: "outerwear",
        price: 1850,
        image: "images/products/jacket.png",
        fit: "Relaxed Tailoring",
        badge: "Featured",
        order: 5,
    },
    {
        id: "everyday-polo",
        sizes: ["S","M","L","XL"],
        colors: ["Black","Cream","Green"],
        name: "Everyday Polo",
        category: "shirts",
        price: 650,
        image: "images/products/polo.jpg",
        fit: "Classic Fit",
        badge: null,
        order: 6,
    },
    {
        id: "leather-belt",
        sizes: ["One Size"],
        colors: ["Black","Brown"],
        name: "Leather Belt",
        category: "accessories",
        price: 480,
        image: "images/products/belt.jpg",
        fit: "Full Grain Leather",
        badge: null,
        order: 7,
    },
    {
        id: "relaxed-pleated-trouser",
        sizes: ["S","M","L","XL"],
        colors: ["Black","Grey","Brown"],
        name: "Relaxed Pleated Trouser",
        category: "trousers",
        price: 1150,
        image: "images/products/trouser-2.jpg",
        fit: "Wide Leg",
        badge: null,
        order: 8,
    },
    // TODO: material is unknown — do not describe this piece as leather.
    // TODO: sizes are the catalogue default (S–XL); measurements are not confirmed.
    // TODO: stock is unknown. It is listed for sale with no inventory count.
    {
        id: "cropped-jacket",
        sizes: ["S", "M", "L", "XL"],
        colors: ["Coral", "Onyx", "Lime", "Sage", "Khaki"],
        swatches: {
            Coral: "#e07d84",
            Onyx: "#1a1a1a",
            Lime: "#8d8644",
            Sage: "#b7c4c0",
            Khaki: "#6b5e46",
        },
        colorImages: {
            Coral: "images/products/cropped-jacket/coral.webp",
            Onyx: "images/products/cropped-jacket/onyx.webp",
            Lime: "images/products/cropped-jacket/lime.webp",
            Sage: "images/products/cropped-jacket/sage.webp",
            Khaki: "images/products/cropped-jacket/khaki.webp",
        },
        name: "The Cropped Jacket",
        description: "Ladies' cropped jacket with a stand collar, snap-button collar, two welt chest pockets, long sleeves and a black inner zip placket.",
        category: "outerwear",
        collection: "",
        price: 200,
        pricePrefix: "K",
        // hero.webp is the five-jacket group shot. Cards and the page
        // thumbnail use one jacket. Onyx is the default colour.
        image: "images/products/cropped-jacket/onyx.webp",
        fit: "Cropped",
        badge: "Promotion",
        availability: "unknown",
        stock: null,
        featured: false,
        order: 9,
    },
];


/* Look up a single product by its id (returns undefined if unknown).
   Reads window.KT_PRODUCTS so a live catalogue can replace the static list. */

function getProductById(id) {
    const list = (typeof window !== "undefined" && window.KT_PRODUCTS) || KT_PRODUCTS;
    return list.find((product) => product.id === id);
}


/* Money helper — every price on the site renders through this.
   Prices are plain numbers (ZMW), formatted with thousands separators.
   A piece can set pricePrefix "K" to show K200 instead of ZMW 200. */

function formatZMW(amount) {
    return `ZMW ${Number(amount).toLocaleString("en-US")}`;
}

function formatProductPrice(product, amount) {
    const value = amount == null ? product.price : amount;
    if (product && product.pricePrefix === "K") {
        return `K${Number(value).toLocaleString("en-US")}`;
    }
    if (product && product.priceLabel && Number(value) === Number(product.price)) {
        return product.priceLabel;
    }
    return formatZMW(value);
}

/* Exposed on window so the catalog is inspectable in devtools
   and available to any script on the page */
window.KT_PRODUCTS = KT_PRODUCTS;