/* ============================================================
   KRINT TUFWALE — script.js
   ============================================================ */

/* 1. NAVBAR — sticky scroll behaviour */
const header = document.querySelector('header');
if (header) {
    window.addEventListener('scroll', () => {
        header.classList.toggle('scrolled', window.scrollY > 80);
    });
}

/* 0. MOBILE NAV — hamburger toggle */
const menuToggle = document.querySelector('.menu-toggle');
const mobileNav = document.querySelector('header nav');

if (menuToggle && mobileNav) {
    menuToggle.addEventListener('click', () => {
        mobileNav.classList.toggle('nav-open');
        menuToggle.classList.toggle('active');
    });
}


/* 2. SCROLL REVEAL */
const revealElements = document.querySelectorAll('.reveal');
const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            revealObserver.unobserve(entry.target);
        }
    });
}, { threshold: 0.15 });
revealElements.forEach(el => revealObserver.observe(el));

/* Authentication + the API base live in config.js/auth.js
   (loaded before this file): JWT in sessionStorage,
   Authorization: Bearer — see window.KTAuth. Add to Cart is
   gated on sign-in: signed-out visitors go to login.html
   (with a ?next= hop back). */

function navigateTo(url) {
    // Test seam — in the browser this is a plain navigation
    if (typeof window.__ktTestNavigate === 'function') {
        window.__ktTestNavigate(url);
        return;
    }
    if (window.KTUX) KTUX.markNavigation();
    window.location.href = url;
}

function assetUrl(path) {
    if (!path) return "";
    if (/^(?:https?:)?\/\//.test(path)) return path;
    if (path.charAt(0) === "/") {
        if (path.indexOf("/api/") === 0 && typeof API_BASE === "string") {
            return API_BASE.replace(/\/api$/, "") + path;
        }
        return path;
    }
    return `/${path.replace(/^\.\//, "")}`;
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[character]);
}

function catalogue() {
    return (typeof window !== "undefined" && window.KT_PRODUCTS) || [];
}

function productImageFor(product, color) {
    if (product && color && product.colorImages && product.colorImages[color]) {
        return product.colorImages[color];
    }
    return product ? product.image : "";
}

/* Colours that have their own photograph. Pieces without
   colorImages keep a single card image. */
function colourVariants(product) {
    const images = product && product.colorImages;
    if (!images) return [];
    const listed = (product.colors || []).filter((name) => images[name]);
    const extra = Object.keys(images).filter((name) => images[name] && !listed.includes(name));
    return listed.concat(extra);
}

function defaultColour(product) {
    const names = colourVariants(product);
    if (!names.length) return "";
    const image = String((product && product.image) || "").replace(/^\.\//, "");
    const match = names.find((name) => {
        const src = String(product.colorImages[name] || "").replace(/^\.\//, "");
        return src && (image === src || image.endsWith(src.split("/").pop()));
    });
    return match || names[0];
}

function colourQuery(href, colour) {
    if (!colour) return href;
    const [path, query] = String(href || "").split("?");
    const params = new URLSearchParams(query || "");
    params.set("colour", colour);
    return `${path}?${params.toString()}`;
}

function colourFromLocation() {
    const params = new URLSearchParams(window.location.search);
    return params.get("colour") || params.get("color") || "";
}

function swatchRow(product) {
    const names = colourVariants(product);
    if (names.length < 2) return "";
    const selected = defaultColour(product);
    const buttons = names.map((name) =>
        '<button type="button" class="card-swatch" data-card-color="' + escapeHtml(name) + '" aria-pressed="' + (name === selected ? "true" : "false") + '" aria-label="' + escapeHtml(name) + '" title="' + escapeHtml(name) + '"><span style="--swatch-color:' + escapeHtml(swatchFor(product, name)) + '"></span></button>'
    ).join("");
    return '<div class="card-swatches" role="group" aria-label="Colours">' + buttons + "</div>";
}

function preloadColourImages(product) {
    colourVariants(product).forEach((name) => {
        const src = assetUrl(product.colorImages[name]);
        if (!src) return;
        const img = new Image();
        img.decoding = "async";
        img.src = src;
    });
}

function cardThumb(product) {
    const colour = defaultColour(product);
    return colour ? productImageFor(product, colour) : product.image;
}

function swatchFor(product, color) {
    const known = { Black: "#171717", Cream: "#e8dfcf", Brown: "#79543a", Grey: "#858585", Green: "#536b4d" };
    if (product && product.swatches && product.swatches[color]) return product.swatches[color];
    return known[color] || "#ccc";
}

function productPageHref(id) {
    return `/pieces/${encodeURIComponent(id)}.html`;
}

function pageProductId() {
    if (document.body && document.body.dataset.productId) {
        return document.body.dataset.productId;
    }
    const match = window.location.pathname.match(/\/pieces\/([a-z0-9-]+)\.html$/i);
    if (match) return match[1];
    return new URLSearchParams(window.location.search).get("id");
}

function currentRelativeUrl() {
    return location.pathname + location.search;
}

function requireLoginBeforeAction() {
    navigateTo(`/login.html?next=${encodeURIComponent(currentRelativeUrl())}`);
}

/* =========================================================
   3. CAMPAIGN BANNER — Optimized Parallax
   ========================================================= */

const campaign = document.querySelector('.campaign');

if (campaign) {
    let ticking = false;

    const updateParallax = () => {
        const scrolled = window.scrollY - campaign.offsetTop;

        campaign.style.backgroundPositionY =
            `calc(50% + ${scrolled * 0.3}px)`;

        ticking = false;
    };

    const onScroll = () => {
        if (!ticking) {
            window.requestAnimationFrame(updateParallax);
        }
    };

    const campaignObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {

            if (entry.isIntersecting) {
                window.addEventListener(
                    'scroll',
                    onScroll,
                    { passive: true }
                );

                onScroll();

            } else {
                window.removeEventListener('scroll', onScroll);
            }

        });
    }, {
        threshold: 0
    });

    campaignObserver.observe(campaign);
}
/* =========================================================
   4b. PAGE RENDERING — shop grid, product detail, cart page
   These run before the Add to Cart bindings below, so
   buttons created here are picked up by section 5.
   ========================================================= */

