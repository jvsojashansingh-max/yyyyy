/**
 * SALES TAB LOGIC
 * Handles sales invoices, creation, editing, and listing.
 */

(function () {
    // Initialize pagination state for sales
    if (window.App && window.App.pagination) {
        window.App.pagination.sales = { currentPage: 1, pageSize: 50, totalItems: 0 };
    }

    // Expose functions globally as they are called by inline HTML event handlers
    window.addSaleLine = addSaleLine;
    window.updateSalesTotals = updateSalesTotals;
    window.saveSalesInvoice = saveSalesInvoice;
    window.clearSalesForm = clearSalesForm;
    window.refreshSalesInvoiceList = refreshSalesInvoiceList;
    window.viewSalesInvoice = viewSalesInvoice;
    window.editSalesInvoice = editSalesInvoice;
    window.deleteSalesInvoice = deleteSalesInvoice;

    // ========== SALES INVOICE ==========
    async function addSaleLine(initialData = null) {
        const tbody = document.getElementById('saleLineItems');
        const id = 'sl_' + Date.now();
        const row = document.createElement('tr');
        row.id = id;
        row.innerHTML = `
            <td>
                <div class="autocomplete-wrapper">
                    <input type="text" class="sl-size autocomplete-input" placeholder="Type size name..." data-id="${id}" autocomplete="off">
                    <div class="autocomplete-dropdown" id="saleSizeDropdown_${id}"></div>
                </div>
            </td>
            <td><select class="sl-unit" data-id="${id}"><option value="KG">KG</option><option value="PKT">PKT</option></select></td>
            <td><input type="number" class="sl-qty" step="0.01" data-id="${id}"></td>
            <td><input type="number" class="sl-rate" step="0.01" data-id="${id}"></td>
            <td><input type="number" class="sl-disc" min="0" max="100" step="0.01" data-id="${id}" value="0"></td>
            <td><input type="number" class="sl-tax" step="0.01" data-id="${id}"></td>
            <td><span class="sl-total">0</span></td>
            <td><button type="button" onclick="document.getElementById('${id}').remove(); updateSalesTotals();" class="danger">Delete</button></td>
        `;
        tbody.appendChild(row);

        const sizeInput = row.querySelector('.sl-size');
        const dropdown = row.querySelector(`#saleSizeDropdown_${id}`);

        sizeInput.addEventListener('input', async (e) => {
            // If user types, the previous selected sizeId becomes invalid.
            if (e && e.target && e.target.dataset) delete e.target.dataset.sizeId;
            const search = e.target.value.toLowerCase();
            if (!search) { dropdown.classList.remove('active'); return; }

            // Fix: Use normalized list from state if available, or fetch and normalize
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
                // Normalized 'label' is best
                div.textContent = size.size_name || size.wire_name || size.label;
                div.onclick = async () => {
                    e.target.value = size.size_name;
                    e.target.dataset.sizeId = size.id;
                    row.querySelector('.sl-unit').value = size.default_unit_type || 'KG';
                    // Auto-set rate based on unit
                    const unit = row.querySelector('.sl-unit').value;
                    row.querySelector('.sl-rate').value = unit === 'KG' ? size.price_per_kg || 0 : size.price_per_pkt || 0;
                    dropdown.classList.remove('active');
                    updateSalesTotals();
                };
                dropdown.appendChild(div);
            });
            if (matches.length > 0) dropdown.classList.add('active');
        });

        sizeInput.addEventListener('blur', async () => {
            // Enforce that the line ends up with a real sizeId (prevents ghost refs).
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
            updateSalesTotals();
        });

        // Auto-update rate when unit changes
        row.querySelector('.sl-unit').addEventListener('change', async (e) => {
            const sizeId = sizeInput.dataset.sizeId;
            if (sizeId) {
                const fullSize = await fbGet('sizes', sizeId);
                row.querySelector('.sl-rate').value = e.target.value === 'KG' ? fullSize.price_per_kg || 0 : fullSize.price_per_pkt || 0;
                updateSalesTotals();
            }
        });

        function applyInitialData(data) {
            if (!data) return;
            if (data.sizeName) {
                sizeInput.value = data.sizeName;
            }
            if (data.sizeId) {
                sizeInput.dataset.sizeId = data.sizeId;
            }
            if (data.unit) row.querySelector('.sl-unit').value = data.unit;
            if (typeof data.qty !== 'undefined') row.querySelector('.sl-qty').value = data.qty;
            if (typeof data.rate !== 'undefined') row.querySelector('.sl-rate').value = data.rate;
            if (typeof data.discount !== 'undefined') row.querySelector('.sl-disc').value = data.discount;
            if (typeof data.tax !== 'undefined') row.querySelector('.sl-tax').value = data.tax;
            if (typeof data.total !== 'undefined') row.querySelector('.sl-total').textContent = Number(data.total).toFixed(2);
        }

        row.querySelectorAll('input[type="number"]').forEach(el => {
            el.addEventListener('wheel', function (e) { e.preventDefault(); });
        });
        row.querySelectorAll('input, select').forEach(el => {
            el.addEventListener('input', updateSalesTotals);
            el.addEventListener('change', updateSalesTotals);
        });
        applyInitialData(initialData);
        updateSalesTotals();
        return row;
    }

    function updateSalesTotals() {
        App.invoiceEngine.refreshTotals('sales');
    }

    async function saveSalesInvoice(overrideData = null) {
        if (!overrideData) {
            const form = document.getElementById('salesInvoiceForm');
            App.utils.clearValidation(form);

            // 1. Permission Check
            if (!App.hasPermission('editInvoices')) {
                App.ui.showToast('You do not have permission to edit invoices', 'error');
                return;
            }
        }

        // 2. Read & Validate Inputs
        const date = overrideData ? overrideData.date : document.getElementById('saleDate').value;
        const custId = overrideData ? overrideData.customerId : document.getElementById('saleCustomerId').value;
        const notes = overrideData ? (overrideData.notes || '') : (document.getElementById('saleNotes').value || '');
        const existingId = overrideData ? (overrideData.id || '') : document.getElementById('saleInvoiceIdEdit').value;

        if (!date) {
            if (overrideData) throw new Error('Date is reserved');
            App.utils.markInvalid(document.getElementById('saleDate'), 'Date is required'); return;
        }
        if (!custId) {
            if (overrideData) throw new Error('Customer is required');
            App.utils.markInvalid(document.getElementById('saleCustomer'), 'Customer is required'); return;
        }

        // 3. Read Lines from DOM
        const rawLines = overrideData ? overrideData.lines : App.invoiceEngine.readLinesFromDOM('sales');

        if (rawLines.length === 0) {
            if (overrideData) throw new Error('No lines in invoice');
            App.ui.showToast('Add at least one item', 'error'); return;
        }

        // 3.5 Validate lines (prevents saving invoices with typed/unknown sizes)
        // Ensure sizes cache is loaded; validation requires a known sizeId (prevents ghost saves).
        if (!(App.state && App.state.sizes && App.state.sizes.byId && Object.keys(App.state.sizes.byId).length)) {
            try {
                const rawSizes = await fbGetAll('sizes');
                updateSizeCaches(rawSizes);
            } catch (e) { }
        }

        const v = App.invoiceEngine.validateInvoice('sales', { date, partyId: custId, lines: rawLines });
        if (!v.valid) {
            if (overrideData) throw new Error(v.errors[0]?.message || 'Invoice validation failed');
            // Mark size fields if applicable
            v.errors.forEach((err) => {
                const m = String(err.field || '').match(/^line-(\d+)-(.+)$/);
                if (!m) return;
                const idx = parseInt(m[1], 10);
                const field = m[2];
                const row = document.querySelectorAll('#saleLineItems tr')[idx];
                if (!row) return;
                if (field === 'size') App.utils.markInvalid(row.querySelector('.sl-size'), err.message);
                if (field === 'qty') App.utils.markInvalid(row.querySelector('.sl-qty'), err.message);
            });
            App.ui.showToast(v.errors[0]?.message || 'Fix invoice errors', 'error');
            return;
        }

        // Final hard-block: never allow saving if any line is missing a real sizeId
        const hasBadSize = rawLines.some(l => !l || !l.size_id || !(App.state?.sizes?.byId?.[String(l.size_id).trim()]));
        if (hasBadSize) {
            if (overrideData) throw new Error('Invalid size on one or more lines');
            App.ui.showToast('Fix sizes: select from dropdown so sizeId is saved.', 'error');
            return;
        }

        // 4. Calculate Totals (ensure stored invoice_tax matches what UI shows)
        const totals = App.invoiceEngine.calculateTotals('sales', rawLines, 0);
        const taxInput = document.getElementById('saleInvoiceTax');
        if (taxInput) taxInput.value = totals.invoiceTax.toFixed(2);
        const pricingResult = PricingEngine.calculateInvoice(rawLines, totals.invoiceTax);

        // 5. Construct Invoice Object
        let invId = existingId;
        if (!invId) {
            // Logic to get next ID
            invId = await App.invoiceEngine.nextInvoiceId('sales');
        }

        const custRecord = getCustomerById(custId);
        const custNameInput = overrideData ? (App.state.customers.byId?.[custId]?.name || 'Unknown') : (document.getElementById('saleCustomer').value || '');

        const invoice = {
            id: invId,
            date: date,
            partyId: custId,
            partyNameSnapshot: (custRecord && custRecord.name) ? custRecord.name : (custNameInput || 'Customer'),
            partyGstSnapshot: custRecord ? custRecord.gstNumber : '',
            lines: rawLines.map((l, i) => ({
                ...l,
                // Normalize size field for downstream inventory updates
                sizeId: l.sizeId || l.size_id || l.size || '',
                size_id: l.sizeId || l.size_id || l.size || '',
                // Ensure calculated values are stored
                amount: pricingResult.lines ? pricingResult.lines[i].amount : l.amount,
                taxAmount: pricingResult.lines ? pricingResult.lines[i].taxAmount : l.taxAmount,
                totalWithTax: pricingResult.lines ? pricingResult.lines[i].totalWithTax : l.totalWithTax
            })),
            invoice_subtotal: pricingResult.subtotal,
            invoice_line_tax_total: pricingResult.lineTaxTotal,
            invoice_tax: pricingResult.invoiceTax,
            invoice_grand_total: pricingResult.grandTotal,
            roundOff: pricingResult.roundOff,
            notes: notes,
            updatedAt: new Date().toISOString(),
            createdBy: existingId ? (await App.db.getInvoice('sales', existingId))?.createdBy : (typeof getCurrentUserName === 'function' ? getCurrentUserName() : 'User'),
            updatedBy: typeof getCurrentUserName === 'function' ? getCurrentUserName() : 'User'
        };

        // 6. ATOMIC UPDATE PREPARATION
        const atomicUpdates = {}; // The big payload
        // Inventory Aggregator: Map<path, netChange>
        // We aggregate changes locally to avoid overwriting keys in atomicUpdates if the same size appears multiple times (e.g. edit reversal + new apply)
        const inventoryChanges = {};

        try {
            // A. If Editing: REVERSE old impact (ADD back old qty)
            if (existingId) {
                const oldInvoice = await App.db.getInvoice('sales', existingId);
                if (oldInvoice && Array.isArray(oldInvoice.lines)) {
                    for (const oldLine of oldInvoice.lines) {
                        if (!oldLine.sizeId) continue;
                        const path = `inventory/Finished Goods/${oldLine.sizeId}`;
                        const reverseQty = parseFloat(oldLine.qty) || 0;
                        inventoryChanges[path] = (inventoryChanges[path] || 0) + reverseQty;
                    }

                    // Reverse Ledger (Delete old entry - decoupled from inventory logic)
                    try {
                        const allLedgers = await fbGetAll('ledgerEntries');
                        const oldEntries = allLedgers.filter(l => l.reference_id === existingId && l.reference_type === 'SALE');
                        oldEntries.forEach(entry => {
                            atomicUpdates[`ledgerEntries/${entry.id}`] = null; // Delete
                        });
                    } catch (e) { console.warn('Ledger cleanup skipped', e); }
                }
            }

            // B. Apply NEW Impact (SUBTRACT new qty)
            // B. Apply NEW Impact (SUBTRACT new qty)
            for (const line of invoice.lines) {
                if (!line.sizeId) continue;
                const path = `inventory/Finished Goods/${line.sizeId}`;

                // Force Positive Number to guarantee subtraction
                const rawQty = parseFloat(line.qty) || 0;
                const sellQty = Math.abs(rawQty);

                if (rawQty < 0) console.warn('User entered negative quantity?', rawQty, 'Coerced to positive for subtraction:', sellQty);

                // console.log(`[Inventory Calc] Line: ${line.sizeId}, SellQty: ${sellQty}, Current Net: ${inventoryChanges[path] || 0}`);

                inventoryChanges[path] = (inventoryChanges[path] || 0) - sellQty;

                // console.log(`[Inventory Calc] ${line.sizeId} New Net Is: ${inventoryChanges[path]}`);
            }

            // C. Merge aggregated inventory changes into atomicUpdates
            Object.entries(inventoryChanges).forEach(([path, netChange]) => {
                if (netChange !== 0) {
                    atomicUpdates[path] = firebase.database.ServerValue.increment(netChange);
                }
            });

            // Note: We removed the explicit 'stockLevels' update loop because we updated `atomicUpdates` directly above.

            // 6b. Ledger Entry (Decoupled from Atomic Update to prevent Permission blockers)
            const ledgerEntry = LedgerEngine.createSalesEntry(invoice);
            // We'll save this AFTER the main invoice validates and saves

            // Save Invoice
            atomicUpdates[`salesInvoices/${invId}`] = invoice;

            // 7. EXECUTE ATOMIC WRITE (Invoice + Inventory)
            // console.log('Attempting Atomic Save with updates:', atomicUpdates);
            await database.ref().update(atomicUpdates);

            // 8. Log & Cleanup
            const customerName = App.utils.resolveName('customer', custId, 'Customer');

            // 9. Try Saving Ledger Separately (Fire & Forget style to not block UI)
            try {
                const ledgerKey = database.ref('ledgerEntries').push().key;
                await database.ref(`ledgerEntries/${ledgerKey}`).set(ledgerEntry);
                // console.log('Ledger entry creation successful');
            } catch (ledgerErr) {
                console.warn('Ledger entry skipped due to permissions. Invoice saved successfully.', ledgerErr);
                // We do NOT show an error to the user, as the Invoice is safe.
            }

            recordActionLog(
                existingId ? 'Sales Invoice Updated' : 'Sales Invoice Created',
                `${existingId ? 'Updated' : 'Created'} sales invoice ${invId} for ${customerName}`,
                {
                    entityType: 'salesInvoice',
                    invoiceId: invId,
                    customerId: custId,
                    grandTotal: invoice.invoice_grand_total
                }
            );

            if (!overrideData) {
                clearSalesForm();
                App.ui.showToast(`Saved invoice ${invId} successfully`, 'success');
                if (typeof refreshSalesInvoiceList === 'function') refreshSalesInvoiceList();
            } else {
                console.log(`Imported Sales Invoice ${invId}`);
            }

            return invId; // Return ID for caller

        } catch (err) {
            console.error('CRITICAL: Atomic Save Failed', err);
            if (!overrideData) {
                App.ui.showToast('Error saving invoice. No data was changed.', 'error');
                alert('System Error: ' + err.message);
            } else {
                throw err;
            }
        }
    }

    function clearSalesForm() {
        document.getElementById('salesInvoiceForm').reset();
        document.getElementById('saleDate').value = getToday();
        document.getElementById('saleLineItems').innerHTML = '';
        document.getElementById('saleCustomerId').value = '';
        document.getElementById('saleInvoiceTax').value = '0';
        document.getElementById('saleSubtotal').textContent = '0';
        document.getElementById('saleTaxTotal').textContent = '0';
        document.getElementById('saleInvoiceTaxDisplay').textContent = '0';
        document.getElementById('saleGrandTotal').textContent = '0';
        document.getElementById('saleInvoiceIdEdit').value = '';
        // Add initial line item after clearing
        addSaleLine();
    }

    async function refreshSalesInvoiceList() {
        try {
            // Reset to page 1 when refreshing
            App.pagination.sales.currentPage = 1;
            await App.db.listInvoices('sales');
            App.invoiceEngine.renderInvoiceTable('sales');
        } catch (error) {
            console.error("Error refreshing sales invoices:", error);
        }
    }

    async function viewSalesInvoice(invId) {
        try {
            const inv = await App.db.getInvoice('sales', invId);
            if (!inv) {
                App.ui.showToast('Invoice not found', 'error');
                return;
            }
            await App.invoiceEngine.renderInvoiceModal(inv, 'sales');
        } catch (error) {
            console.error("Error viewing sales invoice:", error);
            App.ui.showToast("Error viewing sales invoice: " + error.message, 'error');
        }
    }

    async function editSalesInvoice(invId) {
        try {
            const inv = await App.db.getInvoice('sales', invId);
            if (!inv) {
                App.ui.showToast('Invoice not found', 'error');
                return;
            }
            const customerId = inv.partyId || '';
            const customerName = getPartyNameDisplay('sales', customerId, inv.partyNameSnapshot || 'Customer');
            document.getElementById('saleDate').value = inv.date;
            document.getElementById('saleCustomer').value = customerName;
            document.getElementById('saleCustomerId').value = customerId;
            document.getElementById('saleInvoiceTax').value = inv.invoice_tax || '0';
            document.getElementById('saleNotes').value = inv.notes || '';
            document.getElementById('saleLineItems').innerHTML = '';

            for (const line of inv.lines || []) {
                const sizeName = line.sizeId ? App.utils.resolveSizeName(line.sizeId) : '';
                await addSaleLine({
                    sizeName,
                    sizeId: line.sizeId || '',
                    unit: line.unit_type || 'KG',
                    qty: line.qty,
                    rate: line.rate_per_unit,
                    discount: line.discount_pct || 0,
                    tax: line.tax_per_unit,
                    total: line.line_grand_total
                });
            }
            document.getElementById('saleInvoiceIdEdit').value = invId;
            updateSalesTotals();
            switchSalesSubtab('sales-create', document.querySelector('#sales .subtab-btn'));
        } catch (error) {
            App.ui.reportIssue('Error editing sales invoice', error, 'error');
        }
    }

    async function deleteSalesInvoice(invId) {
        if (!App.hasPermission('deleteInvoices')) {
            App.ui.showToast('You do not have permission to delete invoices', 'error');
            return;
        }
        const inv = await App.db.getInvoice('sales', invId);
        if (!inv) {
            App.ui.showToast('Invoice not found', 'error');
            return;
        }
        const customerName = getPartyNameDisplay('sales', inv.partyId, inv.partyNameSnapshot || 'Customer');
        if (!confirm(`Delete invoice ${invId} for ${customerName}?`)) return;
        try {
            const atomicUpdates = {};
            // Gather stock updates
            for (const line of inv.lines || []) {
                if (line.sizeId) {
                    // Logic: Restore stock to Finished Goods
                    const sizeId = line.sizeId;
                    const path = `inventory/Finished Goods/${sizeId}`;

                    const restoreQty = parseFloat(line.qty) || 0;

                    // Use Atomic Increment for Restoration
                    atomicUpdates[path] = firebase.database.ServerValue.increment(restoreQty);
                }
            }

            // Delete Ledger Entries
            try {
                const ledgers = await fbGetAll('ledgerEntries');
                const entries = ledgers.filter(l => l.reference_id === invId && l.reference_type === 'SALE');
                for (const ent of entries) {
                    atomicUpdates[`ledgerEntries/${ent.id}`] = null;
                }
            } catch (err) {
                console.warn('Unable to find ledger entries for deletion batch', err);
            }

            // Delete Invoice
            atomicUpdates[`salesInvoices/${invId}`] = null;

            // Execute Atomic Batch
            await database.ref().update(atomicUpdates);
            recordActionLog('Sales Invoice Deleted', `Deleted sales invoice ${invId} for ${customerName}`, {
                entityType: 'salesInvoice',
                invoiceId: invId,
                partyId: inv.partyId,
                grandTotal: inv.invoice_grand_total
            });
            App.ui.showToast('Sales invoice deleted', 'success');
        } catch (err) {
            App.ui.reportIssue('Error deleting sales invoice', err, 'error');
        }
    }

    // ========== BULK ACTIONS (SALES) ==========

    function toggleSelectAllSalesInvoices() {
        const checkbox = document.getElementById('selectAllSalesInvoices');
        const isChecked = checkbox.checked;
        document.querySelectorAll('#salesInvoiceTable .rowCheckbox').forEach(cb => {
            cb.checked = isChecked;
        });
    }

    async function applyBulkActionSalesInvoices() {
        const action = document.getElementById('bulkActionSalesInvoices').value;
        if (!action) return alert('Please select an action.');

        const selectedIds = Array.from(document.querySelectorAll('#salesInvoiceTable .rowCheckbox:checked'))
            .map(cb => cb.dataset.id);

        if (selectedIds.length === 0) return alert('No invoices selected.');

        if (!confirm(`Are you sure you want to ${action} ${selectedIds.length} invoices?`)) return;

        try {
            if (action === 'delete') {
                let deletedCount = 0;
                for (const id of selectedIds) {
                    await App.db.deleteInvoice('sales', id);
                    deletedCount++;
                }
                App.ui.showToast(`Deleted ${deletedCount} invoices`, 'success');
                refreshSalesInvoiceList();
            } else if (action === 'edit') {
                if (selectedIds.length > 1) return alert('Can only edit one invoice at a time.');
                editSalesInvoice(selectedIds[0]);
            }
        } catch (err) {
            console.error('Bulk action failed', err);
            alert('Bulk action failed: ' + err.message);
        }
    }

    // Expose new functions
    window.toggleSelectAllSalesInvoices = toggleSelectAllSalesInvoices;
    window.applyBulkActionSalesInvoices = applyBulkActionSalesInvoices;

})();
