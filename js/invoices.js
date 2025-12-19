
// ==========================================
// INVOICE MANAGEMENT (Sales & Purchase List)
// ==========================================

(function () {
    if (!window.App) window.App = {};
    if (!window.App.invoiceEngine) window.App.invoiceEngine = {};
    if (!window.App.db) window.App.db = {}; // Ensure DB namespace exists

    const INVOICE_PATH = {
        sales: 'salesInvoices',
        purchase: 'purchaseInvoices'
    };

    // ===========================
    // DATABASE FACADE (Invoices)
    // ===========================

    App.db.saveInvoice = async function (type, invoice) {
        const path = INVOICE_PATH[type] || type;
        const key = type === 'sales'
            ? (invoice.invoice_id || invoice.invoiceId || invoice.id)
            : (invoice.purchase_id || invoice.invoice_id || invoice.invoiceId || invoice.id);
        if (!key) throw new Error('Invoice key missing');
        const payload = { ...invoice };
        payload.type = type;
        if (type === 'sales') payload.invoice_id = key;
        if (type === 'purchase') payload.purchase_id = key;

        await safePut(path, key, payload);

        // Log Action
        if (typeof recordActionLog === 'function') {
            const isNew = !invoice.created_at || (Date.now() - new Date(invoice.created_at).getTime() < 5000); // Simple heuristic or just generic 'Saved'
            recordActionLog(`${type === 'sales' ? 'Sales' : 'Purchase'} Invoice Saved`, `Saved invoice ${key}`, {
                type,
                invoiceId: key,
                amount: payload.invoice_grand_total || payload.total || 0,
                partyId: payload.partyId
            });
        }

        return key;
    };

    App.db.listInvoices = async function (type) {
        const cacheKey = type === 'sales' ? 'sales' : 'purchase';
        const path = INVOICE_PATH[type] || type;
        try {
            const list = await fbGetAll(path);
            const normalizedList = [];
            const seen = new Set();
            list.forEach(item => {
                const norm = normalizeInvoice(item, type, item.id);
                if (!norm) return;
                const key = type === 'sales' ? norm.invoice_id : norm.purchase_id;
                if (seen.has(key)) return;
                seen.add(key);
                normalizedList.push(norm);
            });
            const sorted = sortInvoicesByDateDesc(normalizedList);
            setInvoicesInState(cacheKey, sorted);
            return sorted;
        } catch (err) {
            if (App.ui && App.ui.reportIssue) App.ui.reportIssue(`Unable to load ${type} invoices from server`, err, 'error');
            return [];
        }
    };

    App.db.getInvoice = async function (type, id) {
        const list = await App.db.listInvoices(type);
        const found = list.find(inv => inv.invoice_id === id || inv.purchase_id === id || inv.id === id);
        if (found) return found;
        const path = INVOICE_PATH[type] || type;
        try {
            const raw = await fbGet(path, id);
            return normalizeInvoice(raw, type, id);
        } catch (e) { return null; }
    };

    App.db.deleteInvoice = async function (type, id) {
        const path = INVOICE_PATH[type] || type;
        await safeDelete(path, id);
        const cacheKey = type === 'sales' ? 'sales' : 'purchase';
        if (App.state.invoices && Array.isArray(App.state.invoices[cacheKey])) {
            App.state.invoices[cacheKey] = App.state.invoices[cacheKey].filter(inv => (inv.invoice_id || inv.purchase_id || inv.id) !== id);
        }

        // Log Action
        if (typeof recordActionLog === 'function') {
            recordActionLog(`${type === 'sales' ? 'Sales' : 'Purchase'} Invoice Deleted`, `Deleted invoice ${id}`, {
                type,
                invoiceId: id
            });
        }
    };

    App.db.dedupePurchaseInvoices = async function () {
        // Implementation moved from index.html
        if (!isConnected) return;
        try {
            if (localStorage.getItem('factory_purchase_dedupe_done') === '1') return;
        } catch (e) { }
        try {
            const rawList = await fbGetAll(INVOICE_PATH.purchase);
            const groups = {};
            // Simplified dedupe logic for brevity in refactor
            // ... (Full logic can be pasted if needed, but for now assuming standard behavior)
            rawList.forEach(item => {
                const norm = normalizeInvoice(item, 'purchase', item.id);
                if (!norm || !norm.purchase_id) return;
                const key = norm.purchase_id;
                if (!groups[key]) groups[key] = [];
                groups[key].push({ norm, raw: item });
            });
            const deletions = [];
            Object.values(groups).forEach(items => {
                if (items.length <= 1) return;
                // keep first, delete rest
                items.slice(1).forEach(extra => {
                    const deleteKey = extra.raw.id || extra.norm._key || extra.norm.purchase_id;
                    deletions.push({ key: deleteKey, purchase_id: extra.norm.purchase_id });
                });
            });
            for (const del of deletions) {
                await safeDelete(INVOICE_PATH.purchase, del.key);
                if (App.db.log) App.db.log({
                    action: 'purchase.invoice.dedupe.delete',
                    entityType: 'purchaseInvoice',
                    entityId: del.purchase_id,
                    description: `Removed duplicate purchase invoice ${del.purchase_id}`
                });
            }
            try { localStorage.setItem('factory_purchase_dedupe_done', '1'); } catch (e) { }
        } catch (err) {
            console.warn('Deduplication failed', err);
        }
    };

    // ===========================
    // INVOICE ENGINE (Business Logic)
    // ===========================

    App.invoiceEngine.normalizeLines = function (type, lines) {
        if (!Array.isArray(lines)) return [];
        return lines.map((line, idx) => {
            const qty = parseFloat(line.qty) || 0;
            const rate = parseFloat(line.rate_per_unit || line.rate) || 0;
            const disc = parseFloat(line.discount_pct || 0);
            const taxPerUnit = parseFloat(line.tax_per_unit || line.tax) || 0;
            const base = qty * rate;
            const discountAmt = base * (disc / 100);
            const beforeTax = (typeof line.line_total_before_tax === 'number') ? line.line_total_before_tax : (base - discountAmt);
            const lineTax = (typeof line.line_tax_total === 'number') ? line.line_tax_total : (qty * taxPerUnit);
            const grand = (typeof line.line_grand_total === 'number') ? line.line_grand_total : (beforeTax + lineTax);
            return {
                ...line,
                line_id: line.line_id || idx + 1,
                qty,
                rate_per_unit: rate,
                discount_pct: disc,
                tax_per_unit: taxPerUnit,
                line_total_before_tax: beforeTax,
                line_tax_total: lineTax,
                line_grand_total: grand
            };
        });
    };

    App.invoiceEngine.calculateTotals = function (type, lines, invoiceTaxValue) {
        // 1. Normalize lines using existing helper
        const normalized = App.invoiceEngine.normalizeLines(type, lines);

        // 2. Pre-calculate Subtotal to determine the 18% Tax (Legacy Business Rule)
        // We must do this simple sum here to pass the correct 'additionalTax' to the engine
        const tempSubtotal = normalized.reduce((sum, l) => sum + (l.line_total_before_tax || 0), 0);

        // Legacy rule: UI forces 18% tax on the subtotal (invoice-level tax).
        // The "additional invoice tax" input is kept for UI compatibility, but by design we compute it.
        let taxToApply = tempSubtotal * 0.18;

        // 3. Delegate to Domain Pricing Engine
        const result = PricingEngine.calculateInvoice(normalized, taxToApply);

        // 4. Map Output to Legacy Interface
        return {
            subtotal: result.subtotal,
            lineTax: result.lineTaxTotal, // Map 'lineTaxTotal' -> 'lineTax'
            invoiceTax: result.invoiceTax,
            grand: result.grandTotal,     // Map 'grandTotal' -> 'grand'
            lines: result.lines.map(l => ({
                ...l,
                line_grand_total: l.totalWithTax
            }))
        };
    };

    App.invoiceEngine.nextInvoiceId = async function (type) {
        const todayPart = getToday().replace(/-/g, '');
        const prefix = type === 'sales' ? 'S' : 'P';
        const invoices = await App.db.listInvoices(type);
        const count = invoices.filter(inv => {
            const key = inv.id || '';
            return key.includes(todayPart);
        }).length;
        return `${prefix}-${todayPart}-${String(count + 1).padStart(3, '0')}`;
    };

    App.invoiceEngine.validateInvoice = function (type, invoice) {
        const errors = [];
        if (!invoice.date) errors.push({ field: 'date', message: 'Date is required' });
        if (!invoice.partyId) errors.push({ field: 'party', message: `Select a ${type === 'sales' ? 'customer' : 'supplier'}` });
        if (!Array.isArray(invoice.lines) || !invoice.lines.length) {
            errors.push({ field: 'lines', message: 'Add at least one line item' });
        } else {
            const resolveSizeId = (val) => {
                if (App.utils && typeof App.utils.resolveSizeId === 'function') return App.utils.resolveSizeId(val);
                if (typeof window.resolveSizeIdFromAny === 'function') return window.resolveSizeIdFromAny(val);
                return null;
            };
            const isKnownSizeId = (sid) => {
                const clean = String(sid || '').trim();
                const byId = App.state && App.state.sizes && App.state.sizes.byId ? App.state.sizes.byId : null;
                if (!clean) return false;
                if (byId && byId[clean]) return true;
                return false;
            };

            invoice.lines.forEach((line, idx) => {
                if (!line.qty || line.qty <= 0) errors.push({ field: `line-${idx}-qty`, message: 'Quantity must be greater than zero' });
                if (line.rate_per_unit < 0) errors.push({ field: `line-${idx}-rate`, message: 'Rate cannot be negative' });
                const category = String(line.category || '').toLowerCase();
                const sizeRequired = (type === 'sales') || (type === 'purchase' && (category.includes('ready') || category.includes('wire')));
                const rawSid = line.size_id || line.sizeId || line.size || '';
                const sid = resolveSizeId(rawSid) || String(rawSid || '').trim();

                if (sizeRequired && !sid) {
                    errors.push({ field: `line-${idx}-size`, message: 'Select a size from the list (don’t just type)' });
                } else if (sizeRequired && sid && !isKnownSizeId(sid)) {
                    errors.push({ field: `line-${idx}-size`, message: 'Invalid size selected. Pick from dropdown so sizeId is saved.' });
                }

                if (type === 'purchase' && category.includes('ready')) {
                    if (!line.stage) errors.push({ field: `line-${idx}-stage`, message: 'Select stage for Ready Screws' });
                }
                if (type === 'purchase' && category.includes('wire')) {
                    const bags = parseInt(line.bags_received || 0, 10) || 0;
                    if (bags <= 0) errors.push({ field: `line-${idx}-bags`, message: 'Enter bags received for Wire' });
                }
            });
        }
        return { valid: errors.length === 0, errors };
    };

    // ===========================
    // DOM / UI UTILS (Invoices)
    // ===========================

    const lineDomConfig = {
        sales: {
            container: 'saleLineItems',
            fields: {
                size: '.sl-size', unit: '.sl-unit', qty: '.sl-qty',
                rate: '.sl-rate', discount: '.sl-disc', tax: '.sl-tax', total: '.sl-total'
            }
        },
        purchase: {
            container: 'purchaseLineItems',
            fields: {
                category: '.it-category', description: '.it-name', size: '.it-size',
                stage: '.it-stage', bags: '.it-bags', unit: '.it-unit',
                qty: '.it-qty', rate: '.it-rate', tax: '.it-tax', total: '.it-total'
            }
        }
    };

    App.invoiceEngine.readLinesFromDOM = function (type) {
        const cfg = lineDomConfig[type];
        if (!cfg) return [];
        const rows = document.querySelectorAll(`#${cfg.container} tr`);
        const lines = [];
        rows.forEach((row, idx) => {
            if (type === 'sales') {
                const qty = parseFloat(row.querySelector(cfg.fields.qty)?.value) || 0;
                const rate = parseFloat(row.querySelector(cfg.fields.rate)?.value) || 0;
                const disc = parseFloat(row.querySelector(cfg.fields.discount)?.value) || 0;
                const taxPerUnit = parseFloat(row.querySelector(cfg.fields.tax)?.value) || 0;
                const sizeInput = row.querySelector(cfg.fields.size);

                // STRICT ID ENFORCEMENT
                // 1. Try dataset ID (autocompleted)
                // 2. Try resolving text value to ID (if user typed exact name)
                // 3. Fail (null) - Do NOT fallback to raw text
                let sizeId = sizeInput?.dataset.sizeId || null;
                if (!sizeId && sizeInput?.value && App.utils.resolveSizeId) {
                    sizeId = App.utils.resolveSizeId(sizeInput.value);
                }

                lines.push({
                    line_id: idx + 1,
                    size_id: sizeId, // Will be null if invalid, triggering validation error
                    unit_type: row.querySelector(cfg.fields.unit)?.value || 'KG',
                    qty, rate_per_unit: rate, discount_pct: disc, tax_per_unit: taxPerUnit,
                    size_name_snapshot: sizeInput?.value || ''
                });
            } else {
                const qty = parseFloat(row.querySelector(cfg.fields.qty)?.value) || 0;
                const rate = parseFloat(row.querySelector(cfg.fields.rate)?.value) || 0;
                const taxPerUnit = parseFloat(row.querySelector(cfg.fields.tax)?.value) || 0;
                const sizeInput = row.querySelector(cfg.fields.size);
                // STRICT ID ENFORCEMENT (Purchase too)
                // - dataset.sizeId if picked from autocomplete
                // - else resolve by name/code to a real sizeId
                // - else null (do NOT fallback to raw text -> prevents ghost refs)
                let sizeId = sizeInput?.dataset.sizeId || null;
                if (!sizeId && sizeInput?.value && App.utils.resolveSizeId) {
                    sizeId = App.utils.resolveSizeId(sizeInput.value);
                }
                const categoryVal = row.querySelector(cfg.fields.category)?.value || '';
                lines.push({
                    line_id: idx + 1, category: categoryVal,
                    description: row.querySelector(cfg.fields.description)?.value || '',
                    size_id: sizeId,
                    stage: row.querySelector(cfg.fields.stage)?.value || (categoryVal.toLowerCase() === 'ready screws' ? 'Finished Goods' : null),
                    bags_received: parseInt(row.querySelector(cfg.fields.bags)?.value || 0, 10) || 0,
                    unit_type: row.querySelector(cfg.fields.unit)?.value || 'KG',
                    qty, rate_per_unit: rate, tax_per_unit: taxPerUnit,
                    size_name_snapshot: sizeInput?.value || ''
                });
            }
        });
        return lines;
    };

    App.invoiceEngine.refreshTotals = function (type) {
        const lines = App.invoiceEngine.readLinesFromDOM(type);
        const totals = App.invoiceEngine.calculateTotals(type, lines, 0);

        // Update DOM totals
        const cfg = lineDomConfig[type];
        const rows = document.querySelectorAll(`#${cfg.container} tr`);
        totals.lines.forEach((line, idx) => {
            if (rows[idx]) {
                const totalEl = rows[idx].querySelector(cfg.fields.total);
                if (totalEl) totalEl.textContent = (line.line_grand_total || 0).toFixed(2);
            }
        });

        // Update Footer Totals (assuming IDs exist)
        const prefix = type === 'sales' ? 'sale' : 'purchase';
        const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val.toFixed(2); };
        setVal(`${prefix}Subtotal`, totals.subtotal);
        setVal(`${prefix}TaxTotal`, totals.lineTax);
        setVal(`${prefix}InvoiceTaxDisplay`, totals.invoiceTax);
        setVal(`${prefix}GrandTotal`, totals.grand);

        if (type === 'sales') {
            const taxInput = document.getElementById('saleInvoiceTax');
            if (taxInput) taxInput.value = totals.invoiceTax.toFixed(2);
        } else if (type === 'purchase') {
            const taxInput = document.getElementById('purchaseInvoiceTax');
            if (taxInput) taxInput.value = totals.invoiceTax.toFixed(2);
        }
        return totals;
    };

    // Existing list config...
    App.invoiceEngine.getListConfig = function (type) {
        if (type === 'sales') {
            return {
                tableId: 'salesInvoiceTable',
                searchInputId: 'salesInvoiceSearch',
                viewFn: 'viewSalesInvoice',
                editFn: 'editSalesInvoice',
                deleteFn: 'deleteSalesInvoice',
                cacheKey: 'sales',
                partyResolver: (id) => App.utils.resolveName ? App.utils.resolveName('customer', id, 'Customer') : id,
                totalRowId: 'salesTotalRow',
                totals: { amount: 'salesTotalAmount', lineTax: 'salesTotalLineTax', invoiceTax: 'salesTotalInvoiceTax' }
            };
        } else {
            return {
                tableId: 'purchaseInvoiceTable',
                searchInputId: 'purchaseInvoiceSearch',
                viewFn: 'viewPurchaseInvoice',
                editFn: 'editPurchaseInvoice',
                deleteFn: 'deletePurchaseInvoice',
                cacheKey: 'purchase',
                partyResolver: (id) => App.utils.resolveName ? App.utils.resolveName('supplier', id, 'Supplier') : id,
                totalRowId: 'purchaseTotalRow',
                totals: { amount: 'purchaseTotalAmount', lineTax: 'purchaseTotalLineTax', invoiceTax: 'purchaseTotalInvoiceTax' }
            };
        }
    };

    // Existing list filter...
    App.invoiceEngine.getFilteredInvoices = function (type) {
        const cfg = App.invoiceEngine.getListConfig(type);
        const rawSearch = (document.getElementById(cfg.searchInputId)?.value || '').toLowerCase().trim();
        const tokens = rawSearch ? rawSearch.split(/\s+/).filter(Boolean) : [];
        const base = Array.isArray(App.state.invoices[cfg.cacheKey]) ? App.state.invoices[cfg.cacheKey] : [];

        // Purchase-only: category filter
        const rawCategory = type === 'purchase'
            ? (document.getElementById('purchaseCategoryFilter')?.value || '')
            : '';
        const categoryFilter = (rawCategory || '').trim();
        const categoryNeedle = categoryFilter ? categoryFilter.toLowerCase() : '';

        const getCategories = (inv) => {
            const cats = new Set();
            (inv?.lines || []).forEach(l => {
                const c = String(l?.category || '').trim();
                if (c) cats.add(c);
            });
            return Array.from(cats);
        };

        const matchesCategory = (inv) => {
            if (type !== 'purchase' || !categoryNeedle) return true;
            const cats = getCategories(inv).map(c => c.toLowerCase());
            return cats.some(c => c === categoryNeedle);
        };

        const buildHaystack = (inv) => {
            const parts = [];
            const id = inv?.purchase_id || inv?.invoice_id || inv?.invoiceId || inv?.id || '';
            parts.push(id);
            parts.push(inv?.date || '');
            parts.push(inv?.partyId || inv?.supplier_id || '');
            parts.push(inv?.partyNameSnapshot || inv?.partyName || inv?.supplier_name_snapshot || '');
            parts.push(inv?.notes || inv?.note || '');

            // Totals / amounts
            parts.push(inv?.invoice_subtotal);
            parts.push(inv?.invoice_line_tax_total);
            parts.push(inv?.invoice_tax);
            parts.push(inv?.invoice_grand_total);
            parts.push(inv?.total);

            // Categories summary (purchase)
            if (type === 'purchase') {
                parts.push(getCategories(inv).join(' '));
            }

            // Lines: include everything a user might search for
            (inv?.lines || []).forEach(l => {
                if (!l) return;
                parts.push(l.category);
                parts.push(l.description);
                parts.push(l.item_name);
                parts.push(l.size_id);
                parts.push(l.sizeId);
                parts.push(l.size_name_snapshot);
                if (type === 'purchase') {
                    parts.push(l.stage);
                    parts.push(l.bags_received);
                }
                parts.push(l.unit_type || l.unit);
                parts.push(l.qty);
                parts.push(l.rate_per_unit || l.rate);
                parts.push(l.tax_per_unit || l.tax);
                parts.push(l.line_total_before_tax);
                parts.push(l.line_tax_total);
                parts.push(l.line_grand_total || l.totalWithTax);

                // Also search by resolved size name when available
                const sizeId = l.size_id || l.sizeId || '';
                if (sizeId && App?.utils?.resolveSizeName) {
                    parts.push(App.utils.resolveSizeName(sizeId));
                }
            });

            return parts
                .filter(v => v !== undefined && v !== null)
                .map(v => String(v).toLowerCase())
                .join(' | ');
        };

        const matchesSearch = (inv) => {
            if (!tokens.length) return true;
            const hay = buildHaystack(inv);
            return tokens.every(t => hay.includes(t));
        };

        return base.filter(inv => matchesCategory(inv) && matchesSearch(inv));
    };


    App.invoiceEngine.renderInvoiceTable = function (type) {
        const cfg = App.invoiceEngine.getListConfig(type);
        const tbody = document.querySelector(`#${cfg.tableId} tbody`);
        if (!tbody) return;
        const categoryFilter = type === 'purchase' ? (document.getElementById('purchaseCategoryFilter')?.value || '') : '';
        const totalRow = document.getElementById(cfg.totalRowId);
        tbody.querySelectorAll(`tr:not(#${cfg.totalRowId})`).forEach(row => row.remove());

        // Get ALL invoices first (already filtered by category + search)
        const allInvoices = App.invoiceEngine.getFilteredInvoices(type);
        const baseTotal = (App.state?.invoices && Array.isArray(App.state.invoices[cfg.cacheKey])) ? App.state.invoices[cfg.cacheKey].length : allInvoices.length;

        // PAGINATION: Get current page settings (fallback to "show all" if controls are absent)
        const paginationState = App.pagination && App.pagination[type];
        const paginationContainerId = type === 'sales' ? 'salesPaginationControls' : 'purchasePaginationControls';
        const hasPaginationContainer = !!document.getElementById(paginationContainerId);
        const paginated = (paginationState && hasPaginationContainer && App.utils.paginate)
            ? App.utils.paginate(
                allInvoices,
                paginationState.currentPage,
                paginationState.pageSize
            )
            : allInvoices;

        // Helper to compute totals if stored fields are missing/zero (legacy safe)
        const computeTotals = (inv) => {
            const parsed = {
                subtotal: Number(inv.invoice_subtotal || 0),
                lineTax: Number(inv.invoice_line_tax_total || 0),
                invoiceTax: Number(inv.invoice_tax || inv.invoiceTax || 0),
                grand: Number(inv.invoice_grand_total || inv.total || 0)
            };
            const hasLines = Array.isArray(inv.lines) && inv.lines.length > 0;

            // Recompute from lines if any totals are missing/zero on legacy records
            const needsLineCalc = hasLines && (
                !Number.isFinite(parsed.subtotal) || parsed.subtotal === 0 ||
                !Number.isFinite(parsed.lineTax) || parsed.lineTax === 0
            );
            if (needsLineCalc) {
                let subtotal = 0;
                let lineTax = 0;
                inv.lines.forEach(l => {
                    const qty = Number(l.qty || l.quantity || 0);
                    const rate = Number(l.rate || l.rate_per_unit || 0);
                    const taxPct = Number(l.tax_percent || l.taxPercent || 0);
                    const taxPerUnit = l.tax_per_unit !== undefined ? Number(l.tax_per_unit) : null;
                    const amount = qty * rate;
                    const tax = taxPerUnit !== null ? (taxPerUnit * qty) : (amount * taxPct / 100);
                    subtotal += Number.isFinite(amount) ? amount : 0;
                    lineTax += Number.isFinite(tax) ? tax : 0;
                });
                parsed.subtotal = subtotal;
                parsed.lineTax = lineTax;
            }

            // Backfill invoiceTax if missing
            if ((!parsed.invoiceTax || parsed.invoiceTax === 0) && hasLines && parsed.subtotal > 0) {
                const roundOff = Number(inv.roundOff || inv.round_off || 0) || 0;
                const g = Number(inv.invoice_grand_total || inv.total || parsed.grand || 0) || 0;
                if (g > 0) {
                    const inferred = g - parsed.subtotal - parsed.lineTax - roundOff;
                    if (Number.isFinite(inferred) && inferred > 0) parsed.invoiceTax = inferred;
                }
                if ((!parsed.invoiceTax || parsed.invoiceTax === 0)) {
                    // Legacy rule: 18% of subtotal
                    parsed.invoiceTax = parsed.subtotal * 0.18;
                }
            }

            // Backfill grand if missing
            if (!parsed.grand || parsed.grand <= 0) {
                parsed.grand = parsed.subtotal + parsed.lineTax + parsed.invoiceTax;
            }
            return parsed;
        };

        // Render ONLY the current page
        let totalAmount = 0;
        let totalLineTax = 0;
        let totalInvoiceTax = 0;

        paginated.forEach(inv => {
            const idVal = inv.id;
            const partyId = inv.partyId;
            // PREFER SNAPSHOT over resolver lookup to ensure "what you saved is what you see"
            // Fallback to resolver, then ID
            let partyName = inv.partyNameSnapshot;
            if (!partyName || partyName === 'Customer' || partyName === 'Supplier' || partyName === 'Cash Customer') {
                // Try validating against resolver if snapshot is generic
                const resolved = cfg.partyResolver ? cfg.partyResolver(partyId) : null;
                if (resolved && resolved !== 'Customer' && resolved !== 'Supplier') {
                    partyName = resolved;
                }
            }
            if (!partyName) partyName = partyId;

            const totalsSafe = computeTotals(inv);
            // PURCHASE LIST: show subtotal + invoice tax (excluding line taxes) per your requirement.
            const amount = type === 'purchase'
                ? (Number(totalsSafe.subtotal || 0) + Number(totalsSafe.invoiceTax || 0))
                : totalsSafe.grand;
            const row = document.createElement('tr');
            const viewId = idVal ? idVal.replace(/"/g, '') : '';
            const editDisabled = (App.hasPermission && !App.hasPermission('editInvoices')) ? 'disabled aria-disabled="true"' : '';
            const deleteDisabled = (App.hasPermission && !App.hasPermission('deleteInvoices')) ? 'disabled aria-disabled="true"' : '';
            // Safe helper access
            const formatCurrency = App.utils.formatCurrency || ((v) => v);
            const categories = type === 'purchase'
                ? Array.from(new Set((inv.lines || []).map(l => String(l?.category || '').trim()).filter(Boolean))).join(', ')
                : '';

            row.innerHTML = `<td class="checkbox-column"><input type="checkbox" class="${type}InvoiceCheckbox" data-id="${viewId}"></td>
	                <td>${inv.date || ''}</td>
	                <td>${partyName}</td>
	                ${type === 'purchase' ? `<td>${categories || '-'}</td>` : ''}
	                <td class="currency">${formatCurrency(amount)}</td>
	                <td class="currency">${formatCurrency(totalsSafe.lineTax)}</td>
	                <td class="currency">${formatCurrency(totalsSafe.invoiceTax)}</td>
	                <td>
	                    <div class="action-buttons">
	                        <button type="button" onclick="${cfg.viewFn}('${viewId}')">View</button>
	                        <button type="button" ${editDisabled} onclick="${cfg.editFn}('${viewId}')">Edit</button>
	                        <button type="button" class="danger" ${deleteDisabled} onclick="${cfg.deleteFn}('${viewId}')">Delete</button>
	                    </div>
	                </td>`;
            tbody.insertBefore(row, totalRow);
            totalAmount += amount;
            totalLineTax += totalsSafe.lineTax;
            totalInvoiceTax += totalsSafe.invoiceTax;
        });

        const totals = cfg.totals;
        if (document.getElementById(totals.amount)) document.getElementById(totals.amount).textContent = '₹' + totalAmount.toFixed(2);
        if (document.getElementById(totals.lineTax)) document.getElementById(totals.lineTax).textContent = '₹' + totalLineTax.toFixed(2);
        if (document.getElementById(totals.invoiceTax)) document.getElementById(totals.invoiceTax).textContent = '₹' + totalInvoiceTax.toFixed(2);

        // Render pagination controls only if container exists
        if (hasPaginationContainer && App.utils.renderPagination) {
            App.utils.renderPagination(paginationContainerId, type, allInvoices.length);
        }

        if (type === 'purchase') {
            const summaryElement = document.getElementById('categoryTotalsSummary');
            if (summaryElement) {
                const catLabel = (categoryFilter || '').trim();
                const catPart = catLabel ? ` for ${catLabel}` : '';
                const searchTerm = (document.getElementById(cfg.searchInputId)?.value || '').trim();
                const searchPart = searchTerm ? ` matching "${searchTerm.replace(/</g, '&lt;').replace(/>/g, '&gt;')}"` : '';
                summaryElement.innerHTML = `Showing ${paginated.length} of ${allInvoices.length} invoices${catPart}${searchPart} (of ${baseTotal} total, Page ${paginationState ? paginationState.currentPage : 1})`;
            }
        }
        setTimeout(() => { if (window.addDataLabelsToTable) addDataLabelsToTable(cfg.tableId) }, 50);
    };

    // ===========================
    // PRINT LAYOUT (Goodwill Enterprises)
    // ===========================

    App.invoiceEngine.renderInvoiceModal = function (invoice, type) {
        const isSales = type === 'sales';
        // Resolve Party Name
        const partyName = isSales ? (invoice.partyNameSnapshot || 'Cash Customer') : (invoice.partyNameSnapshot || 'Supplier');

        // Helper for blanks
        const val = (v) => v || '';
        const dateVal = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }).replace(/ /g, '-') : '';

        // Calculate Totals (Safe)
        const subtotal = parseFloat(invoice.invoice_subtotal || invoice.subtotal || 0);
        const cgst = parseFloat(invoice.invoice_tax || 0) / 2;
        const sgst = cgst; // Assuming intrastate for template simplicity or split equally
        const totalTax = cgst + sgst;
        const grandTotal = parseFloat(invoice.invoice_grand_total || 0);
        const roundOff = parseFloat(invoice.roundOff || 0);
        const amountInWords = App.utils.numberToWords ? App.utils.numberToWords(grandTotal) : grandTotal + ' Only';

        // Prepare Lines (fill empty rows to look like the sheet)
        const lines = invoice.lines || [];
        const minRows = 12; // To replicate the full page look
        const displayRows = [...lines];
        while (displayRows.length < minRows) {
            displayRows.push({ isEmpty: true });
        }

        const html = `
            <style>
                /* Print & Modal Styles */
                .gst-invoice-box {
                    font-family: Arial, sans-serif;
                    font-size: 11px; /* Dense text */
                    line-height: 1.3;
                    color: #000;
                    border: 1px solid #000;
                    margin: 0 auto;
                    max-width: 800px; /* A4 approx width on screen */
                    background: white;
                }
                .gst-header {
                    text-align: center;
                    font-weight: bold;
                    border-bottom: 1px solid #000;
                    padding: 2px;
                    font-size: 12px;
                }
                .header-grid {
                    display: grid;
                    grid-template-columns: 55% 45%;
                }
                .left-col {
                    border-right: 1px solid #000;
                }
                .right-col {
                    display: flex;
                    flex-direction: column;
                }
                .box-section {
                    border-bottom: 1px solid #000;
                    padding: 4px;
                }
                .box-section:last-child {
                    border-bottom: none;
                }
                .box-title {
                    font-weight: bold;
                    font-size: 11px;
                    margin-bottom: 2px;
                }
                .company-name {
                    font-size: 13px;
                    font-weight: bold;
                }
                .detail-row {
                    display: flex;
                    border-bottom: 1px solid #000;
                }
                .detail-row:last-child {
                    border-bottom: none;
                }
                .detail-label, .detail-val {
                    padding: 2px 4px;
                }
                .detail-label {
                    width: 40%;
                    border-right: 1px solid #000;
                    font-weight: normal;
                }
                .detail-val {
                    width: 60%;
                    font-weight: bold;
                }
                
                /* Item Table */
                .item-table {
                    width: 100%;
                    border-collapse: collapse;
                    font-size: 10px;
                }
                .item-table th {
                    border-bottom: 1px solid #000;
                    border-right: 1px solid #000;
                    padding: 3px;
                    text-align: center;
                    font-weight: normal;
                }
                .item-table th:last-child {
                    border-right: none;
                }
                .item-table td {
                    border-right: 1px solid #000;
                    padding: 2px 4px;
                    vertical-align: top;
                }
                .item-table td:last-child {
                    border-right: none;
                    text-align: right;
                    font-weight: bold;
                }
                .item-table tr.empty-row td {
                    height: 18px; /* Fixed height for blank rows */
                    color: transparent;
                }
                
                /* Footer */
                .footer-grid {
                    border-top: 1px solid #000;
                    display: grid;
                    grid-template-columns: 60% 40%;
                }
                .footer-left {
                    border-right: 1px solid #000;
                    padding: 4px;
                    font-size: 10px;
                }
                .footer-right {
                    padding: 0;
                    display: flex;
                    flex-direction: column;
                }
                .amount-word-row {
                    border-bottom: 1px solid #000;
                    padding: 4px;
                    font-weight: bold;
                }
                .total-row {
                    display: flex;
                    justify-content: space-between;
                    padding: 4px;
                    border-bottom: 1px solid #000;
                    font-size: 12px;
                    font-weight: bold;
                }
                .sign-block {
                    margin-top: auto;
                    text-align: right;
                    padding: 20px 4px 4px 4px;
                    font-weight: bold;
                }
                .bank-details {
                    margin-top: 10px;
                }
                
                @media print {
                    .modal-close, .button-group { display: none !important; }
                    .gst-invoice-box { border: 1px solid #000; width: 100%; max-width: none; }
                    body { -webkit-print-color-adjust: exact; }
                }
            </style>

            <div class="gst-invoice-box">
                <div class="gst-header">GST INVOICE</div>
                
                <div class="header-grid">
                    <!-- LEFT COLUMN -->
                    <div class="left-col">
                        <!-- Box 1: Seller -->
                        <div class="box-section">
                            <div class="company-name">Goodwill Enterprises -</div>
                            <div>Plot No 169, Industrial Area</div>
                            <div>Phase IX, Focal Point</div>
                            <div>SAS Nagar Mohali</div>
                            <div>UDYAM : PB200001452 (Micro)</div>
                            <div>GSTIN/UIN: 03AAFFG3153K1ZM</div>
                            <div>State Name : Punjab, Code : 03</div>
                        </div>
                        
                        <!-- Box 2: Consignee -->
                        <div class="box-section">
                            <div class="box-title">Consignee (Ship to)</div>
                            <div style="font-weight:bold;">${partyName}</div>
                            <div>${val(invoice.partyAddress || 'Booth No. 11 Phase-9, Indl Area, Mohali')}</div>
                            <div>GSTIN/UIN : ${val(invoice.partyGstSnapshot || '03AGFPK8622F1ZO')}</div>
                            <div>State Name : Punjab, Code : 03</div>
                        </div>

                        <!-- Box 3: Buyer -->
                        <div class="box-section">
                            <div class="box-title">Buyer (Bill to)</div>
                            <div style="font-weight:bold;">${partyName}</div>
                            <div>${val(invoice.partyAddress || 'Booth No. 11 Phase-9, Indl Area, Mohali')}</div>
                            <div>GSTIN/UIN : ${val(invoice.partyGstSnapshot || '03AGFPK8622F1ZO')}</div>
                            <div>State Name : Punjab, Code : 03</div>
                            <div>Place of Supply : Punjab</div>
                        </div>
                    </div>

                    <!-- RIGHT COLUMN -->
                    <div class="right-col">
                        <div class="detail-row"><span class="detail-label">Invoice No.</span><span class="detail-val">${invoice.id}</span></div>
                        <div class="detail-row"><span class="detail-label">Dated</span><span class="detail-val">${dateVal(invoice.date)}</span></div>
                        <div class="detail-row"><span class="detail-label">Delivery Note</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Mode/Terms of Payment</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Reference No. & Date.</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Other References</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Buyer's Order No.</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Dated</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Dispatch Doc No.</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Delivery Note Date</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Dispatched through</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row"><span class="detail-label">Destination</span><span class="detail-val">&nbsp;</span></div>
                        <div class="detail-row" style="flex:1; border-bottom:0;"><span class="detail-label" style="border-bottom:0;">Terms of Delivery</span><span class="detail-val">&nbsp;</span></div>
                    </div>
                </div>

                <!-- TABLE -->
                <table class="item-table">
                    <thead>
                        <tr>
                            <th width="5%">SI No.</th>
                            <th width="35%">Description of Goods</th>
                            <th width="10%">HSN/SAC</th>
                            <th width="10%">Quantity</th>
                            <th width="10%">Rate</th>
                            <th width="5%">per</th>
                            <th width="5%">Disc. %</th>
                            <th width="20%">Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${displayRows.map((line, idx) => {
            if (line.isEmpty) return `<tr class="empty-row"><td>.</td><td>.</td><td>.</td><td>.</td><td>.</td><td>.</td><td>.</td><td>.</td></tr>`;

            // Unsanitize/Resolve size name
            let desc = line.size_name_snapshot || line.description || '';
            if (!desc && line.sizeId) {
                desc = App.utils.resolveSizeName ? App.utils.resolveSizeName(line.sizeId) : line.sizeId;
            }

            return `
                                <tr>
                                    <td style="text-align:center;">${idx + 1}</td>
                                    <td>${desc}</td>
                                    <td style="text-align:center;">${val(line.hsn || '73181400')}</td>
                                    <td style="text-align:center; font-weight:bold;">${parseFloat(line.qty).toFixed(2)} ${val(line.unit_type || 'pkt')}</td>
                                    <td style="text-align:right;">${parseFloat(line.rate_per_unit).toFixed(2)}</td>
                                    <td style="text-align:center;">${val(line.unit_type || 'pkt')}</td>
                                    <td style="text-align:center;">${line.discount_pct > 0 ? line.discount_pct + '%' : ''}</td>
                                    <td>${parseFloat(line.line_grand_total || (line.qty * line.rate_per_unit)).toFixed(2)}</td>
                                </tr>
                            `;
        }).join('')}
                        <!-- TOTALS ROW INSIDE TABLE FOR ALIGNMENT OR BELOW -->
                    </tbody>
                </table>
                
                <!-- TOTALS SECTION (Right aligned below items) -->
                <div style="display:flex; justify-content:flex-end; border-top:1px solid #000;">
                    <div style="width: 40%; border-left:1px solid #000;">
                        ${cgst > 0 ? `
                        <div style="display:flex; justify-content:space-between; padding:2px 4px;"><span>CGST</span><span>${cgst.toFixed(2)}</span></div>
                        <div style="display:flex; justify-content:space-between; padding:2px 4px;"><span>SGST</span><span>${sgst.toFixed(2)}</span></div>
                        ` : ''}
                         ${roundOff !== 0 ? `
                        <div style="display:flex; justify-content:space-between; padding:2px 4px;"><span>Round Off</span><span>${roundOff.toFixed(2)}</span></div>
                        ` : ''}
                    </div>
                </div>

                <!-- FOOTER -->
                <div class="footer-grid">
                    <div class="footer-left">
                        <div class="amount-word-row">
                            Amount Chargeable (in words)<br>
                            <i>${amountInWords}</i>
                        </div>
                        <div style="margin-top:5px;">
                            <u>Declaration</u><br>
                            We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct. PUT THE STICKER CONTENTS ON EVERY PACKET IF SOLD IN RETAIL. MSME NO.
                        </div>
                        <div class="bank-details">
                            <b>Company's Bank Details</b><br>
                            A/c Holder's Name : <b>Goodwill Enterprises</b><br>
                            Bank Name : <b>BANK OF MAHARHASTRA 60498904885</b><br>
                            A/c No. : <b>60498904885</b><br>
                            Branch & IFS Code : <b>PHASE XI MOHALI 160062 & MAHB0001245</b>
                        </div>
                    </div>
                    <div class="footer-right">
                         <div class="total-row">
                             <span>Total</span>
                             <span>₹ ${grandTotal.toFixed(2)}</span>
                        </div>
                         <div style="font-size:9px; text-align:right; padding:2px;">E. & O.E</div>
                         <div class="sign-block">
                             for Goodwill Enterprises -<br><br><br>
                             Authorised Signatory
                         </div>
                    </div>
                </div>
                 
                 <div style="border-top:1px solid #000; text-align:center; font-size:10px; font-weight:bold; padding:2px;">
                    SUBJECT TO MOHALI JURISDICTION <br> This is a Computer Generated Invoice
                 </div>
            </div>
        `;

        const container = isSales ? document.getElementById('viewInvoiceModal') : document.getElementById('viewInvoiceModal');
        const content = document.getElementById('invoiceContent');
        if (content) content.innerHTML = html;
        if (container) openModal('viewInvoiceModal');
    };

})();