/* SHOP GRID — products.js, then the live catalogue when the API answers. */
function renderShopGrid() {
    const shopGrid = document.getElementById("shopGrid");
    if (!shopGrid) return;
    shopGrid.removeAttribute("aria-busy");
    const countEl = document.getElementById("productCount");
    if (!catalogue().length) {
        shopGrid.innerHTML = "";
        if (countEl) countEl.textContent = "0 Pieces";
        return;
    }
    if (countEl) {
        const total = catalogue().length;
        countEl.textContent = total === 1 ? "1 Piece" : total + " Pieces";
    }

    shopGrid.innerHTML = catalogue()
        .slice()
        .sort((a, b) => a.order - b.order)
        .map(product => {
            const colour = defaultColour(product);
            const thumb = cardThumb(product);
            const href = colourQuery(productPageHref(product.id), colour);
            return `
            <article
                class="product-card"
                data-category="${escapeHtml(product.category)}"
                data-price="${Number(product.price)}"
                data-order="${Number(product.order) || 0}"
                data-product-id="${escapeHtml(product.id)}"
            >

                <div class="product-media">
                <a
                    href="${href}"
                    class="product-link"
                >

                    <div class="product-image">

                        <img
                            src="${assetUrl(thumb)}"
                            alt="${escapeHtml(product.name)}${colour ? " in " + escapeHtml(colour) : ""}"
                            loading="lazy"
                        >

                        ${product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ""}

                        <span class="quick-view">
                            View Piece
                            <span>→</span>
                        </span>

                    </div>

                </a>
                ${swatchRow(product)}
                </div>


                <div class="product-details">

                    <div>

                        <h2>
                            ${escapeHtml(product.name)}
                        </h2>

                        <p>
                            ${escapeHtml(product.fit)}
                        </p>

                    </div>


                    <div class="product-details-side">

                        <span class="product-price">
                            ${escapeHtml(formatProductPrice(product))}
                        </span>


                        <button
                            type="button"
                            class="add-to-cart"
                            data-product-id="${escapeHtml(product.id)}"
                            ${colour ? `data-variant-color="${escapeHtml(colour)}"` : ""}
                            aria-label="Add ${escapeHtml(product.name)} to cart"
                        >
                            Choose Options
                        </button>

                    </div>

                </div>

            </article>
        `;
        })
        .join("");
    catalogue().forEach(preloadColourImages);
}


/* HOME FEATURED — featured pieces first, then the rest, four cards.
   With no featured flags set, this is still the first four by order. */
function renderHomeFeatured() {
    const homeFeaturedGrid = document.getElementById("homeFeaturedGrid");
    if (!homeFeaturedGrid) return;
    homeFeaturedGrid.removeAttribute("aria-busy");
    if (!catalogue().length) {
        homeFeaturedGrid.innerHTML = "";
        return;
    }

    const ordered = catalogue().slice().sort((a, b) => a.order - b.order);
    const featuredProducts = ordered.filter((product) => product.featured).concat(
        ordered.filter((product) => !product.featured)
    ).slice(0, 4);

    homeFeaturedGrid.innerHTML = featuredProducts.map(product => {
        const colour = defaultColour(product);
        const href = colourQuery(productPageHref(product.id), colour);
        return `
        <article class="home-product-card" data-product-id="${escapeHtml(product.id)}">
            <div class="product-media">
            <a class="home-product-image" href="${href}" aria-label="View ${escapeHtml(product.name)}">
                <img src="${assetUrl(cardThumb(product))}" alt="${escapeHtml(product.name)}${colour ? " in " + escapeHtml(colour) : ""}" loading="lazy">
                ${product.badge ? `<span class="home-product-badge">${escapeHtml(product.badge)}</span>` : ""}
            </a>
            ${swatchRow(product)}
            </div>
            <div class="home-product-info">
                <div>
                    <h3>${escapeHtml(product.name)}</h3>
                    <p>${escapeHtml(product.fit)}</p>
                </div>
                <span>${escapeHtml(formatProductPrice(product))}</span>
            </div>
            <a class="home-product-link" href="${href}">
                View Piece <span aria-hidden="true">→</span>
            </a>
        </article>
    `;
    }).join("");
    featuredProducts.forEach(preloadColourImages);
}

/* PRODUCT DETAIL — colour buttons swap the photograph and the
   chosen colour is stored on the add-to-cart button for the bag. */
const detailState = { size: null, color: null, product: null };

