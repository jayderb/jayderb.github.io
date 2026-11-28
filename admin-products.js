/* ============================================================
   KRINT TUFWALE — seller product desk
   List, create, edit, archive. Images upload before save.
   ============================================================ */
(() => {
    const $ = (id) => document.getElementById(id);
    const SIZE_CHOICES = ['S', 'M', 'L', 'XL', 'One Size'];
    let products = [];
    let editingId = null;
    let slugTouched = false;
    let variants = [];
    let query = '';
    let statusFilter = 'all';
    let categoryFilter = 'all';
    let loaded = false;

    function esc(value) {
        return window.KTAdmin.esc(value);
    }

    function setAlert(message) {
        const el = $('productStatus');
        el.textContent = message || '';
        el.hidden = !message;
    }

    function setFormError(message, details) {
        const el = $('productFormError');
        const parts = details ? Object.values(details) : [];
        el.textContent = parts.length ? parts.join(' ') : (message || '');
        el.hidden = !el.textContent;
    }

    function slugify(name) {
        return String(name || '')
            .toLowerCase()
            .replace(/['’]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 80);
    }

    function mediaUrl(url) {
        if (!url) return '';
        if (/^https?:\/\//.test(url)) return url;
        if (url.charAt(0) === '/' && typeof API_BASE === 'string') {
            return API_BASE.replace(/\/api$/, '') + url;
        }
        return url.charAt(0) === '/' ? url : `/${url}`;
    }

    function emptyVariant() {
        return { name: '', hex: '#cccccc', images: [] };
    }

    function priceLabel(product) {
        if (product.pricePrefix === 'K') return `K${Number(product.price).toLocaleString('en-US')}`;
        return window.KTAdmin.formatZMW(product.price);
    }

    function stockLabel(product) {
        if (product.availability === 'out_of_stock') return 'Sold out';
        if (product.stock != null) return `${product.stock} in stock`;
        const colours = (product.colors || []).length;
        if (colours) return colours === 1 ? '1 colour' : `${colours} colours`;
        return 'Stock unknown';
    }

    function thumb(product) {
        const variantImage = product.variants && product.variants[0] && product.variants[0].images && product.variants[0].images[0];
        const src = mediaUrl(product.image || variantImage || '');
        if (src) return `<img src="${esc(src)}" alt="">`;
        return `<span class="desk-thumb-fallback">${esc((product.name || '?').slice(0, 1))}</span>`;
    }

    function renderList() {
        const list = $('productList');
        list.removeAttribute('aria-busy');
        const q = query.trim().toLowerCase();
        const shown = products.filter((product) => {
            if (product.archived) return false;
            if (statusFilter === 'published' && !product.published) return false;
            if (statusFilter === 'draft' && product.published) return false;
            if (statusFilter === 'featured' && !product.featured) return false;
            if (categoryFilter !== 'all' && product.category !== categoryFilter) return false;
            if (!q) return true;
            return `${product.name} ${product.category || ''} ${(product.colors || []).join(' ')}`.toLowerCase().includes(q);
        });
        if (!shown.length) {
            const filtered = query || statusFilter !== 'all' || categoryFilter !== 'all';
            list.innerHTML = `<div class="desk-empty">
                <p class="desk-kicker">Catalogue</p>
                <h2>${filtered ? 'Nothing matches' : 'No pieces yet'}</h2>
                <p>${filtered
                    ? 'Try another name, status or category.'
                    : 'Add a shirt, trouser or jacket. It reaches the shop once you publish it.'}</p>
            </div>`;
            return;
        }
        list.innerHTML = `<div class="desk-table-wrap"><table class="desk-table">
            <thead><tr><th>Piece</th><th>Price</th><th>Status</th><th>Stock</th><th></th></tr></thead>
            <tbody>${shown.map((product) => `
                <tr>
                    <td><div class="desk-piece">${thumb(product)}<span><strong>${esc(product.name)}</strong><small>${esc(product.category || '')}${product.featured ? ' · Featured' : ''}</small></span></div></td>
                    <td class="desk-num">${esc(priceLabel(product))}</td>
                    <td><span class="desk-pill" data-status="${product.published ? 'published' : 'draft'}">${product.published ? 'Published' : 'Draft'}</span></td>
                    <td>${esc(stockLabel(product))}</td>
                    <td><button type="button" class="desk-row-btn" data-id="${esc(product.id)}">Edit</button></td>
                </tr>`).join('')}</tbody>
        </table></div>`;
    }

    function renderSizes(selected) {
        const chosen = new Set(selected || []);
        const extras = (selected || []).filter((size) => !SIZE_CHOICES.includes(size));
        const all = SIZE_CHOICES.concat(extras);
        $('productSizes').innerHTML = all.map((size) => `
            <label class="admin-inline">
                <input type="checkbox" value="${esc(size)}"${chosen.has(size) ? ' checked' : ''}>
                ${esc(size)}
            </label>`).join('') + `
            <label>Add a size
                <input type="text" id="productSizeCustom" maxlength="20" placeholder="XXL">
            </label>`;
        const custom = $('productSizeCustom');
        custom.addEventListener('change', () => {
            const value = custom.value.trim();
            if (!value) return;
            const current = selectedSizes();
            if (!current.includes(value)) current.push(value);
            renderSizes(current);
        });
    }

    function selectedSizes() {
        return [...$('productSizes').querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value);
    }

    function renderVariants() {
        $('productVariants').innerHTML = variants.map((variant, index) => `
            <div class="admin-variant" data-index="${index}">
                <div class="admin-form-row">
                    <label>Colour name
                        <input data-field="name" value="${esc(variant.name)}" maxlength="40">
                    </label>
                    <label>Chip
                        <input data-field="hex" type="color" value="${esc(/^#[0-9a-fA-F]{6}$/.test(variant.hex) ? variant.hex : '#cccccc')}">
                    </label>
                </div>
                <div class="admin-thumbs">
                    ${(variant.images || []).map((image, imageIndex) => `
                        <div class="admin-thumb">
                            <img src="${esc(mediaUrl(image))}" alt="">
                            <span>
                                <button type="button" data-move="-1" data-image="${imageIndex}"${imageIndex === 0 ? ' disabled' : ''}>Up</button>
                                <button type="button" data-move="1" data-image="${imageIndex}"${imageIndex === variant.images.length - 1 ? ' disabled' : ''}>Down</button>
                                <button type="button" data-remove-image="${imageIndex}">Remove</button>
                            </span>
                        </div>`).join('')}
                </div>
                <label>Add image
                    <input type="file" data-upload accept="image/jpeg,image/png,image/webp">
                </label>
                <button type="button" class="admin-text-btn" data-remove-color>Remove colour</button>
            </div>`).join('');
    }

    function readVariantFields() {
        $('productVariants').querySelectorAll('.admin-variant').forEach((row) => {
            const index = Number(row.dataset.index);
            if (!variants[index]) return;
            variants[index].name = row.querySelector('[data-field="name"]').value;
            variants[index].hex = row.querySelector('[data-field="hex"]').value;
        });
    }

    function showMainPreview() {
        const url = $('productImage').value;
        $('productMainPreview').innerHTML = url
            ? `<div class="admin-thumb"><img src="${esc(mediaUrl(url))}" alt=""></div>`
            : '';
    }

    function openForm(product) {
        editingId = product ? product.id : null;
        slugTouched = Boolean(product);
        $('productForm').hidden = false;
        $('productFormTitle').textContent = product ? 'Edit piece' : 'New piece';
        $('productArchive').hidden = !product;
        setFormError('');
        $('productName').value = product ? product.name : '';
        $('productSlug').value = product ? product.id : '';
        $('productDescription').value = product ? (product.description || '') : '';
        $('productPrice').value = product ? product.price : '';
        $('productCompare').value = product && product.compareAt != null ? product.compareAt : '';
        $('productPricePrefix').checked = product ? product.pricePrefix === 'K' : true;
        $('productCategory').value = product && product.category ? product.category : 'outerwear';
        $('productCollection').value = product ? (product.collection || '') : '';
        $('productFit').value = product ? (product.fit || '') : '';
        $('productBadge').value = product && product.badge ? product.badge : '';
        $('productAvailability').value = product && product.availability ? product.availability : 'unknown';
        $('productStockUnknown').checked = !product || product.stock == null;
        $('productStock').value = product && product.stock != null ? product.stock : '';
        $('productStock').disabled = $('productStockUnknown').checked;
        $('productOrder').value = product ? product.order : (products.length + 1);
        $('productImage').value = product ? (product.image || '') : '';
        $('productFeatured').checked = Boolean(product && product.featured);
        $('productPublished').checked = Boolean(product && product.published);
        renderSizes(product ? product.sizes : ['S', 'M', 'L', 'XL']);
        variants = product && product.variants && product.variants.length
            ? product.variants.map((variant) => ({
                name: variant.name,
                hex: variant.hex || '#cccccc',
                images: (variant.images || []).slice(),
            }))
            : [emptyVariant()];
        renderVariants();
        showMainPreview();
        $('productForm').scrollIntoView({ block: 'nearest' });
    }

    function uploadNote(input, text) {
        if (!input || !input.parentElement) return;
        let note = input.parentElement.querySelector('.kt-upload-note');
        if (!note) {
            note = document.createElement('p');
            note.className = 'kt-upload-note';
            note.setAttribute('role', 'status');
            input.insertAdjacentElement('afterend', note);
        }
        note.textContent = text || '';
        note.hidden = !text;
    }

    const MAX_UPLOAD_BYTES = 300 * 1024;

    function compressImage(file) {
        return new Promise((resolve, reject) => {
            if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type || '')) {
                reject(new Error('Upload a JPG, PNG or WebP image.'));
                return;
            }
            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                const edge = Math.max(img.width, img.height) || 1;
                const scale = Math.min(1, 1200 / edge);
                const width = Math.max(1, Math.round(img.width * scale));
                const height = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                URL.revokeObjectURL(url);
                const qualities = [0.82, 0.7, 0.58, 0.46, 0.34];
                const tryQuality = (index) => {
                    canvas.toBlob((blob) => {
                        if (!blob) {
                            if (file.size <= MAX_UPLOAD_BYTES) resolve(file);
                            else reject(new Error('Could not compress that image under 300 KB.'));
                            return;
                        }
                        if (blob.size <= MAX_UPLOAD_BYTES) {
                            resolve(new File([blob], 'photo.webp', { type: 'image/webp' }));
                            return;
                        }
                        if (index === qualities.length - 1) {
                            reject(new Error('That photo is still larger than 300 KB. Try a smaller image.'));
                            return;
                        }
                        tryQuality(index + 1);
                    }, 'image/webp', qualities[index]);
                };
                tryQuality(0);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Could not read that image.'));
            };
            img.src = url;
        });
    }

    async function uploadFile(file, input) {
        uploadNote(input, 'Preparing image…');
        const prepared = await compressImage(file);
        const body = new FormData();
        body.append('image', prepared, prepared.name || 'photo.webp');
        const token = sessionStorage.getItem('kt_admin_token') || sessionStorage.getItem('kt_token') || '';
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        uploadNote(input, 'Uploading…');
        let res;
        if (window.KTUX && KTUX.upload) {
            res = await KTUX.upload(`${API_BASE}/admin/uploads`, {
                method: 'POST',
                headers,
                body,
                onProgress(fraction) {
                    uploadNote(input, `Uploading… ${Math.round(fraction * 100)}%`);
                },
            });
        } else {
            res = await fetch(`${API_BASE}/admin/uploads`, { method: 'POST', headers, body });
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            uploadNote(input, '');
            throw new Error(data.error || 'Could not upload that image.');
        }
        uploadNote(input, 'Uploaded.');
        setTimeout(() => uploadNote(input, ''), 1600);
        return data.url;
    }

    async function load() {
        const list = $('productList');
        if (list && !list.querySelector('table') && window.KTUX) {
            KTUX.fillSkeleton(list, 4, 'products', 'Loading pieces…');
        }
        const data = await window.KTAdmin.api('/admin/products');
        products = data.products || [];
        renderList();
        setAlert('');
    }

    $('productSearch').addEventListener('input', () => {
        query = $('productSearch').value;
        renderList();
    });
    $('productStatusFilter').addEventListener('change', () => {
        statusFilter = $('productStatusFilter').value;
        renderList();
    });
    $('productCategoryFilter').addEventListener('change', () => {
        categoryFilter = $('productCategoryFilter').value;
        renderList();
    });
    $('productNew').addEventListener('click', () => openForm(null));
    $('productCancel').addEventListener('click', () => {
        $('productForm').hidden = true;
        editingId = null;
    });
    $('productName').addEventListener('input', () => {
        if (!slugTouched) $('productSlug').value = slugify($('productName').value);
    });
    $('productSlug').addEventListener('input', () => {
        slugTouched = true;
    });
    $('productStockUnknown').addEventListener('change', () => {
        $('productStock').disabled = $('productStockUnknown').checked;
        if ($('productStockUnknown').checked) $('productStock').value = '';
    });
    $('productAddColor').addEventListener('click', () => {
        readVariantFields();
        variants.push(emptyVariant());
        renderVariants();
    });

    $('productList').addEventListener('click', (event) => {
        const row = event.target.closest('[data-id]');
        if (!row) return;
        const product = products.find((item) => item.id === row.dataset.id);
        if (product) openForm(product);
    });

    $('productVariants').addEventListener('input', (event) => {
        const row = event.target.closest('.admin-variant');
        if (!row) return;
        readVariantFields();
    });

    $('productVariants').addEventListener('click', (event) => {
        const row = event.target.closest('.admin-variant');
        if (!row) return;
        const index = Number(row.dataset.index);
        readVariantFields();
        if (event.target.closest('[data-remove-color]')) {
            variants.splice(index, 1);
            if (!variants.length) variants.push(emptyVariant());
            renderVariants();
            return;
        }
        const removeImage = event.target.closest('[data-remove-image]');
        if (removeImage) {
            variants[index].images.splice(Number(removeImage.dataset.removeImage), 1);
            renderVariants();
            return;
        }
        const move = event.target.closest('[data-move]');
        if (move) {
            const from = Number(move.dataset.image);
            const to = from + Number(move.dataset.move);
            const images = variants[index].images;
            if (to < 0 || to >= images.length) return;
            const [image] = images.splice(from, 1);
            images.splice(to, 0, image);
            renderVariants();
        }
    });

    $('productVariants').addEventListener('change', async (event) => {
        const input = event.target.closest('[data-upload]');
        if (!input || !input.files || !input.files[0]) return;
        const row = input.closest('.admin-variant');
        const index = Number(row.dataset.index);
        readVariantFields();
        input.disabled = true;
        try {
            const url = await uploadFile(input.files[0], input);
            variants[index].images.push(url);
            renderVariants();
        } catch (err) {
            setFormError(err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        } finally {
            input.disabled = false;
        }
    });

    $('productMainFile').addEventListener('change', async () => {
        const file = $('productMainFile').files && $('productMainFile').files[0];
        if (!file) return;
        const input = $('productMainFile');
        input.disabled = true;
        try {
            $('productImage').value = await uploadFile(file, input);
            showMainPreview();
            setFormError('');
        } catch (err) {
            setFormError(err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        } finally {
            input.disabled = false;
        }
    });

    $('productArchive').addEventListener('click', async () => {
        if (!editingId) return;
        if (!window.confirm('Archive this piece? It leaves the shop, and you can still see it was removed.')) return;
        const archiveBtn = $('productArchive');
        if (window.KTUX) KTUX.busy(archiveBtn, true, 'Archiving…');
        try {
            await window.KTAdmin.api(`/admin/products/${encodeURIComponent(editingId)}`, { method: 'DELETE' });
            $('productForm').hidden = true;
            editingId = null;
            await load();
            if (window.KTUX) KTUX.toast('Piece archived.', { type: 'success' });
        } catch (err) {
            setFormError(err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        } finally {
            if (window.KTUX) KTUX.busy(archiveBtn, false);
        }
    });

    $('productForm').addEventListener('submit', async (event) => {
        event.preventDefault();
        readVariantFields();
        setFormError('');
        const price = $('productPrice').value === '' ? null : Number($('productPrice').value);
        const compareRaw = $('productCompare').value;
        const payload = {
            name: $('productName').value,
            slug: $('productSlug').value,
            description: $('productDescription').value,
            price,
            compareAt: compareRaw === '' ? null : Number(compareRaw),
            pricePrefix: $('productPricePrefix').checked ? 'K' : '',
            category: $('productCategory').value,
            collection: $('productCollection').value,
            fit: $('productFit').value,
            badge: $('productBadge').value,
            sizes: selectedSizes(),
            stockUnknown: $('productStockUnknown').checked,
            stock: $('productStockUnknown').checked ? null : $('productStock').value,
            availability: $('productAvailability').value,
            order: Number($('productOrder').value),
            image: $('productImage').value,
            variants: variants.filter((variant) => variant.name || (variant.images && variant.images.length)),
            featured: $('productFeatured').checked,
            published: $('productPublished').checked,
        };
        if (!payload.name.trim()) {
            setFormError('Name needs at least 2 characters.');
            return;
        }
        const saveBtn = event.submitter || $('productForm').querySelector('button[type="submit"]');
        const wasEdit = Boolean(editingId);
        if (window.KTUX) KTUX.busy(saveBtn, true, 'Saving…');
        try {
            if (editingId) {
                await window.KTAdmin.api(`/admin/products/${encodeURIComponent(editingId)}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                });
            } else {
                await window.KTAdmin.api('/admin/products', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                });
            }
            $('productForm').hidden = true;
            editingId = null;
            await load();
            if (window.KTUX) KTUX.toast(wasEdit ? 'Piece saved.' : 'Piece added.', { type: 'success' });
        } catch (err) {
            setFormError(err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        } finally {
            if (window.KTUX) KTUX.busy(saveBtn, false);
        }
    });

    async function boot() {
        if (loaded) return;
        loaded = true;
        try {
            await load();
        } catch (err) {
            loaded = false;
            if (window.KTUX) KTUX.clearSkeleton($('productList'));
            setAlert(err.message);
            if (window.KTUX) KTUX.toast(err.message, { type: 'error' });
        }
    }

    document.addEventListener('kt-admin-view', (event) => {
        if (event.detail === 'products') boot();
    });
    document.addEventListener('kt-admin-refresh', (event) => {
        if (event.detail !== 'products') return;
        loaded = false;
        boot();
    });
})();
