/**
 * PURCHASE TAB LOGIC
 * Handles purchase invoices, creation, editing, and listing.
 */

(function () {
    // Initialize pagination state for purchase
    if (window.App && window.App.pagination) {
        window.App.pagination.purchase = { currentPage: 1, pageSize: 50, totalItems: 0 };
    }

    // Expose functions globally as they are called by inline HTML event handlers
    window.refreshPurchaseInvoiceList = refreshPurchaseInvoiceList;
    window.toggleReadyScrewFields = toggleReadyScrewFields;
    window.addPurchaseLine = addPurchaseLine;
    window.updatePurchaseTotals = updatePurchaseTotals;
    window.savePurchaseInvoice = savePurchaseInvoice;
    window.clearPurchaseForm = clearPurchaseForm;
    window.viewPurchaseInvoice = viewPurchaseInvoice;
    window.editPurchaseInvoice = editPurchaseInvoice;
    window.deletePurchaseInvoice = deletePurchaseInvoice;

    // ========== PURCHASE INVOICE ==========
    const READY_SCREW_STAGE_OPTIONS = [
        { value: 'Header', label: 'Header Output' },
        { value: 'Rolling', label: 'Rolling Output' },
        { value: 'Furnace', label: 'Hardening Output' },
        { value: 'Tampering', label: 'Tampering Output' },
        { value: 'Plating', label: 'Plating Output' },
        { value: 'Finished Goods', label: 'Finished Goods' }
    ];

    async function refreshPurchaseInvoiceList() {
        try {
            // Reset to page 1 when refreshing
            App.pagination.purchase.currentPage = 1;
            // Load purchase invoices into App.state.invoices.purchase
            await App.db.listInvoices('purchase');
            // Re-render purchase invoice table using the unified engine
            App.invoiceEngine.renderInvoiceTable('purchase');

            // Attach Search Listener (if not already attached)
            const searchInput = document.getElementById('purchaseInvoiceSearch');
            if (searchInput && !searchInput.dataset.listenerAttached) {
                searchInput.addEventListener('input', () => {
                    App.pagination.purchase.currentPage = 1; // Reset to page 1 on search
                    App.invoiceEngine.renderInvoiceTable('purchase');
                });
                searchInput.dataset.listenerAttached = 'true';
            }

        } catch (error) {
            console.error("Error refreshing purchase invoices:", error);
        }
    }

    function toggleReadyScrewFields(row, categorySelect) {
        const category = (categorySelect?.value || '').toLowerCase();
        const isReady = category === 'ready screws';
        const isWire = category === 'wire';

        // Find wrappers from existing DOM structure
        const sizeInput = row.querySelector('.it-size');
        const stageSelect = row.querySelector('.it-stage');
        const bagsInput = row.querySelector('.it-bags');

        const sizeWrapper = sizeInput ? sizeInput.closest('.ready-only-field') : null;
        const stageWrapper = stageSelect ? stageSelect.closest('.ready-only-field') : null;
        const bagsWrapper = bagsInput ? bagsInput.closest('.ready-only-field') : null;

        // Show size for Wire and Ready Screws
        if (sizeWrapper) {
            sizeWrapper.style.display = (isReady || isWire) ? '' : 'none';
        }

        // Stage + Bags only for Ready Screws
        if (stageWrapper) {
            stageWrapper.style.display = isReady ? '' : 'none';
            // Default stage to Finished Goods when showing for Ready Screws
            if (isReady && stageSelect && !stageSelect.value) {
                stageSelect.value = 'Finished Goods';
            }
        }
        if (bagsWrapper) {
            // Show bags for ready screws, and also for wire (unlocked as requested)
            bagsWrapper.style.display = (isReady || isWire) ? '' : 'none';
        }

        // Clearing logic:
        // If category is neither Ready nor Wire, clear all fields
        if (!isReady && !isWire) {
            if (sizeInput) {
                sizeInput.value = '';
                if (sizeInput.dataset) {
                    delete sizeInput.dataset.sizeId;
                }
            }
            if (stageSelect) stageSelect.value = '';
            if (bagsInput) bagsInput.value = '';
        }
    }

    async function addPurchaseLine(initialData = null) {
        const tbody = document.getElementById('purchaseLineItems');
        const id = 'pl_' + Date.now();
        const stageOptionsHtml = READY_SCREW_STAGE_OPTIONS.map(opt => `<option value="${opt.value}">${opt.label}</option>`).join('');
        const row = document.createElement('tr');
        row.id = id;
        row.innerHTML = `
            <td><select class="it-category" data-id="${id}">
                <option value="">Select Category</option>
                <option value="Maintenance">Maintenance</option>
                <option value="Machine Repair">Machine Repair</option>
                <option value="RAW MATERIALS">RAW MATERIALS</option>
                <option value="Other">Other</option>
                <option value="Wire">Wire</option>
                <option value="Ready Screws">Ready Screws</option>
                <option value="P E">P E</option>
                <option value="miscellaneous">miscellaneous</option>
            </select></td>
            <td><input type="text" class="it-name" placeholder="Description" data-id="${id}"></td>
            <td>
                <div class="ready-only-field" style="display:none;">
                    <div class="autocomplete-wrapper">
                        <input type="text" class="it-size autocomplete-input" placeholder="Type size name..." data-id="${id}" autocomplete="off">
                        <div class="autocomplete-dropdown" id="purchaseSizeDropdown_${id}"></div>
                    </div>
                </div>
            </td>
            <td>
                <div class="ready-only-field" style="display:none;">
                    <select class="it-stage" data-id="${id}">
                        <option value="">Select Stage</option>
                        ${stageOptionsHtml}
                    </select>
                </div>
            </td>
            <td>
                <div class="ready-only-field" style="display:none;">
                    <input type="number" class="it-bags" min="1" step="1" placeholder="# Bags">
                </div>
            </td>
            <td><select class="it-unit" data-id="${id}"><option>KG</option><option>PKT</option></select></td>
            <td><input type="number" class="it-qty" step="0.01" data-id="${id}"></td>
            <td><input type="number" class="it-rate" step="0.01" data-id="${id}"></td>
            <td><input type="number" class="it-tax" step="0.01" data-id="${id}"></td>
            <td><span class="it-total">0</span></td>
            <td><button type="button" onclick="document.getElementById('${id}').remove(); updatePurchaseTotals();" class="danger" style="padding: 4px 8px; font-size: 12px;">Delete</button></td>
        `;
        tbody.appendChild(row);

        const categorySelect = row.querySelector('.it-category');
        const sizeInput = row.querySelector('.it-size');
        const dropdown = row.querySelector(`#purchaseSizeDropdown_${id}`);
        const stageSelect = row.querySelector('.it-stage');
        const bagsInput = row.querySelector('.it-bags');

        sizeInput?.addEventListener('input', async (e) => {
            // If user types, the previous selected sizeId becomes invalid.
            if (e && e.target && e.target.dataset) delete e.target.dataset.sizeId;
            const search = e.target.value.toLowerCase();
            if (!search) { dropdown.classList.remove('active'); return; }
            if (!search) { dropdown.classList.remove('active'); return; }

            let list = (App.state.sizes && App.state.sizes.list) ? App.state.sizes.list : [];
            if (!list.length) {
                const raw = await fbGetAll('sizes');
                updateSizeCaches(raw);
                list = App.state.sizes.list;
            }

            const matches = list.filter(s => (s.size_name || '').toLowerCase().includes(search) || (s.code || '').toLowerCase().includes(search) || (s.wire_name || '').toLowerCase().includes(search));
            dropdown.innerHTML = '';
            matches.forEach(size => {
                const div = document.createElement('div');
                div.className = 'autocomplete-item';
                div.textContent = size.size_name || size.wire_name || size.label;
                div.onclick = () => {
                    e.target.value = size.size_name;
                    e.target.dataset.sizeId = size.id;
                    row.querySelector('.it-unit').value = size.default_unit_type || 'KG';
                    const unit = row.querySelector('.it-unit').value;
                    row.querySelector('.it-rate').value = unit === 'KG' ? size.price_per_kg || 0 : size.price_per_pkt || 0;
                    dropdown.classList.remove('active');
                    updatePurchaseTotals();
                };
                dropdown.appendChild(div);
            });
            if (matches.length > 0) dropdown.classList.add('active');
        });

        sizeInput?.addEventListener('blur', async () => {
            const val = String(sizeInput.value || '').trim();
            if (!val) return;
            if (sizeInput.dataset.sizeId) return;

            const resolved = (App.utils && typeof App.utils.resolveSizeId === 'function') ? App.utils.resolveSizeId(val) : null;
            if (!resolved) {
                App.utils.markInvalid(sizeInput, 'Select size from dropdown');
                App.ui.showToast('Select a size from the dropdown (don’t just type).', 'error');
                return;
            }
            sizeInput.dataset.sizeId = resolved;
            const rec = App.state && App.state.sizes && App.state.sizes.byId ? App.state.sizes.byId[resolved] : null;
            if (rec && (rec.size_name || rec.wire_name)) sizeInput.value = rec.size_name || rec.wire_name;
            dropdown.classList.remove('active');
            updatePurchaseTotals();
        });

        row.querySelector('.it-unit').addEventListener('change', async (e) => {
            const sizeId = sizeInput?.dataset.sizeId;
            if (sizeId) {
                const fullSize = App.state.sizes.byId[sizeId] || await fbGet('sizes', sizeId);
                if (fullSize) {
                    row.querySelector('.it-rate').value = e.target.value === 'KG' ? fullSize.price_per_kg || 0 : fullSize.price_per_pkt || 0;
                    updatePurchaseTotals();
                }
            }
        });

        function applyInitialData(data) {
            if (!data) return;
            if (data.category) categorySelect.value = data.category;
            if (data.description) row.querySelector('.it-name').value = data.description;
            if (data.sizeName) {
                sizeInput.value = data.sizeName;
                sizeInput.dataset.sizeId = data.sizeId || '';
            }
            if (stageSelect) {
                if (data.stage) {
                    stageSelect.value = data.stage;
                } else if ((data.category || '').toLowerCase() === 'ready screws') {
                    stageSelect.value = 'Finished Goods';
                }
            }
            if (typeof data.receivedBags !== 'undefined' && bagsInput) {
                bagsInput.value = data.receivedBags;
            }
            if (data.unit) row.querySelector('.it-unit').value = data.unit;
            if (typeof data.qty !== 'undefined') row.querySelector('.it-qty').value = data.qty;
            if (typeof data.rate !== 'undefined') row.querySelector('.it-rate').value = data.rate;
            if (typeof data.tax !== 'undefined') row.querySelector('.it-tax').value = data.tax;
            if (typeof data.total !== 'undefined') row.querySelector('.it-total').textContent = Number(data.total).toFixed(2);
        }

        row.querySelectorAll('input[type="number"]').forEach(el => {
            el.addEventListener('wheel', function (e) { e.preventDefault(); });
        });
        row.querySelectorAll('input, select').forEach(el => {
            el.addEventListener('input', updatePurchaseTotals);
            el.addEventListener('change', updatePurchaseTotals);
        });

        categorySelect.addEventListener('change', () => toggleReadyScrewFields(row, categorySelect));

        // Auto-calculate Bags for Wire (Qty / 53)
        row.querySelector('.it-qty').addEventListener('input', (e) => {
            const cat = categorySelect.value;
            const unit = row.querySelector('.it-unit').value;
            const qty = parseFloat(e.target.value);
            if (cat === 'Wire' && unit === 'KG' && qty && bagsInput) {
                // Logic: 53 KG = Avg, 60 KG = Max.
                // We take the higher of the two requirements:
                // 1. Target Avg (Qty / 53)
                // 2. Max Capacity (Qty / 60) -> ensures no bag > 60kg
                bagsInput.value = Math.max(Math.round(qty / 53), Math.ceil(qty / 60));
            }
        });
        applyInitialData(initialData);
        toggleReadyScrewFields(row, categorySelect);
        return row;
    }

    function updatePurchaseTotals() {
        App.invoiceEngine.refreshTotals('purchase');
    }



    async function savePurchaseInvoice(overrideData = null) {
        if (!overrideData) {
            const form = document.getElementById('purchaseInvoiceForm');
            App.utils.clearValidation(form);
            if (!App.hasPermission('editInvoices')) {
                App.ui.showToast('You do not have permission to edit invoices', 'error');
                return;
            }
        }

        const date = overrideData ? overrideData.date : document.getElementById('purchaseDate').value;
        const suppId = overrideData ? overrideData.partyId : document.getElementById('purchaseSupplierId').value;
        const notes = overrideData ? (overrideData.notes || '') : (document.getElementById('purchaseNotes').value || '');
        const existingId = overrideData ? (overrideData.id || '') : document.getElementById('purchaseInvoiceIdEdit').value;

        if (!date) {
            if (overrideData) throw new Error('Date is reserved/required');
            App.utils.markInvalid(document.getElementById('purchaseDate'), 'Date is required'); return;
        }
        if (!suppId) {
            if (overrideData) throw new Error('Supplier is required');
            App.utils.markInvalid(document.getElementById('purchaseSupplier'), 'Supplier is required'); return;
        }

        // 1. Read Lines
        const rawLines = overrideData ? overrideData.lines : App.invoiceEngine.readLinesFromDOM('purchase');
        // console.log('DEBUG: Purchase rawLines:', rawLines);

        if (rawLines.length === 0) {
            if (overrideData) throw new Error('No lines in invoice');
            App.ui.showToast('Add at least one item', 'error'); return;
        }

        // Ensure sizes cache is loaded; validation requires a known sizeId (prevents ghost saves).
        if (!(App.state && App.state.sizes && App.state.sizes.byId && Object.keys(App.state.sizes.byId).length)) {
            try {
                const rawSizes = await fbGetAll('sizes');
                updateSizeCaches(rawSizes);
            } catch (e) { }
        }

        // 1.5 Validate lines (prevents saving invoices with typed/unknown sizes)
        const v = App.invoiceEngine.validateInvoice('purchase', { date, partyId: suppId, lines: rawLines });
        if (!v.valid) {
            if (overrideData) throw new Error(v.errors[0]?.message || 'Invoice validation failed');
            v.errors.forEach((err) => {
                const m = String(err.field || '').match(/^line-(\d+)-(.+)$/);
                if (!m) return;
                const idx = parseInt(m[1], 10);
                const field = m[2];
                const row = document.querySelectorAll('#purchaseLineItems tr')[idx];
                if (!row) return;
                if (field === 'size') App.utils.markInvalid(row.querySelector('.it-size'), err.message);
                if (field === 'stage') App.utils.markInvalid(row.querySelector('.it-stage'), err.message);
                if (field === 'bags') App.utils.markInvalid(row.querySelector('.it-bags'), err.message);
                if (field === 'qty') App.utils.markInvalid(row.querySelector('.it-qty'), err.message);
            });
            App.ui.showToast(v.errors[0]?.message || 'Fix invoice errors', 'error');
            return;
        }

        // Final hard-block: for Ready Screws/Wire lines, size_id must be a known sizeId
        const hasBadSize = rawLines.some((l) => {
            const category = String(l?.category || '').toLowerCase();
            const required = category.includes('ready') || category.includes('wire');
            if (!required) return false;
            const sid = String(l?.size_id || '').trim();
            if (!sid) return true;
            return !(App.state?.sizes?.byId?.[sid]);
        });
        if (hasBadSize) {
            if (overrideData) throw new Error('Invalid size on one or more lines');
            App.ui.showToast('Fix sizes: select from dropdown so sizeId is saved.', 'error');
            return;
        }

        // 2. Calculate Totals (ensure stored invoice_tax matches what UI shows)
        const totals = App.invoiceEngine.calculateTotals('purchase', rawLines, 0);
        const taxInput = document.getElementById('purchaseInvoiceTax');
        if (taxInput) taxInput.value = totals.invoiceTax.toFixed(2);
        const pricingResult = PricingEngine.calculateInvoice(rawLines, totals.invoiceTax);
        // console.log('DEBUG: PricingResult:', pricingResult);

        // 3. Construct Invoice Object
        let invId = existingId;
        if (!invId) {
            invId = await App.invoiceEngine.nextInvoiceId('purchase');
        }

        const suppRecord = getSupplierById(suppId);
        const suppNameInput = overrideData ? (App.state.suppliers.byId?.[suppId]?.name || 'Unknown') : (document.getElementById('purchaseSupplier').value || '');

        const invoice = {
            id: invId,
            date: date,
            partyId: suppId,
            partyNameSnapshot: (suppRecord && suppRecord.name) ? suppRecord.name : (suppNameInput || 'Supplier'),
            partyGstSnapshot: suppRecord ? suppRecord.gstNumber : '',
            lines: rawLines.map((l, i) => ({
                ...l,
                // Ensure calculated values are stored
                amount: pricingResult.lines[i] ? pricingResult.lines[i].amount : l.amount,
                taxAmount: pricingResult.lines[i] ? pricingResult.lines[i].taxAmount : l.taxAmount,
                totalWithTax: pricingResult.lines[i] ? pricingResult.lines[i].totalWithTax : l.totalWithTax
            })),
            invoice_subtotal: pricingResult.subtotal,
            invoice_line_tax_total: pricingResult.lineTaxTotal,
            invoice_tax: pricingResult.invoiceTax,
            invoice_grand_total: pricingResult.grandTotal,
            roundOff: pricingResult.roundOff,
            notes: notes,
            updatedAt: new Date().toISOString(),
            createdBy: existingId ? ((await App.db.getInvoice('purchase', existingId))?.createdBy || (typeof getCurrentUserName === 'function' ? getCurrentUserName() : 'User')) : (typeof getCurrentUserName === 'function' ? getCurrentUserName() : 'User'),
            updatedBy: typeof getCurrentUserName === 'function' ? getCurrentUserName() : 'User'
        };

        // 4. ATOMIC UPDATE PREPARATION
        const atomicUpdates = {};

        try {
            // A. If Editing: REVERSE old impact
            if (existingId) {
                const oldInvoice = await App.db.getInvoice('purchase', existingId);
                if (oldInvoice && Array.isArray(oldInvoice.lines)) {
                    for (const oldLine of oldInvoice.lines) {
                        const sizeId = oldLine.size_id || oldLine.sizeId;
                        if (!sizeId) continue;

                        const stageKey = oldLine.stage || 'Finished Goods';

                        let targetStage = stageKey;
                        if (oldLine.category && oldLine.category.toLowerCase().includes('wire')) {
                            targetStage = 'Wire';
                        }

                        const path = `inventory/${targetStage}/${sizeId}`;

                        const qtyToRemove = (oldLine.category && oldLine.category.toLowerCase().includes('wire'))
                            ? (oldLine.bags_received || 0)
                            : (oldLine.bags_received || Math.max(1, Math.ceil(oldLine.qty || 0)));

                        // Get current value from atomicUpdates or State
                        let currentVal = atomicUpdates[path];
                        if (currentVal === undefined) {
                            const stateStage = (appState.inventory && appState.inventory[targetStage]) || {};
                            const stateVal = stateStage[sizeId];
                            currentVal = (typeof stateVal === 'object' ? stateVal.qty : parseFloat(stateVal)) || 0;
                        }

                        const newVal = Math.max(0, currentVal - qtyToRemove);
                        atomicUpdates[path] = newVal;
                    }

                    // Reverse Ledger
                    const allLedgers = await fbGetAll('ledgerEntries');
                    const oldEntries = allLedgers.filter(l => l.reference_id === existingId && l.reference_type === 'PURCHASE');
                    oldEntries.forEach(entry => {
                        atomicUpdates[`ledgerEntries/${entry.id}`] = null;
                    });
                }
            }

            // B. Apply NEW Impact
            for (const line of invoice.lines) {
                const sizeId = line.size_id || line.sizeId;
                if (!sizeId) continue;

                let targetStage = line.stage || 'Finished Goods';
                if (line.category && line.category.toLowerCase().includes('wire')) {
                    targetStage = 'Wire';
                }

                const path = `inventory/${targetStage}/${sizeId}`;

                const qtyToAdd = (line.category && line.category.toLowerCase().includes('wire'))
                    ? (line.bags_received || 0)
                    : (line.bags_received || Math.max(1, Math.ceil(line.qty || 0)));

                let baseVal = atomicUpdates[path];
                if (baseVal === undefined) {
                    const stateStage = (appState.inventory && appState.inventory[targetStage]) || {};
                    const stateVal = stateStage[sizeId];
                    baseVal = (typeof stateVal === 'object' ? stateVal.qty : parseFloat(stateVal)) || 0;
                }

                atomicUpdates[path] = baseVal + qtyToAdd;
            }

            // Prepare Invoice Update
            atomicUpdates[`purchaseInvoices/${invId}`] = invoice;

            // Prepare Ledger Entry
            const ledgerEntry = LedgerEngine.createPurchaseEntry(invoice);
            ledgerEntry.id = `LED_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
            atomicUpdates[`ledgerEntries/${ledgerEntry.id}`] = ledgerEntry;

            // console.log('DEBUG: Final atomicUpdates Payload:', atomicUpdates);

            // C. EXECUTE ATOMIC WRITE
            await database.ref().update(atomicUpdates);

            // D. Post-Save Handlers
            if (!overrideData) {
                App.ui.showToast(`Saved purchase invoice ${invId}`, 'success');
                clearPurchaseForm();
                refreshPurchaseInvoiceList();
            } else {
                console.log(`Imported Purchase Invoice ${invId}`);
            }

            // Record Log
            recordActionLog(existingId ? 'Purchase Updated' : 'Purchase Created', `Invoice ${invId}`, {
                entityType: 'purchaseInvoice',
                invoiceId: invId,
                grandTotal: invoice.grandTotal
            });

            // Update UI Caches
            if (typeof renderInventoryTab === 'function') renderInventoryTab();
            if (typeof renderFinishedGoodsList === 'function') renderFinishedGoodsList();

            return invId;

        } catch (error) {
            console.error('Atomic Save Failed:', error);
            if (!overrideData) {
                App.ui.showToast('Failed to save invoice. Data was not modified.', 'error');
            } else {
                throw error;
            }
        }
    }

    function clearPurchaseForm() {
        document.getElementById('purchaseInvoiceForm').reset();
        document.getElementById('purchaseDate').value = getToday();
        document.getElementById('purchaseLineItems').innerHTML = '';
        document.getElementById('purchaseSupplierId').value = '';
        document.getElementById('purchaseInvoiceTax').value = '0';
        document.getElementById('purchaseSubtotal').textContent = '0';
        document.getElementById('purchaseTaxTotal').textContent = '0';
        document.getElementById('purchaseInvoiceTaxDisplay').textContent = '0';
        document.getElementById('purchaseGrandTotal').textContent = '0';
        document.getElementById('purchaseInvoiceIdEdit').value = '';
        addPurchaseLine();
    }

    async function viewPurchaseInvoice(purId) {
        try {
            const inv = await App.db.getInvoice('purchase', purId);
            if (!inv) {
                App.ui.showToast('Invoice not found', 'error');
                return;
            }
            await App.invoiceEngine.renderInvoiceModal(inv, 'purchase');
        } catch (error) {
            console.error('Error viewing purchase invoice:', error);
            App.ui.showToast('Error loading invoice: ' + error.message, 'error');
        }
    }

    async function editPurchaseInvoice(purId) {
        try {
            const inv = await App.db.getInvoice('purchase', purId);
            if (!inv) return;

            const supplierId = inv.partyId || '';
            const supplierName = getPartyNameDisplay('purchase', supplierId, inv.partyNameSnapshot || 'Supplier');

            document.getElementById('purchaseDate').value = inv.date;
            document.getElementById('purchaseSupplier').value = supplierName;
            document.getElementById('purchaseSupplierId').value = supplierId;
            document.getElementById('purchaseInvoiceTax').value = inv.invoice_tax || '0';
            document.getElementById('purchaseNotes').value = inv.notes || '';
            document.getElementById('purchaseLineItems').innerHTML = '';

            for (const line of inv.lines) {
                const sizeId = line.size_id || line.sizeId || '';
                const sizeName = App.utils.resolveSizeName(sizeId);
                await addPurchaseLine({
                    category: line.category,
                    description: line.description || '',
                    sizeName,
                    sizeId: sizeId,
                    unit: line.unit_type || 'KG',
                    qty: line.qty,
                    rate: line.rate_per_unit,
                    tax: line.tax_per_unit,
                    total: line.line_grand_total,
                    stage: line.stage || '',
                    receivedBags: line.bags_received || ''
                });
            }
            document.getElementById('purchaseInvoiceIdEdit').value = purId;
            updatePurchaseTotals();
            switchPurchaseSubtab('purchase-create', document.querySelector('#purchase .subtab-btn'));
        } catch (error) {
            App.ui.reportIssue('Error editing purchase invoice', error, 'error');
        }
    }

    async function deletePurchaseInvoice(purId) {
        if (!App.hasPermission('deleteInvoices')) {
            App.ui.showToast('You do not have permission to delete invoices', 'error');
            return;
        }
        const inv = await App.db.getInvoice('purchase', purId);
        if (!inv) {
            App.ui.showToast('Invoice not found', 'error');
            return;
        }
        const supplierName = getPartyNameDisplay('purchase', inv.partyId, inv.partyNameSnapshot || 'Supplier');
        const totalDisplay = App.utils.formatCurrency(inv.invoice_grand_total || 0);
        if (!confirm(`Delete purchase ${purId} for ${supplierName}? Total ${totalDisplay}`)) return;

        // ATOMIC DELETION & RESTORATION
        const atomicUpdates = {};

        for (const line of inv.lines || []) {
            const sizeId = line.size_id || line.sizeId;
            if (!sizeId) continue;

            const category = (line.category || '').toLowerCase();
            const stage = line.stage || 'Finished Goods';
            let targetStage = stage;

            if (category.includes('wire')) targetStage = 'Wire';
            else if (category.includes('ready')) targetStage = stage;
            else if (category === 'finished goods') targetStage = 'Finished Goods';

            // If it affect inventory (ready screws or wire)
            if (category.includes('wire') || category.includes('ready') || category === 'finished goods') {
                const path = `inventory/${targetStage}/${sizeId}`;

                // Deleting purchase means REMOVING the stock it added
                const qtyToRemove = line.bags_received || Math.max(1, Math.ceil(line.qty || 0));

                // Get current val from State
                const stateStage = (appState.inventory && appState.inventory[targetStage]) || {};
                const stateVal = stateStage[sizeId];
                const currentVal = (typeof stateVal === 'object' ? stateVal.qty : parseFloat(stateVal)) || 0;

                const newVal = Math.max(0, currentVal - qtyToRemove);
                atomicUpdates[path] = newVal;
            }
        }

        // Ledger Deletion
        try {
            const ledgers = await fbGetAll('ledgerEntries');
            const ents = ledgers.filter(l => l.reference_id === purId && l.reference_type === 'PURCHASE');
            ents.forEach(ent => {
                atomicUpdates[`ledgerEntries/${ent.id}`] = null;
            });
        } catch (err) {
            console.warn('Unable to fetch ledgers for batch delete', err);
        }

        // Invoice Deletion
        atomicUpdates[`purchaseInvoices/${purId}`] = null;

        try {
            await database.ref().update(atomicUpdates);

            if (typeof renderInventoryTab === 'function') renderInventoryTab();
            if (typeof renderFinishedGoodsList === 'function') renderFinishedGoodsList();

        } catch (err) {
            App.ui.reportIssue('Unable to delete purchase invoice', err, 'error');
            return; // Stop if failed
        }

        // Log inventory rollback if applicable
        recordActionLog('Inventory Rollback', `Rolled back inventory for deleted purchase invoice ${purId}`, {
            entityType: 'inventory',
            purchaseId: purId,
            affectedSizes: 'Multiple'
        });

        recordActionLog('Purchase Invoice Deleted', `Deleted purchase invoice ${purId} for ${supplierName}`, {
            entityType: 'purchaseInvoice',
            invoiceId: purId,
            supplierId: inv.partyId,
            grandTotal: inv.invoice_grand_total
        });
        App.ui.showToast('Purchase invoice deleted', 'success');
    }

})();