function refreshAskWhatsapp() {
    const link = document.getElementById("askWhatsapp");
    if (!link || !link.dataset.waBase) return;
    const generic = link.dataset.waMessage || "Hi Krint Tufwale, I'd like to ask about an order";
    const product = detailState.product;
    let message = generic;
    if (product && product.name) {
        const prefix = generic.replace(/\s+an order\.?$/i, "");
        message = prefix + " " + product.name;
        if (detailState.color) message += " in " + detailState.color;
    }
    const base = link.dataset.waBase;
    const join = base.indexOf("?") === -1 ? "?" : "&";
    link.href = base + join + "text=" + encodeURIComponent(message).replace(/'/g, "%27");
}

function updateVariantHint() {
    refreshAskWhatsapp();
    const product = detailState.product;
    const detailButton = document.getElementById("detailAddToCart");
    const variantHint = document.getElementById("variantSelectionHint");
    const sizeLabel = document.getElementById("selectedSizeLabel");
    const colorLabel = document.getElementById("selectedColorLabel");
    if (!product || !detailButton || !variantHint) return;

    const soldOut = product.availability === "out_of_stock";
    const complete = Boolean(detailState.size && detailState.color);
    if (sizeLabel) sizeLabel.textContent = detailState.size ? "— " + detailState.size : "";
    if (colorLabel) colorLabel.textContent = detailState.color ? "— " + detailState.color : "";
    if (soldOut) variantHint.textContent = "This piece is sold out.";
    else if (complete) variantHint.textContent = detailState.size + " · " + detailState.color + " selected.";
    else if (detailState.color) variantHint.textContent = detailState.color + " selected. Choose your size to continue.";
    else variantHint.textContent = "Choose your size and colour to continue.";
    detailButton.disabled = soldOut || !complete;
    detailButton.dataset.variantSize = detailState.size || "";
    detailButton.dataset.variantColor = detailState.color || "";
    detailButton.dataset.productId = product.id;
}

function renderProductDetail() {
    const skeleton = document.getElementById("ktProductSkeleton");
    if (skeleton) skeleton.remove();
    const productDetail = document.getElementById("productDetail");
    if (!productDetail || typeof getProductById !== "function") return;

    const productId = pageProductId();
    const product = getProductById(productId);
    const notFound = document.getElementById("productNotFound");

    if (!product) {
        productDetail.hidden = true;
        detailState.product = null;
        if (notFound && productId) notFound.hidden = false;
        return;
    }

    if (notFound) notFound.hidden = true;
    detailState.product = product;
    detailState.size = null;
    detailState.color = null;

    document.title = `${product.name} | Krint Tufwale`;
    const breadcrumb = document.getElementById("breadcrumbName");
    if (breadcrumb) breadcrumb.textContent = product.name;

    const productImage = document.getElementById("productImage");
    if (productImage) {
        productImage.src = assetUrl(product.image);
        productImage.alt = product.name;
    }

    const categoryLabels = {
        shirts: "Shirts",
        trousers: "Trousers",
        outerwear: "Outerwear",
        knitwear: "Knitwear",
        accessories: "Accessories",
    };
    const categoryEl = document.getElementById("productCategory");
    if (categoryEl) categoryEl.textContent = categoryLabels[product.category] || product.category;
    const nameEl = document.getElementById("productName");
    if (nameEl) nameEl.textContent = product.name;
    const fitEl = document.getElementById("productFit");
    if (fitEl) fitEl.textContent = product.fit || "";
    const priceEl = document.getElementById("productPrice");
    if (priceEl) priceEl.textContent = formatProductPrice(product);

    const descriptionEl = document.getElementById("productDescription");
    if (descriptionEl) {
        descriptionEl.textContent = product.description || "";
        descriptionEl.hidden = !product.description;
    }

    const sizeOptions = document.getElementById("productSizes");
    const colorOptions = document.getElementById("productColors");
    const sizeGroup = document.getElementById("sizeVariantGroup");
    const colorGroup = document.getElementById("colorVariantGroup");

    if (sizeOptions) {
        sizeOptions.innerHTML = (product.sizes || []).map((size) =>
            '<button type="button" class="variant-size-btn" data-size="' + escapeHtml(size) + '" aria-pressed="false">' + escapeHtml(size) + '</button>'
        ).join("");
    }

    if (colorOptions) {
        colorOptions.innerHTML = (product.colors || []).map((color) =>
            '<button type="button" class="variant-color-btn" data-color="' + escapeHtml(color) + '" aria-label="' + escapeHtml(color) + '" aria-pressed="false" title="' + escapeHtml(color) + '"><span style="--swatch-color:' + escapeHtml(swatchFor(product, color)) + '"></span><small>' + escapeHtml(color) + '</small></button>'
        ).join("");
    }

    if (product.sizes && product.sizes.length === 1 && product.sizes[0] === "One Size") {
        detailState.size = "One Size";
        const only = sizeOptions && sizeOptions.querySelector("button");
        if (only) only.setAttribute("aria-pressed", "true");
    }

    const requested = colourFromLocation();
    const known = (product.colors || []).find((name) => name.toLowerCase() === requested.toLowerCase());
    if (known && colorOptions) {
        detailState.color = known;
        const choice = [...colorOptions.querySelectorAll("[data-color]")].find((button) => button.dataset.color === known);
        if (choice) choice.setAttribute("aria-pressed", "true");
        const next = productImageFor(product, known);
        if (productImage && next) {
            productImage.src = assetUrl(next);
            productImage.alt = product.name + " in " + known;
        }
    }

    if (sizeGroup) sizeGroup.hidden = !product.sizes || !product.sizes.length;
    if (colorGroup) colorGroup.hidden = !product.colors || !product.colors.length;
    updateVariantHint();
    productDetail.hidden = false;
    preloadColourImages(product);
}

function bindProductDetail() {
    const productDetail = document.getElementById("productDetail");
    if (!productDetail || productDetail.dataset.bound === "1") return;
    productDetail.dataset.bound = "1";

    productDetail.addEventListener("click", (event) => {
        const sizeChoice = event.target.closest("[data-size]");
        const colorChoice = event.target.closest("[data-color]");
        if (sizeChoice) {
            detailState.size = sizeChoice.dataset.size;
            productDetail.querySelectorAll("[data-size]").forEach((button) => {
                button.setAttribute("aria-pressed", String(button === sizeChoice));
            });
            updateVariantHint();
        }
        if (colorChoice && detailState.product) {
            detailState.color = colorChoice.dataset.color;
            productDetail.querySelectorAll("[data-color]").forEach((button) => {
                button.setAttribute("aria-pressed", String(button === colorChoice));
            });
            const productImage = document.getElementById("productImage");
            const next = productImageFor(detailState.product, detailState.color);
            if (productImage && next) {
                productImage.src = assetUrl(next);
                productImage.alt = detailState.product.name + " in " + detailState.color;
            }
            updateVariantHint();
        }
    });

    const qtyInput = document.getElementById("productQty");
    document.querySelectorAll("#productDetail .qty-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (!qtyInput) return;
            const step = Number(btn.dataset.step);
            const current = parseInt(qtyInput.value, 10) || 1;
            qtyInput.value = Math.min(10, Math.max(1, current + step));
        });
    });
    if (qtyInput) {
        qtyInput.addEventListener("change", () => {
            const current = parseInt(qtyInput.value, 10) || 1;
            qtyInput.value = Math.min(10, Math.max(1, current));
        });
    }
}


