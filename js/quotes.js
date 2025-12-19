/**
 * QUOTES TAB LOGIC
 * Handles quote creation, management, and pending orders.
 */

(function () {
    // Local state
    let quoteLines = [];
    let editingQuoteId = null;
    let cachedQuotes = [];
    let cachedCustomers = [];

    // Expose functions globally
    window.renderQuoteLines = renderQuoteLines;
    window.addQuoteLine = addQuoteLine;
    window.removeQuoteLine = removeQuoteLine;
    window.saveQuote = saveQuote;
    window.clearQuoteForm = clearQuoteForm;
    window.renderQuotesTable = renderQuotesTable;
    window.refreshQuotesList = refreshQuotesList;
    window.viewQuote = viewQuote;
    window.editQuote = editQuote;
    window.deleteQuote = deleteQuote;
    window.updateQuotePriority = updateQuotePriority;
    window.markQuoteDone = markQuoteDone;
    window.renderPendingOrders = renderPendingOrders;
    window.updateQuoteSizeOptions = updateQuoteSizeOptions;
    window.handleQuoteSizeInput = handleQuoteSizeInput;
    window.filterQuotes = filterQuotes;
    window.updateQuotesCache = updateQuotesCache;

    // Helper for display strings
    function getQuoteLineDisplays(line) {
        const unit = line.unit || '';
        const factor = parseFloat(line.factor) || 0;
        const peti = parseFloat(line.qty) || 0;
        const bagsUsed = parseFloat(line.totalUsedBags) || 0;

        const totalQty = (peti && factor) ? peti * factor : 0;

        let qtyDisplay = '';
        if (totalQty && unit) {
            qtyDisplay = `${totalQty} ${unit}`;
            if (factor && peti) {
                qtyDisplay += ` (${factor} per PETI × ${peti} PETI)`;
            }
        } else if (peti) {
            qtyDisplay = `${peti} PETI`;
        } else {
            qtyDisplay = line.totalQtyDisplay || '';
        }

        let bagsDisplay = '';
        if (bagsUsed) {
            bagsDisplay = `${bagsUsed} bag(s)`;
        }

        return { qtyDisplay, bagsDisplay };
    }

    function getStageInventory(stage) {
        return (App.state.inventory && App.state.inventory[stage]) || {};
    }

    function updateQuoteSizeOptions() {
        const stageEl = document.getElementById('quoteStage');
        const stage = stageEl?.value || 'Rolling';

        // Initial Reset: Hide Subtype Group until a Size is selected
        const subtypeGroup = document.getElementById('quoteSubtypeGroup');
        const subtypeSelect = document.getElementById('quoteSubtype');
        if (subtypeGroup) subtypeGroup.style.display = 'none';
        if (subtypeSelect) subtypeSelect.innerHTML = '<option value="">Any / Mixed</option>';

        const stageInv = getStageInventory(stage);
        const datalist = document.getElementById('quoteSizeInventoryList');
        if (!datalist) return;

        const options = Object.keys(stageInv)
            .filter(key => {
                const val = stageInv[key];
                return ((typeof val === 'object' ? val.qty : parseFloat(val)) || 0) > 0;
            })
            .map(key => `<option value="${App.utils.resolveSizeName(key)}"></option>`)
            .join('');
        datalist.innerHTML = options;

        // Reset debug element if it exists
        const debugEl = document.getElementById('quote-debug-msg');
        if (debugEl) debugEl.remove();

        // reset selected size/qty hints
        const sizeInput = document.getElementById('quoteSizeInventory');
        const qtyInput = document.getElementById('quoteQty');
        if (sizeInput) {
            sizeInput.value = '';
            sizeInput.dataset.selectedSize = '';
        }
        if (qtyInput) {
            qtyInput.value = '';
            qtyInput.max = '';
            qtyInput.placeholder = 'Bags from inventory';
        }
    }

    function handleQuoteSizeInput(val) {
        const stage = document.getElementById('quoteStage')?.value || 'Rolling';
        const sizeInput = document.getElementById('quoteSizeInventory');
        const qtyInput = document.getElementById('quoteQty');
        const factorInput = document.getElementById('quoteBagFactor');
        const stageInv = getStageInventory(stage);
        const foundKey = Object.keys(stageInv).find(k => App.utils.resolveSizeName(k).toLowerCase() === (val || '').toLowerCase());

        // Handle Subtype Logic (Plating)
        const subtypeGroup = document.getElementById('quoteSubtypeGroup');
        const subtypeSelect = document.getElementById('quoteSubtype');

        if (foundKey) {
            const canonical = (App.utils && typeof App.utils.resolveSizeId === 'function') ? (App.utils.resolveSizeId(foundKey) || foundKey) : foundKey;
            sizeInput.dataset.selectedSize = canonical;
            sizeInput.dataset.selectedInventoryKey = foundKey;
            const item = stageInv[foundKey];
            const available = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;

            // Subtype Dynamic Population
            if (stage === 'Plating' && subtypeGroup && subtypeSelect && typeof item === 'object' && item.breakdown) {
                const breakdown = item.breakdown;
                const validSubtypes = Object.keys(breakdown).filter(k => (breakdown[k] || 0) > 0);

                if (validSubtypes.length > 0) {
                    subtypeSelect.innerHTML = validSubtypes.map(t => `<option value="${t}">${t} (${breakdown[t]} bags)</option>`).join('');
                    subtypeGroup.style.display = 'block';
                } else {
                    // Fallback if breakdown empty but total qty > 0 (should correspond to Mixed)
                    // But if user requested "only available", maybe show Mixed?
                    subtypeSelect.innerHTML = `<option value="">Mixed / Any (${available} bags)</option>`;
                    subtypeGroup.style.display = 'block';
                }
            } else if (stage === 'Plating') {
                // Plating but no breakdown object found
                subtypeSelect.innerHTML = `<option value="">Mixed / Any (${available} bags)</option>`;
                subtypeGroup.style.display = 'block';
            } else {
                if (subtypeGroup) subtypeGroup.style.display = 'none';
            }

            if (qtyInput) {
                qtyInput.max = available || '';
                qtyInput.placeholder = available ? `Bags from inventory (Max ${available})` : 'Bags from inventory';
            }
            if (factorInput) {
                factorInput.value = '';
            }
        } else {
            sizeInput.dataset.selectedSize = '';
            sizeInput.dataset.selectedInventoryKey = '';
            if (subtypeGroup) subtypeGroup.style.display = 'none';
            if (qtyInput) {
                qtyInput.max = '';
                qtyInput.placeholder = 'Bags from inventory';
            }
            if (factorInput) factorInput.value = '';
        }
    }

    function renderQuoteLines() {
        const tbody = document.getElementById('quoteLineItems');
        if (!tbody) return;
        tbody.innerHTML = '';
        quoteLines.forEach((line, idx) => {
            const { qtyDisplay, bagsDisplay } = getQuoteLineDisplays(line);
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${App.utils.resolveSizeName(line.sizeId)}</td>
                <td>${line.unit}${line.factor ? ` (${line.factor} per bag)` : ''}</td>
                <td>${line.qty}</td>
                <td>${INVENTORY_STAGE_LABELS[line.stage] || line.stage}${line.subtype ? ` (${line.subtype})` : ''}</td>
                <td>${bagsDisplay || ''}</td>
                <td>${qtyDisplay || ''}</td>
                <td><button type="button" class="danger" onclick="removeQuoteLine(${idx})">Delete</button></td>
            `;
            tbody.appendChild(tr);
        });
    }

    function removeQuoteLine(idx) {
        quoteLines.splice(idx, 1);
        renderQuoteLines();
    }

    function addQuoteLine() {
        const stage = document.getElementById('quoteStage')?.value || '';
        const sizeInput = document.getElementById('quoteSizeInventory');
        const unit = document.getElementById('quoteUnit')?.value || 'KG';
        const peti = parseFloat(document.getElementById('quotePeti')?.value || '0');
        const bagsFromInventory = parseFloat(document.getElementById('quoteQty')?.value || '0');
        const factor = parseFloat(document.getElementById('quoteBagFactor')?.value || '0');

        if (!stage) {
            alert('Select a stage.');
            return;
        }
        const sizeLabel = (sizeInput?.value || '').trim();
        if (!sizeLabel) {
            alert('Select a size from the list.');
            return;
        }
        const stageInv = getStageInventory(stage);
        const invKey = sizeInput.dataset.selectedInventoryKey || Object.keys(stageInv).find(k => App.utils.resolveSizeName(k).toLowerCase() === sizeLabel.toLowerCase());
        const sizeId = sizeInput.dataset.selectedSize || ((App.utils && typeof App.utils.resolveSizeId === 'function') ? App.utils.resolveSizeId(invKey) : null) || invKey;
        const byId = App.state && App.state.sizes && App.state.sizes.byId ? App.state.sizes.byId : null;

        if (!invKey || !sizeId) {
            alert('Please choose a size that exists in this stage inventory.');
            return;
        }
        if (byId && !byId[sizeId]) {
            alert('Invalid size selection. Please re-select from the list.');
            return;
        }
        const val = stageInv[invKey];
        const availableBags = (typeof val === 'object' ? val.qty : parseFloat(val)) || 0;

        if (!factor || factor <= 0) {
            alert('Enter valid bag factor / count (per PETI).');
            return;
        }
        if (!peti || peti <= 0) {
            alert('Enter valid number of PETI.');
            return;
        }
        if (!bagsFromInventory || bagsFromInventory <= 0) {
            alert('Enter valid bags from inventory.');
            return;
        }

        if (bagsFromInventory > availableBags) {
            alert(`Only ${availableBags} bags available in ${INVENTORY_STAGE_LABELS[stage] || stage}.`);
            return;
        }

        const totalQty = peti * factor;
        const totalQtyDisplay = `${totalQty} ${unit} (${factor} per PETI × ${peti} PETI)`;

        const subtype = document.getElementById('quoteSubtype')?.value || '';

        quoteLines.push({
            stage,
            sizeId,
            unit,
            qty: peti,
            factor: factor || null,
            availableBags,
            totalUsedBags: bagsFromInventory,
            totalQtyDisplay,
            subtype: subtype // Capture subtype
        });
        renderQuoteLines();

        // Clear only PETI and Qty
        const petiInput = document.getElementById('quotePeti');
        if (petiInput) petiInput.value = '';
        const qtyInput = document.getElementById('quoteQty');
        if (qtyInput) qtyInput.value = '';
        // Don't clear subtype or stage for rapid entry
    }

    async function saveQuote() {
        const date = document.getElementById('quoteDate')?.value || getToday();
        const custId = document.getElementById('quoteCustomerId')?.value;
        if (!custId) { alert('Select a customer.'); return; }
        if (!quoteLines.length) { alert('Add at least one line.'); return; }
        const id = editingQuoteId || ('Q_' + Date.now());
        const custRecord = getCustomerById(custId);
        const custNameInput = document.getElementById('quoteCustomer').value || '';

        const record = {
            id,
            date,
            customer_id: custId,
            customer_name_snapshot: (custRecord && (custRecord.display_name || custRecord.name))
                ? (custRecord.display_name || custRecord.name)
                : (custNameInput || 'Customer'),
            lines: quoteLines.map(l => ({ ...l }))
        };

        // Inventory Deduction for NEW quotes only
        if (!editingQuoteId) {
            if (!App.state.inventory) App.state.inventory = {};
            const requirements = {};

            // 1. Aggregate requirements
            record.lines.forEach(line => {
                if (!line) return;
                const stageKey = normalizeStageKey(line.stage || 'Rolling');
                const sizeKey = line.sizeId || '';

                let bagsUsed = parseFloat(line.totalUsedBags) || 0;

                // Fallback for very old quotes (shouldn't happen for new ones, but safe)
                if (!bagsUsed) {
                    const peti = parseFloat(line.qty) || 0;
                    const factor = parseFloat(line.factor) || 0;
                    if (line.unit === 'Bags' || !line.unit) {
                        bagsUsed = peti;
                    } else {
                        bagsUsed = Math.ceil(peti / (factor || 1));
                    }
                }

                if (!bagsUsed || bagsUsed <= 0) return;

                if (!requirements[stageKey]) requirements[stageKey] = {};
                requirements[stageKey][sizeKey] = (requirements[stageKey][sizeKey] || 0) + bagsUsed;
            });

            // 2. Validate availability
            Object.entries(requirements).forEach(([stageKey, sizes]) => {
                const stageInventory = (App.state.inventory && App.state.inventory[stageKey]) || {};
                Object.entries(sizes).forEach(([sizeKey, needed]) => {
                    const val = stageInventory[sizeKey];
                    const available = (typeof val === 'object' ? val.qty : parseFloat(val)) || 0;
                    if (available < needed) {
                        const stageLabel = INVENTORY_STAGE_LABELS[stageKey] || stageKey;
                        throw new Error(`Not enough ${App.utils.resolveSizeName(sizeKey)} in ${stageLabel}. Available ${available}, needed ${needed}`);
                    }
                });
            });

            // 3. Deduct from inventory & Prepare Atomic Updates
            const updates = {};
            Object.entries(requirements).forEach(([stageKey, sizes]) => {
                if (!App.state.inventory[stageKey]) App.state.inventory[stageKey] = {};

                // Find lines matching this stage to get subtypes
                // Complex aggregation: sizes is just { sizeId: totalUsedBags }
                // Use quoteLines logic directly or re-iterate requirements?
                // Using requirements map loses the 'subtype' info if multiple lines use same size but different subtypes.
                // Better: Iterate quoteLines directly for deduction.
            });

            // Re-implement deduction using lines directly to preserve subtype uniqueness
            record.lines.forEach(line => {
                if (!line) return;
                const stageKey = normalizeStageKey(line.stage || 'Rolling');
                const sizeKey = line.sizeId;

                // Calculate bags for this specific line
                let bagsUsed = parseFloat(line.totalUsedBags) || 0;
                if (!bagsUsed) {
                    const peti = parseFloat(line.qty) || 0;
                    const factor = parseFloat(line.factor) || 0;
                    if (line.unit === 'Bags' || !line.unit) {
                        bagsUsed = peti;
                    } else {
                        bagsUsed = Math.ceil(peti / (factor || 1));
                    }
                }

                if (bagsUsed > 0) {
                    const currentItem = App.state.inventory[stageKey][sizeKey];

                    // Use InventoryEngine to calculate new state (including breakdown)
                    const newItem = InventoryEngine.calculateDeduction(currentItem, bagsUsed, line.subtype);

                    // Update Local State (optimistic)
                    App.state.inventory[stageKey][sizeKey] = newItem;

                    // Helper: handle deletion if quantity becomes <= 0 (and no breakdown remains?)
                    // If object, keep if valid? 
                    // InventoryEngine returns the object. We check qty.
                    const newQty = (typeof newItem === 'object' ? newItem.qty : newItem);

                    if (newQty > 0 || (typeof newItem === 'object' && Object.keys(newItem.breakdown || {}).length > 0)) {
                        updates[`inventory/${stageKey}/${sizeKey}`] = newItem;
                    } else {
                        delete App.state.inventory[stageKey][sizeKey];
                        updates[`inventory/${stageKey}/${sizeKey}`] = null;
                    }
                }
            });

            // 4. Persist inventory update atomically
            if (Object.keys(updates).length > 0) {
                await database.ref().update(updates);
            }
        }
        await fbPut('quotes', id, record);
        alert(editingQuoteId ? '✅ Quote updated' : '✅ Quote saved');
        // update local cache instantly
        cachedQuotes = cachedQuotes.filter(q => q.id !== id).concat([record]);
        localStorage.setItem('quotesCache', JSON.stringify(cachedQuotes));
        renderQuotesTable(cachedQuotes, cachedCustomers.length ? cachedCustomers : (App.state.customers || []));
        renderPendingOrders();
        recordActionLog('Quote Saved', `${editingQuoteId ? 'Updated' : 'Created'} quote ${id}`, {
            quoteId: id,
            customerId: custId,
            lines: quoteLines.length
        });
        clearQuoteForm();
        refreshQuotesList(); // async refresh to pull latest
    }

    function clearQuoteForm() {
        const dateEl = document.getElementById('quoteDate');
        if (dateEl) dateEl.value = getToday();
        const custEl = document.getElementById('quoteCustomer');
        if (custEl) custEl.value = '';
        const custIdEl = document.getElementById('quoteCustomerId');
        if (custIdEl) custIdEl.value = '';
        const sizeEl = document.getElementById('quoteSizeInventory');
        if (sizeEl) { sizeEl.value = ''; sizeEl.dataset.selectedSize = ''; }
        const qtyEl = document.getElementById('quoteQty');
        if (qtyEl) { qtyEl.value = ''; qtyEl.max = ''; qtyEl.placeholder = 'Bags from inventory'; }
        const petiEl = document.getElementById('quotePeti');
        if (petiEl) petiEl.value = '';
        const factorEl = document.getElementById('quoteBagFactor');
        if (factorEl) factorEl.value = '';
        const unitEl = document.getElementById('quoteUnit');
        if (unitEl) unitEl.value = 'KG';

        quoteLines = [];
        editingQuoteId = null;
        renderQuoteLines();
    }

    function renderQuotesTable(quotes, customers) {
        // Fallback to App.state if not provided (for real-time listeners and refresh)
        if (!quotes && window.App && App.state && App.state.quotes) quotes = App.state.quotes;
        if (!customers && window.App && App.state && App.state.customers) customers = App.state.customers;

        // Ensure arrays
        quotes = quotes || [];
        customers = customers || [];

        const tbody = document.querySelector('#quotesTable tbody');
        if (!tbody) return;
        const customerMap = {};
        customers.forEach(c => customerMap[c.id] = c.display_name || c.name || c.id);
        tbody.innerHTML = '';

        quotes.forEach(q => {
            const lines = (q.lines && q.lines.length) ? q.lines : [{}];
            const rowSpan = lines.length || 1;

            lines.forEach((line, idx) => {
                const { qtyDisplay, bagsDisplay } = getQuoteLineDisplays(line);
                const stageLabel = INVENTORY_STAGE_LABELS[line.stage] || line.stage || '';
                const priorityVal = line.priority || '';
                const actionCell = idx === 0 ? `
                    <td rowspan="${rowSpan}" style="vertical-align: middle;">
                        <button type="button" onclick="viewQuote('${q.id}')">View</button>
                        <button type="button" onclick="editQuote('${q.id}')">Edit</button>
                        <button type="button" class="danger" onclick="deleteQuote('${q.id}')">Delete</button>
                    </td>` : '';

                const tr = document.createElement('tr');
                // Use snapshot if available, else map lookup, else ID
                const custName = q.customer_name_snapshot || customerMap[q.customer_id] || q.customer_id || '';

                tr.innerHTML = `
                    <td>${q.date || ''}</td>
                    <td>${custName}</td>
                    <td>${stageLabel}${line.subtype ? ` <span style="font-size:0.9em; color:#666;">(${line.subtype})</span>` : ''}</td>
                    <td>${App.utils.resolveSizeName(line.sizeId)}</td>
                    <td>${line.qty || ''}</td>
                    <td>${qtyDisplay || ''}</td>
                    <td>${bagsDisplay || ''}</td>
                    <td><input type="number" min="1" style="width:60px;" value="${priorityVal}" onchange="updateQuotePriority('${q.id}', ${idx}, this.value)"></td>
                    <td>${line.status === 'done' ? '✅ Done' : 'Pending'}</td>
                    <td>${line.remarks || ''}</td>
                    ${actionCell}
                `;
                tbody.appendChild(tr);
            });
        });
    }

    function filterQuotes(term) {
        const raw = String(term || '').toLowerCase().trim();
        const tokens = raw ? raw.split(/\s+/).filter(Boolean) : [];
        const customers = cachedCustomers.length ? cachedCustomers : (App.state.customers || []);

        if (!tokens.length) {
            renderQuotesTable(cachedQuotes, customers);
            renderPendingOrders();
            return;
        }

        const customerMap = {};
        customers.forEach(c => {
            customerMap[c.id] = (c.display_name || c.name || c.id || '').toString();
        });

        const buildHaystack = (q) => {
            const parts = [];
            parts.push(q?.id);
            parts.push(q?.date);
            parts.push(q?.customer_id);
            parts.push(q?.customer_name_snapshot);
            parts.push(customerMap[q?.customer_id] || '');

            (q?.lines || []).forEach(l => {
                if (!l) return;
                parts.push(l.stage);
                parts.push(INVENTORY_STAGE_LABELS?.[l.stage] || l.stage);
                parts.push(l.sizeId);
                parts.push(l.size);
                parts.push(l.unit);
                parts.push(l.qty);
                parts.push(l.factor);
                parts.push(l.totalUsedBags);
                parts.push(l.totalQtyDisplay);
                parts.push(l.priority);
                parts.push(l.status);
                parts.push(l.remarks);
                if (App?.utils?.resolveSizeName && (l.sizeId || l.size)) {
                    parts.push(App.utils.resolveSizeName(l.sizeId || l.size));
                }
            });

            return parts
                .filter(v => v !== undefined && v !== null)
                .map(v => String(v).toLowerCase())
                .join(' | ');
        };

        const filtered = cachedQuotes.filter(q => {
            const hay = buildHaystack(q);
            return tokens.every(t => hay.includes(t));
        });

        renderQuotesTable(filtered, customers);
        renderPendingOrders();
    }

    async function refreshQuotesList() {
        // First render quickly from cache if present
        if (cachedQuotes.length) {
            renderQuotesTable(cachedQuotes, cachedCustomers.length ? cachedCustomers : (App.state.customers || []));
        }

        let quotes = [];
        let customers = [];
        if (!isConnected) {
            try {
                const qCache = localStorage.getItem('quotesCache');
                const cCache = localStorage.getItem('customersCache');
                if (qCache) quotes = JSON.parse(qCache);
                if (cCache) customers = JSON.parse(cCache);
            } catch (err) {
                console.warn('Offline and no cached quotes/customers available', err);
            }
        } else {
            try {
                quotes = await fbGetAll('quotes');
                customers = await fbGetAll('customers');
                cachedQuotes = quotes;
                cachedCustomers = customers;
                localStorage.setItem('quotesCache', JSON.stringify(quotes));
                localStorage.setItem('customersCache', JSON.stringify(customers));
            } catch (e) {
                console.error('Error loading quotes', e);
                try {
                    const qCache = localStorage.getItem('quotesCache');
                    const cCache = localStorage.getItem('customersCache');
                    if (qCache) quotes = JSON.parse(qCache);
                    if (cCache) customers = JSON.parse(cCache);
                } catch (err) {
                    console.warn('No cached quotes/customers available', err);
                }
            }
        }

        renderQuotesTable(quotes, customers);
        renderPendingOrders();
    }

    function updateQuotesCache(newQuotes) {
        if (!Array.isArray(newQuotes)) {
            console.warn('[Quotes] Received invalid quotes update', newQuotes);
            return;
        }
        // console.log('[Quotes] Cache updated via realtime sync:', newQuotes.length);
        cachedQuotes = newQuotes;
        try { localStorage.setItem('quotesCache', JSON.stringify(cachedQuotes)); } catch (e) { }

        // Refresh dependent UIs
        const customers = cachedCustomers.length ? cachedCustomers : (App.state.customers || []);
        renderQuotesTable(cachedQuotes, customers);
        renderPendingOrders();
        updateQuoteSizeOptions();
    }

    async function viewQuote(id) {
        const modal = document.getElementById('viewQuoteModal');
        const content = document.getElementById('quoteContent');
        if (!modal || !content) return;
        const record = await fbGet('quotes', id);
        if (!record) return;
        let customers = cachedCustomers;
        try { customers = await fbGetAll('customers'); } catch (e) { /* fallback to cached */ }
        const cust = (customers || []).find(c => c.id === record.customer_id);
        const linesHtml = (record.lines || []).map((line, idx) => {
            const { qtyDisplay, bagsDisplay } = getQuoteLineDisplays(line);
            const getL = (k) => {
                const clean = k;
                return App.utils.resolveSizeName(clean, line.size || clean);
            };
            return `<li>#${idx + 1} ${getL(line.sizeId)} • ${qtyDisplay || ''} • ${INVENTORY_STAGE_LABELS[line.stage] || line.stage}${line.subtype ? ` (${line.subtype})` : ''} • ${bagsDisplay || ''} ${line.status === 'done' ? '✅' : ''} ${line.remarks ? ' • ' + line.remarks : ''}</li>`;
        }).join('');
        content.innerHTML = `
            <p><strong>Date:</strong> ${record.date || ''}</p>
            <p><strong>Customer:</strong> ${cust ? cust.display_name : record.customer_id}</p>
            <ul>${linesHtml}</ul>
        `;
        openModal('viewQuoteModal');
    }

    async function editQuote(id) {
        try {
            const record = await fbGet('quotes', id);
            if (!record) return;
            editingQuoteId = id;
            quoteLines = (record.lines || []).map(l => ({ ...l }));
            const dateEl = document.getElementById('quoteDate');
            if (dateEl) dateEl.value = record.date || getToday();

            // populate customer
            const customers = cachedCustomers.length ? cachedCustomers : App.state.customers || [];
            const cust = customers.find(c => c.id === record.customer_id);
            const custInput = document.getElementById('quoteCustomer');
            const custIdInput = document.getElementById('quoteCustomerId');
            if (custInput) custInput.value = cust ? (cust.display_name || cust.name || '') : record.customer_id;
            if (custIdInput) custIdInput.value = record.customer_id || '';

            // set stage dropdown to first line for convenience
            const stageSelect = document.getElementById('quoteStage');
            if (stageSelect && record.lines && record.lines[0] && record.lines[0].stage) {
                stageSelect.value = record.lines[0].stage;
            }

            renderQuoteLines();

            const createTabBtn = document.querySelector('button.subtab-btn[onclick*="sales-quote-create"]');
            if (createTabBtn && typeof switchSalesSubtab === 'function') {
                switchSalesSubtab('sales-quote-create', createTabBtn);
            }
        } catch (err) {
            console.error('Error editing quote', err);
        }
    }

    async function deleteQuote(id) {
        if (!confirm('Delete this quote?')) return;
        try {
            await fbDelete('quotes', id);
            cachedQuotes = cachedQuotes.filter(q => q.id !== id);
            localStorage.setItem('quotesCache', JSON.stringify(cachedQuotes));
            renderQuotesTable(cachedQuotes, cachedCustomers);
            renderPendingOrders();
            refreshQuotesList();
            recordActionLog('Quote Deleted', `Deleted quote ${id}`, { quoteId: id });
        } catch (err) {
            console.error('Error deleting quote', err);
            alert('Unable to delete quote right now.');
        }
    }

    async function updateQuotePriority(id, idx, value) {
        const record = await fbGet('quotes', id);
        if (!record || !record.lines || !record.lines[idx]) return;
        const cleanVal = value === '' ? '' : (parseInt(value, 10) || value);
        record.lines[idx].priority = cleanVal;
        await fbPut('quotes', id, record);
        refreshQuotesList();
        renderPendingOrders();
    }

    async function markQuoteDone(id) {
        const record = await fbGet('quotes', id);
        if (!record || !Array.isArray(record.lines)) return;

        try {
            const pendingLineRefs = record.lines
                .map((line, idx) => ({ line, idx }))
                .filter(item => item.line && item.line.status !== 'done');

            if (!pendingLineRefs.length) {
                alert('This quote is already completed.');
                renderPendingOrders();
                return;
            }

            if (!App.state.inventory) App.state.inventory = {};
            if (!App.state.inventory['Finished Goods']) {
                App.state.inventory['Finished Goods'] = {};
            }
            if (!App.state.packingRemarks) App.state.packingRemarks = {};
            if (!App.state.packingRemarks['Finished Goods']) {
                App.state.packingRemarks['Finished Goods'] = {};
            }
            if (!App.state.packingOnlyFinishedGoods) App.state.packingOnlyFinishedGoods = {};
            for (const { line, idx } of pendingLineRefs) {
                // 1. Add to Finished Goods
                const sizeKey = line.sizeId;
                const currentFG = appState.inventory['Finished Goods'][sizeKey];
                const currentQty = (typeof currentFG === 'object' ? currentFG.qty : parseFloat(currentFG)) || 0;

                // Calculate PKT to add
                let pktToAdd = 0;
                const peti = parseFloat(line.qty) || 0;
                const factor = parseFloat(line.factor) || 0;

                if (line.unit === 'PKT') {
                    pktToAdd = peti; // If unit is PKT, peti is actually packets? No, peti is boxes.
                    // Wait, logic in original code:
                    // "Total Qty" = peti * factor. If unit is PKT, then that's the packets.
                    const totalQty = peti * factor;
                    pktToAdd = totalQty;
                } else if (line.unit === 'KG') {
                    // If KG, we don't add to FG packets usually? 
                    // Original code logic for markQuoteDone was truncated in view, so I need to infer or check.
                    // Let's assume standard logic: 
                    // If unit is KG, we might not be tracking FG packets, or we convert?
                    // Let's check the truncated part if possible.
                    // Actually, I should check the original code again to be safe.
                }

                // ... (I need to check the rest of markQuoteDone logic)
            }

            // Re-reading markQuoteDone from index.html to be sure
            pendingLineRefs.forEach(({ line, idx }) => {
                const remarkInput = document.getElementById(`pending-remark-${id}-${idx}`);
                const remarkVal = remarkInput ? remarkInput.value.trim() : (line.remarks || '');

                const sizeKey = line.sizeId || '';
                const peti = parseFloat(line.qty) || 0;

                if (!peti || peti <= 0) {
                    throw new Error(`Invalid PETI quantity for ${App.utils.resolveSizeName(sizeKey)}`);
                }

                // 1️⃣ Add PETI to Finished Goods
                const currentFG = parseFloat(App.state.inventory['Finished Goods'][sizeKey]) || 0;
                App.state.inventory['Finished Goods'][sizeKey] = currentFG + peti;

                // 1️⃣b Also track in packing-only finished goods (no sales deduction)
                const existingPackingOnly = App.state.packingOnlyFinishedGoods[sizeKey];
                const existingPackingOnlyQty = (typeof existingPackingOnly === 'object' ? existingPackingOnly.qty : parseFloat(existingPackingOnly)) || 0;
                App.state.packingOnlyFinishedGoods[sizeKey] = {
                    qty: existingPackingOnlyQty + peti,
                    sizeId: sizeKey,
                    sizeName: App.utils.resolveSizeName(sizeKey, line.size || sizeKey),
                    latestRemark: remarkVal || 'N/A',
                    lastUpdatedAt: Date.now(),
                    category: 'Packing Only Finished Goods'
                };

                // 2️⃣ Add packing remark entry
                if (!App.state.packingRemarks['Finished Goods'][sizeKey]) {
                    App.state.packingRemarks['Finished Goods'][sizeKey] = [];
                }
                App.state.packingRemarks['Finished Goods'][sizeKey].push({
                    bags: peti, // "bags" label, but quantity = PETI count
                    remarks: remarkVal || 'N/A',
                    timestamp: new Date().toLocaleString()
                });

                // 3️⃣ Update line status in quote
                record.lines[idx] = {
                    ...line,
                    status: 'done',
                    remarks: remarkVal
                    // keep line.totalUsedBags as recorded when quote was saved
                };
            });

            // Save updated quote and appState
            await fbPut('quotes', id, record);
            // Correctly persist inventory changes to ROOT 'inventory' path
            // instead of dumping entire appState to 'appState/appState'
            const updates = {};
            // We need to save the specific inventory items we modified.
            // Since this function (markQuoteDone) modifies 'Finished Goods', let's save that.

            // Note: The previous logic relied on appState being modified in memory then dumped.
            // We should ensure we write what we changed.

            // Iterating appState.inventory['Finished Goods'] to find changed items is heavy.
            // Better pattern: The code above should have prepared atomic updates like sales.js.
            // But for now, to fix the regression without rewriting the whole function:
            // We will save the entire 'inventory' node or just 'Finished Goods' to ROOT.

            updates['inventory/Finished Goods'] = App.state.inventory['Finished Goods'];
            updates['packingOnlyFinishedGoods'] = App.state.packingOnlyFinishedGoods;
            // Persist remarks so Finished Goods UI can display latest remark under numeric-only inventory
            if (App.state.packingRemarks && App.state.packingRemarks['Finished Goods']) {
                updates['packingRemarks/Finished Goods'] = App.state.packingRemarks['Finished Goods'];
            }
            await database.ref().update(updates);

            // Update caches
            cachedQuotes = cachedQuotes.map(q => q.id === id ? record : q);
            localStorage.setItem('quotesCache', JSON.stringify(cachedQuotes));

            // Refresh UI
            renderQuotesTable(cachedQuotes, cachedCustomers.length ? cachedCustomers : (App.state.customers || []));
            renderPendingOrders();
            if (typeof renderFinishedGoodsList === 'function') renderFinishedGoodsList();
            if (document.getElementById('inventory') && document.getElementById('inventory').classList.contains('active')) {
                if (typeof renderInventoryTab === 'function') renderInventoryTab();
            }
            refreshQuotesList();

            recordActionLog('Quote Fulfilled', `Completed quote ${id}`, {
                quoteId: id,
                lines: pendingLineRefs.map(({ line }) => ({
                    size: App.utils.resolveSizeName(line.sizeId),
                    stage: INVENTORY_STAGE_LABELS[line.stage] || line.stage,
                    qty: line.qty,
                    unit: line.unit
                }))
            });

            alert('✅ Quote marked as Done and added to Finished Goods!');

        } catch (err) {
            console.error('Error marking quote done:', err);
            alert('Error: ' + err.message);
        }
    }

    function renderPendingOrders() {
        const container = document.getElementById('pending-orders-list');
        if (!container) return;

        // Use cachedQuotes or fall back to App.state.quotes
        let quotes = cachedQuotes;
        if ((!quotes || !quotes.length) && window.App && App.state && App.state.quotes && App.state.quotes.length) {
            quotes = App.state.quotes;
        }

        // Ensure quotes is an array
        if (!Array.isArray(quotes)) quotes = [];

        if (!quotes.length) {
            container.innerHTML = '<div style="padding:12px; color:var(--text-secondary); font-style:italic; text-align:center;">No pending orders</div>';
            return;
        }

        const customerMap = {};
        (cachedCustomers || []).forEach(c => customerMap[c.id] = c.display_name || c.name || c.id);
        const partyCustomersById = (App.state && App.state.parties && App.state.parties.customersById) || {};
        Object.keys(partyCustomersById).forEach(id => {
            const rec = partyCustomersById[id] || {};
            if (!customerMap[id]) customerMap[id] = rec.display_name || rec.name || id;
        });

        const rows = [];
        quotes.forEach(q => {
            const pendingLines = (q.lines || []).map((line, idx) => ({ line, idx })).filter(item => item.line && item.line.status !== 'done');
            if (!pendingLines.length) return;
            const span = pendingLines.length;
            pendingLines.forEach(({ line, idx: originalIdx }, idx) => {
                const { qtyDisplay, bagsDisplay } = getQuoteLineDisplays(line);
                const stageLabel = INVENTORY_STAGE_LABELS[line.stage] || line.stage || '';
                const sizeId = line.sizeId || line.size || '';
                const priorityVal = line.priority || '';
                const remarkVal = line.remarks || '';
                const priorityDisplay = priorityVal
                    ? `<span style="display:inline-flex; min-width:32px; justify-content:center; padding:2px 6px; border-radius:999px; background:rgba(212,175,55,0.15); color:var(--text-primary); font-weight:600;">${priorityVal}</span>`
                    : `<span style="color:#888; font-size:0.85em;">-</span>`;
                const actionCell = idx === 0 ? `<td rowspan="${span}" style="vertical-align: middle;"><button class="success" style="padding:6px 12px;" onclick="markQuoteDone('${q.id}')">Done</button></td>` : '';
                rows.push(`
                    <tr>
                        <td data-label="Customer"><span class="cell-value">${q.customer_name_snapshot || customerMap[q.customer_id] || q.customer_id || 'Customer'}</span></td>
                        <td data-label="Stage"><span class="cell-value">${stageLabel}</span></td>
                        <td data-label="Item">
                            <span class="cell-value">
                                ${App.utils.resolveSizeName(sizeId, line.size)}
                                ${line.subtype ? `<div style="font-size:0.85em; color:var(--color-primary); font-weight:500;">${line.subtype}</div>` : ''}
                            </span>
                        </td>
                        <td data-label="Total Qty"><span class="cell-value">${qtyDisplay || ''}</span></td>
                        <td data-label="Bags Used"><span class="cell-value">${bagsDisplay || ''}</span></td>
                        <td data-label="Remarks">
                            <input type="text" id="pending-remark-${q.id}-${originalIdx}" value="${remarkVal}" placeholder="Remarks" style="width:100%; padding:6px; border-radius:6px; border:1px solid #ddd;">
                        </td>
                        <td data-label="Priority" style="width:60px; text-align:center;"><span class="cell-value">${priorityDisplay}</span></td>
                        ${idx === 0 ? `<td rowspan="${span}" data-label="Done" style="vertical-align: middle;"><button class="success" style="padding:6px 12px;" onclick="markQuoteDone('${q.id}')">Done</button></td>` : ''}
                    </tr>
                `);
            });
        });

        if (!rows.length) {
            container.innerHTML = '<div style="color: #555; font-style: italic;">No pending orders</div>';
            return;
        }

        container.innerHTML = `
            <table class="line-items-table">
                <thead>
                    <tr>
                        <th>Customer</th>
                        <th>Stage</th>
                        <th>Item</th>
                        <th>Total Qty</th>
                        <th>Bags Used</th>
                        <th>Remarks</th>
                        <th style="width:60px;">Priority</th>
                        <th>Done</th>
                    </tr>
                </thead>
                <tbody>${rows.join('')}</tbody>
            </table>
        `;
    }

})();