/* CART PAGE (cart.html) — renders the bag's line items and
   subtotal from cart.js */
const cartItemsEl = document.getElementById("cartItems");

function escapeCartText(value) {
    return String(value || "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    })[character]);
}

function renderCartPage() {

    if (!cartItemsEl || typeof Cart === "undefined") return;

    const lines = Cart.getCartLines();
    const summary = document.getElementById("cartSummary");
    const emptyState = document.getElementById("cartEmpty");

    if (lines.length === 0) {

        cartItemsEl.innerHTML = "";
        if (summary) summary.hidden = true;
        if (emptyState) emptyState.hidden = false;
        return;
    }

    if (summary) summary.hidden = false;
    if (emptyState) emptyState.hidden = true;

    cartItemsEl.innerHTML = lines.map(({ product, size, color, lineKey, qty, lineTotal }) => `

        <article class="cart-line" data-id="${product.id}" data-line-key="${lineKey}">

            <a
                class="cart-line-image"
                href="${productPageHref(product.id)}"
            >
                <img
                    src="${assetUrl(productImageFor(product, color))}"
                    alt="${escapeHtml(product.name)}"
                    loading="lazy"
                    decoding="async"
                >
            </a>


            <div class="cart-line-info">

                <h3>
                    <a href="${productPageHref(product.id)}">
                        ${product.name}
                    </a>
                </h3>

                <p>
                    ${escapeCartText(product.fit)} — ${escapeCartText(formatProductPrice(product))}<br><span class="cart-variant-details">${size ? "Size: " + escapeCartText(size) : "Size not selected"} · ${color ? "Colour: " + escapeCartText(color) : "Colour not selected"}</span>
                </p>


                <div class="qty-selector cart-qty">

                    <button
                        type="button"
                        class="qty-btn"
                        data-cart-action="decrease"
                        data-line-key="${lineKey}"
                        aria-label="Decrease quantity"
                    >
                        −
                    </button>


                    <input
                        type="number"
                        value="${qty}"
                        min="1"
                        max="10"
                        data-line-key="${lineKey}"
                        aria-label="Quantity for ${product.name}"
                    >


                    <button
                        type="button"
                        class="qty-btn"
                        data-cart-action="increase"
                        data-line-key="${lineKey}"
                        aria-label="Increase quantity"
                    >
                        +
                    </button>

                </div>

            </div>


            <div class="cart-line-side">

                <span class="cart-line-total">
                    ${escapeCartText(formatProductPrice(product, lineTotal))}
                </span>


                <button
                    type="button"
                    class="cart-remove"
                    data-cart-action="remove"
                    data-line-key="${lineKey}"
                >
                    Remove
                </button>

            </div>

        </article>
    `).join("");

    const subtotal = document.getElementById("cartSubtotal");

    if (subtotal) {
        subtotal.textContent = formatZMW(Cart.getCartTotal());
    }
}

if (cartItemsEl && typeof Cart !== "undefined") {

    renderCartPage();

    // One delegated listener covers every stepper and remove
    // button, including buttons in later re-renders
    cartItemsEl.addEventListener("click", (e) => {

        const actionBtn = e.target.closest("[data-cart-action]");
        if (!actionBtn) return;

        const key = actionBtn.dataset.lineKey;
        const action = actionBtn.dataset.cartAction;
        const line = Cart.getCart().find((entry) => [entry.id, entry.size || "", entry.color || ""].join("::") === key);

        if (action === "remove") {

            Cart.removeFromCart(key);

        } else if (action === "increase") {

            Cart.updateQuantity(key, (line ? line.qty : 0) + 1);

        } else if (action === "decrease") {

            Cart.updateQuantity(key, (line ? line.qty : 1) - 1);
        }

        renderCartPage();
    });

    // Typing a quantity straight into the input
    cartItemsEl.addEventListener("change", (e) => {

        if (!e.target.matches("input[type='number']")) return;

        const qty = parseInt(e.target.value, 10) || 1;
        Cart.updateQuantity(e.target.dataset.lineKey, Math.min(10, Math.max(1, qty)));

        renderCartPage();
    });
}


/* CHECKOUT (cart.html) — demo stage. Places the order through
   POST /api/orders (which re-prices everything server-side from
   products-catalog), clears the bag and hops to the
   confirmation page. Name/email are NOT asked for: they come
   from the signed-in account (KTAuth) on the server. */
const checkoutForm = document.getElementById("checkoutForm");

if (checkoutForm && typeof Cart !== "undefined") {

    const phoneInput = document.getElementById("checkoutPhone");
    const addressInput = document.getElementById("checkoutAddress");
    const checkoutStatus = checkoutForm.querySelector(".form-status");
    const checkoutBtn = document.getElementById("checkoutBtn");

    // Remind the user who is placing the order (name/email come
    // from the account, so the form only asks for the rest)
    function renderOrderingAs() {
        const el = document.getElementById("cartOrderingAs");
        if (!el) return;

        const currentUser = (typeof KTAuth !== "undefined") ? KTAuth.getUser() : null;

        if (currentUser && currentUser.name) {
            el.textContent = `Ordering as ${currentUser.name} (${currentUser.email})`;
            el.hidden = false;
            if (phoneInput && !phoneInput.value && currentUser.phone) {
                phoneInput.value = currentUser.phone;
            }
            if (addressInput && !addressInput.value && currentUser.deliveryAddress) {
                addressInput.value = currentUser.deliveryAddress;
            }
        } else {
            el.hidden = true;
        }
    }
    renderOrderingAs();
    // Re-render when the session check resolves (or the user signs out)
    document.addEventListener("kt:auth", renderOrderingAs);
    if (typeof KTAuth !== "undefined" && KTAuth.ready) {
        KTAuth.ready.then(renderOrderingAs);
    }

    function setCheckoutError(message) {
    if (!checkoutStatus) return;
    checkoutStatus.textContent = message;
    checkoutStatus.hidden = !message;
}

    function validateCheckout() {
        let ok = true;

        const phone = phoneInput.value.trim();
        const address = addressInput.value.trim();

        phoneInput.classList.remove("input-error");
        addressInput.classList.remove("input-error");

        // Same loose pattern the backend uses: +260..., 097..., etc.
        if (!/^[+\d][\d\s\-()]{6,19}$/.test(phone)) {
            phoneInput.classList.add("input-error");
            ok = false;
        }

        if (address.length < 5 || address.length > 300) {
            addressInput.classList.add("input-error");
            ok = false;
        }

        if (!ok) {
            setCheckoutError(
                "Please enter a valid phone number and a delivery address (5+ characters)."
            );
        }
        return ok;
    }

    checkoutForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        setCheckoutError("");

        if (Cart.getCartCount() === 0) {
            setCheckoutError("Your bag is empty.");
            return;
        }

        if (typeof KTAuth === "undefined") {
            setCheckoutError("Could not reach the sign-in service. Please refresh and try again.");
            return;
        }

        // Session check first — expired tokens redirect cleanly
        const currentUser = await KTAuth.ready;

        if (!currentUser) {
            requireLoginBeforeAction();
            return;
        }

        if (!validateCheckout()) return;

        const cartLines = Cart.getCartLines();
        if (cartLines.some((line) => !line.size || !line.color)) {
            setCheckoutError("Please choose a size and colour for every item. Remove older unconfigured items and add them again from their product page.");
            return;
        }

        // The server verifies product, size and colour, then recalculates prices.
        const items = cartLines.map((line) => ({
            id: line.product.id,
            qty: line.qty,
            size: line.size,
            color: line.color,
        }));

        const payload = {
            items,
            phone: phoneInput.value.trim(),
            deliveryAddress: addressInput.value.trim(),
        };

        // Optional map pin from delivery-map.js
        const pin = (typeof KTDelivery !== "undefined") ? KTDelivery.getPin() : null;
        if (pin) {
            payload.deliveryLat = pin.lat;
            payload.deliveryLng = pin.lng;
        }

        if (window.KTUX) KTUX.busy(checkoutBtn, true, "Placing order…");
        else checkoutBtn.disabled = true;
        let placed = false;

        try {
            const res = await KTAuth.authFetch(`${API_BASE}/orders`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            const data = await res.json();

            // Session died mid-checkout — sign in, then come back
            // to the bag to finish the order
            if (res.status === 401) {
                requireLoginBeforeAction();
                return;
            }

            if (!res.ok) {
                const detail = data.details
                    ? Object.values(data.details)[0]
                    : data.error;
                const message = detail || "Could not place your order. Please try again.";
                setCheckoutError(message);
                if (window.KTUX) KTUX.toast(message, { type: "error" });
                return;
            }

            // Order placed — empty the bag and confirm
            placed = true;
            Cart.clear();
            if (window.KTUX) KTUX.toast("Order placed.", { type: "success", later: true });
            navigateTo(`order-confirmation.html?orderId=${data.orderId}`);

        } catch (err) {
            setCheckoutError("Network error. Is the backend running? Please try again.");
            if (window.KTUX) KTUX.toast("The store didn't respond. Please try again.", { type: "error" });
        } finally {
            if (!placed) {
                if (window.KTUX) KTUX.busy(checkoutBtn, false);
                else checkoutBtn.disabled = false;
            }
        }
    });
}


/* ORDER CONFIRMATION (order-confirmation.html?orderId=N) —
   fetches the just-placed order via the authenticated endpoint
   and renders it. Handles signed-out, not-found and backend
   error states. */
const orderContent = document.getElementById("orderContent");

if (orderContent && typeof KTAuth !== "undefined") {

    const stateEls = {
        content: orderContent,
        needsAuth: document.getElementById("orderNeedsAuth"),
        notFound: document.getElementById("orderNotFound"),
        error: document.getElementById("orderError"),
    };

    function showOrderState(name) {
        Object.entries(stateEls).forEach(([key, el]) => {
            if (el) el.hidden = key !== name;
        });
    }

    function formatOrderDate(sqlDate) {
        try {
            // sqlite datetime('now') is 'YYYY-MM-DD HH:MM:SS' (UTC)
            const date = new Date(String(sqlDate).replace(" ", "T") + "Z");
            if (Number.isNaN(date.getTime())) return "";
            return date.toLocaleDateString("en-GB", {
                day: "numeric",
                month: "long",
                year: "numeric",
            });
        } catch (err) {
            return "";
        }
    }

    async function loadOrder() {

        const orderId = Number(
            new URLSearchParams(location.search).get("orderId")
        );

        if (!Number.isInteger(orderId) || orderId < 1) {
            showOrderState("notFound");
            return;
        }

        // Come back here after signing in
        const signInLink = document.getElementById("orderSignInLink");
        if (signInLink) {
            signInLink.href = `login.html?next=${encodeURIComponent(
                currentRelativeUrl()
            )}`;
        }

        try {
            const res = await KTAuth.authFetch(`${API_BASE}/orders/${orderId}`);

            if (res.status === 401) {
                showOrderState("needsAuth");
                return;
            }

            if (res.status === 404) {
                showOrderState("notFound");
                return;
            }

            if (!res.ok) {
                showOrderState("error");
                return;
            }

            const { order } = await res.json();

            document.getElementById("orderNumber").textContent =
                `KT-${String(order.id).padStart(4, "0")}`;

            document.getElementById("orderDate").textContent =
                formatOrderDate(order.created_at);

            document.getElementById("orderDelivery").textContent =
                [
                    order.delivery_address,
                    order.delivery_lat != null ? "Map pin shared" : "",
                    order.phone,
                ]
                    .filter(Boolean)
                    .join(" · ");

            document.getElementById("orderLines").innerHTML = order.items
                .map(
                    (item) => `
                    <article class="cart-line confirmation-line">

                        <div class="cart-line-info">

                            <h3>${item.name}</h3>

                            <p>
                                ${item.size ? "Size: " + item.size : ""}${item.size && item.color ? " · " : ""}${item.color ? "Colour: " + item.color : ""}<br>Qty ${item.qty} × ${formatZMW(item.unitPriceZmw)}
                            </p>

                        </div>


                        <div class="cart-line-side">

                            <span class="cart-line-total">
                                ${formatZMW(item.lineTotalZmw)}
                            </span>

                        </div>

                    </article>
                `
                )
                .join("");

            document.getElementById("orderTotal").textContent =
                formatZMW(order.total_zmw);

            const trackLink = document.getElementById("orderTrackLink");
            if (trackLink) trackLink.href = `order.html?id=${order.id}`;

            showOrderState("content");

        } catch (err) {
            showOrderState("error");
        }
    }

    const retryBtn = document.getElementById("orderRetryBtn");
    if (retryBtn) {
        retryBtn.addEventListener("click", () => {
            showOrderState("content"); // acts as a brief loading state
            loadOrder();
        });
    }

    loadOrder();
}


/* 5. ADD TO CART — adds to the real cart (see cart.js).
   Every button declares its product with data-product-id.
   On product.html the quantity comes from the #productQty
   selector; catalog cards always add 1. */
document.querySelectorAll('.add-to-cart').forEach(btn => {
    btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();

        const productId = btn.dataset.productId;

        if (!productId || typeof Cart === 'undefined') return;
        if (btn.classList.contains('added')) return;

        if (btn.id !== 'detailAddToCart') {
            navigateTo(colourQuery(productPageHref(productId), btn.dataset.variantColor || ""));
            return;
        }

        // Wait for the session check, then require sign-in
        const currentUser = (typeof KTAuth !== 'undefined')
            ? await KTAuth.ready
            : null;

        if (!currentUser) {
            requireLoginBeforeAction();
            return;
        }

        const qtyInput = document.getElementById('productQty');
        const qty = qtyInput ? parseInt(qtyInput.value, 10) || 1 : 1;
        const size = btn.dataset.variantSize;
        const color = btn.dataset.variantColor;
        if (!size || !color) return;

        Cart.addToCart(productId, qty, { size, color });

        // Visual feedback
        const original = btn.textContent;
        btn.textContent = '✓ ADDED';
        btn.classList.add('added');
        setTimeout(() => {
            btn.textContent = original;
            btn.classList.remove('added');
        }, 2000);
    });
});

/* 6. NEWSLETTER FORMS — validation + success state
   Covers every newsletter block on the site: the footer's
   .newsletter-form (a plain <div>, no <form> tag) as well as
   the in-page <form> sections (.newsletter, .journal-newsletter,
   .newsletter-content). */
function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function initNewsletterForm(container) {
    const emailInput = container.querySelector('input[type="email"]');
    const subscribeBtn = container.querySelector('button');
    if (!emailInput || !subscribeBtn) return;

    const isForm = container.tagName === 'FORM';
    const eventName = isForm ? 'submit' : 'click';
    const eventTarget = isForm ? container : subscribeBtn;

    eventTarget.addEventListener(eventName, (e) => {
        e.preventDefault();
        const email = emailInput.value.trim();
        emailInput.classList.remove('input-error');

        if (!email) {
            emailInput.classList.add('input-error');
            emailInput.placeholder = 'Please enter your email';
            return;
        }
        if (!isValidEmail(email)) {
            emailInput.classList.add('input-error');
            emailInput.placeholder = 'Please enter a valid email';
            emailInput.value = '';
            return;
        }

        container.innerHTML = `
            <div class="newsletter-success">
                <span>✓</span>
                <p>You're on the list. Welcome to Krint Tufwale.</p>
            </div>
        `;
    });
}

document.querySelectorAll(
    '.newsletter-form, .newsletter form, .journal-newsletter form, .newsletter-content form'
).forEach(initNewsletterForm);

/* 7. CONTACT FORM — submit to backend */
const contactForm = document.querySelector('.contact-form form');
const statusDiv = document.getElementById('form-status');

if (contactForm && statusDiv) {
    const orderRef = new URLSearchParams(location.search).get('order');
    if (orderRef && /^KT-\d{1,8}$/i.test(orderRef.trim())) {
        const ref = orderRef.trim().toUpperCase();
        const subject = contactForm.querySelector('[name="subject"]');
        const message = contactForm.querySelector('[name="message"]');
        if (subject) {
            const support = Array.from(subject.options).find((option) => option.value === 'Customer Support');
            if (support) subject.value = support.value;
        }
        if (message && !message.value.trim()) {
            message.value = `I need help with order ${ref}.\n\n`;
        }
        if (typeof KTAuth !== 'undefined') {
            KTAuth.ready.then((user) => {
                if (!user) return;
                const name = contactForm.querySelector('[name="name"]');
                const email = contactForm.querySelector('[name="email"]');
                if (name && !name.value) name.value = user.name || '';
                if (email && !email.value) email.value = user.email || '';
            });
        }
    }

    contactForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const sendBtn = contactForm.querySelector('button[type="submit"]');

        const payload = {
            name: contactForm.querySelector('[name="name"]').value.trim(),
            email: contactForm.querySelector('[name="email"]').value.trim(),
            subject: contactForm.querySelector('[name="subject"]').value.trim(),
            message: contactForm.querySelector('[name="message"]').value.trim(),
            _honey: contactForm.querySelector('[name="_honey"]').value,
        };

        if (window.KTUX) KTUX.busy(sendBtn, true, "Sending…");

        try {
            const res = await fetch(`${API_BASE}/contact`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();

            if (!res.ok) {
                statusDiv.textContent = data.error || 'Submission failed';
                statusDiv.style.color = 'red';
                if (window.KTUX) KTUX.toast(statusDiv.textContent, { type: "error" });
                return;
            }

            statusDiv.textContent = "Thanks — we've received your message.";
            statusDiv.style.color = 'green';
            contactForm.reset();
            if (window.KTUX) KTUX.toast("Thanks — we've received your message.", { type: "success" });
        } catch (err) {
            statusDiv.textContent = 'Network error. Please try again.';
            statusDiv.style.color = 'red';
            if (window.KTUX) KTUX.toast("The store didn't respond. Please try again.", { type: "error" });
            console.error(err);
        } finally {
            if (window.KTUX) KTUX.busy(sendBtn, false);
        }
    });
}

/* =========================================================
   PRODUCTS PAGE
========================================================= */


/* =========================================================
   PRODUCT FILTERING
   Bound on pages that have the filter toolbar (shop.html).
========================================================= */

const filterButtons = document.querySelectorAll(".filter-btn");
const productCount = document.getElementById("productCount");


filterButtons.forEach(button => {

    button.addEventListener("click", () => {

        const filter = button.dataset.filter;


        /* Remove active state */

        filterButtons.forEach(btn => {
            btn.classList.remove("active");
        });


        /* Activate selected filter */

        button.classList.add("active");


        let visibleProducts = 0;


        document.querySelectorAll("#shopGrid .product-card").forEach(card => {

            const category = card.dataset.category;


            if (
                filter === "all" ||
                category === filter
            ) {

                card.style.display = "";

                visibleProducts++;

            } else {

                card.style.display = "none";

            }

        });


        /* Update count */

         if (productCount) {

            productCount.textContent =
                `${visibleProducts} ${visibleProducts === 1 ? "Piece" : "Pieces"}`;
        }

    });

});



/* =========================================================
   PRODUCT SORTING
   Only bound on pages that actually have the toolbar
   (shop.html) — guarded so other pages don't error.
========================================================= */

const sortSelect =
    document.querySelector("#sortProducts");
const productsGrid =
    document.querySelector(".products-grid");


if (sortSelect && productsGrid) {

    sortSelect.addEventListener("change", () => {

        const products =
            Array.from(
                productsGrid.querySelectorAll(".product-card")
            );


        const sortValue =
            sortSelect.value;


        products.sort((a, b) => {

            const priceA =
                Number(a.dataset.price);

            const priceB =
                Number(b.dataset.price);


            const orderA =
                Number(a.dataset.order);

            const orderB =
                Number(b.dataset.order);


            if (sortValue === "price-low") {

                return priceA - priceB;

            }


            if (sortValue === "price-high") {

                return priceB - priceA;

            }


            if (sortValue === "newest") {

                return orderB - orderA;

            }


            return orderA - orderB;

        });


        products.forEach(product => {

            productsGrid.appendChild(product);

        });

    });

}

document.addEventListener("click", (event) => {
    const swatch = event.target.closest("[data-card-color]");
    if (!swatch) return;
    event.preventDefault();
    event.stopPropagation();
    const card = swatch.closest("article");
    if (!card || typeof getProductById !== "function") return;
    const productId = card.dataset.productId || card.dataset.collectionProduct;
    const product = getProductById(productId);
    const colour = swatch.dataset.cardColor;
    if (!product || !colour) return;
    applyCardColour(card, product, colour);
});

document.addEventListener('click', (e) => {
    const btn = e.target.closest('.add-to-cart');
    if (!btn) return;
    e.preventDefault();

        const productId = btn.dataset.productId;

        if (!productId || typeof Cart === 'undefined') return;
        if (btn.classList.contains('added')) return;

        if (btn.id !== 'detailAddToCart') {
            navigateTo(colourQuery(productPageHref(productId), btn.dataset.variantColor || ""));
            return;
        }

        // Require an account before anything goes in the cart
        if (typeof KTAuth === 'undefined' || !KTAuth.isLoggedIn()) {
            navigateTo(`/login.html?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
            return;
        }

        const qtyInput = document.getElementById('productQty');
        const qty = qtyInput && btn.id === 'detailAddToCart'
            ? parseInt(qtyInput.value, 10) || 1
            : 1;

        const added = Cart.addToCart(productId, qty, {
            size: btn.dataset.variantSize || null,
            color: btn.dataset.variantColor || null,
        });
        if (!added) return;

        // Visual feedback
        const original = btn.textContent;
        btn.textContent = '✓ ADDED';
        btn.classList.add('added');
        setTimeout(() => {
            btn.textContent = original;
            btn.classList.remove('added');
        }, 2000);
});

/* The pill is position:absolute, so it must live in .product-media.
   A collection card that only has the image link (no wrapper) would
   otherwise anchor the pill to the viewport and paint it on the hero. */
function ensureCardMedia(card) {
    const media = card.querySelector(":scope > .product-media");
    if (media) return media;
    const imageLink = card.querySelector(":scope > a.product-link, :scope > a.collection-media-link, :scope > a.home-product-image");
    if (!imageLink) return null;
    const wrap = document.createElement("div");
    wrap.className = "product-media";
    imageLink.replaceWith(wrap);
    wrap.appendChild(imageLink);
    return wrap;
}

function placeCardSwatches(card, product) {
    if (!card || !card.matches(".product-card, .home-product-card, .collection-product-card")) return;
    const html = swatchRow(product);
    if (!html) {
        card.querySelectorAll(".card-swatches").forEach((node) => node.remove());
        return;
    }
    const media = ensureCardMedia(card);
    card.querySelectorAll(".card-swatches").forEach((node) => {
        if (!media || node.parentElement !== media) node.remove();
    });
    if (!media) return;
    const existing = media.querySelector(":scope > .card-swatches");
    if (existing) existing.outerHTML = html;
    else media.insertAdjacentHTML("beforeend", html);
}

function fadeToImage(image, src, alt) {
    if (!image || !src) return;
    const nextSrc = assetUrl(src);
    const plain = (value) => String(value || "").replace(/^\.\//, "").replace(/^\//, "");
    if (plain(image.getAttribute("src")) === plain(nextSrc)) {
        image.alt = alt;
        return;
    }
    const reveal = () => {
        image.src = nextSrc;
        image.alt = alt;
        image.classList.remove("is-fading");
    };
    image.classList.add("is-fading");
    const preload = new Image();
    preload.onload = () => {
        window.setTimeout(reveal, 120);
    };
    preload.onerror = reveal;
    preload.src = nextSrc;
    window.setTimeout(reveal, 280);
}

function applyCardColour(card, product, colour) {
    const src = productImageFor(product, colour) || product.image;
    const image = card.querySelector("img");
    fadeToImage(image, src, product.name + (colour ? " in " + colour : ""));
    card.querySelectorAll("a.product-link, a.home-product-image, a.home-product-link, a.collection-media-link, a.collection-shop-link").forEach((link) => {
        const href = link.getAttribute("href") || "";
        link.setAttribute("href", colourQuery(href.split("?")[0], colour));
    });
    const button = card.querySelector(".add-to-cart");
    if (button && colour) button.dataset.variantColor = colour;
    card.querySelectorAll("[data-card-color]").forEach((swatch) => {
        swatch.setAttribute("aria-pressed", String(swatch.dataset.cardColor === colour));
    });
}

function renderCollectionSlots() {
    document.querySelectorAll("[data-collection-product]").forEach((card) => {
        const product = typeof getProductById === "function"
            ? getProductById(card.getAttribute("data-collection-product"))
            : null;
        if (!product) return;
        const colour = defaultColour(product);
        const image = card.querySelector("img");
        const thumb = cardThumb(product);
        if (image) {
            image.src = assetUrl(thumb);
            image.alt = product.name + (colour ? " in " + colour : "");
        }
        placeCardSwatches(card, product);
        if (colour) applyCardColour(card, product, colour);
        preloadColourImages(product);
        const title = card.querySelector("h3");
        if (title) title.textContent = product.name;
        const price = card.querySelector(".collection-product-info p");
        if (price) price.textContent = formatProductPrice(product);
        const link = card.querySelector("a.collection-shop-link");
        if (link) link.href = productPageHref(product.id);
        const mediaLink = card.querySelector("a.collection-media-link");
        if (mediaLink) mediaLink.href = productPageHref(product.id);
    });
}

function ktRenderStorefront() {
    const waiting = window.KTCatalog && window.KTCatalog.status === "loading";
    if (!waiting) {
        renderShopGrid();
        renderHomeFeatured();
    }
    bindProductDetail();
    const detail = document.getElementById("productDetail");
    if (!waiting || (detail && !detail.hidden)) renderProductDetail();
    renderCollectionSlots();
    if (typeof renderCartPage === "function" && document.getElementById("cartItems")) {
        renderCartPage();
    }
}

window.ktRenderStorefront = ktRenderStorefront;
ktRenderStorefront();
document.dispatchEvent(new Event("kt-storefront-ready"));