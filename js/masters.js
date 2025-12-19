
// ==========================================
// MASTERS MANAGEMENT (Customers, Suppliers, Screws, Wire)
// ==========================================

// ========== MASTERS SEARCH (Filters active masters table) ==========
function getActiveMastersPanel() {
    const byClass = document.querySelector('#masters .subtab-content.active');
    if (byClass) return byClass;

    const panels = Array.from(document.querySelectorAll('#masters .subtab-content'));
    return panels.find(p => p && p.offsetParent !== null) || null;
}

function getActiveMastersTable(panel) {
    if (!panel) return null;

    const panelId = panel.id || '';
    const tableIdByPanel = {
        'masters-customers': 'customersTable',
        'masters-suppliers': 'suppliersTable',
        'masters-sizes': 'sizesTable',
        'masters-wire-sizes': 'wireSizesTable',
        'masters-machines': 'machinesTable'
    };
    const tableId = tableIdByPanel[panelId];
    if (tableId) {
        const t = document.getElementById(tableId);
        if (t) return t;
    }

    return panel.querySelector('table');
}

function getMastersSearchQuery() {
    const q = (window.App && App.state && typeof App.state.mastersSearchQuery === 'string')
        ? App.state.mastersSearchQuery
        : (typeof window.__mastersSearchQuery === 'string' ? window.__mastersSearchQuery : '');
    return String(q || '').trim().toLowerCase();
}

window.handleMastersSearchInput = function (query) {
    const next = String(query || '');
    window.__mastersSearchQuery = next;
    if (window.App && App.state) App.state.mastersSearchQuery = next;
    if (window.applyMastersSearchFilter) window.applyMastersSearchFilter();
};

window.clearMastersSearch = function () {
    const input = document.getElementById('mastersSearchInput');
    if (input) input.value = '';
    if (window.handleMastersSearchInput) window.handleMastersSearchInput('');
};

window.applyMastersSearchFilter = function () {
    const activePanel = getActiveMastersPanel();
    if (!activePanel) return;

    const table = getActiveMastersTable(activePanel);
    if (!table) return;

    const query = getMastersSearchQuery();

    const rows = table.querySelectorAll('tbody tr');
    rows.forEach(row => {
        if (!query) {
            row.style.display = '';
            return;
        }
        const haystack = (row.textContent || '').toLowerCase();
        row.style.display = haystack.includes(query) ? '' : 'none';
    });
};

document.addEventListener('DOMContentLoaded', () => {
    const input = document.getElementById('mastersSearchInput');
    if (!input) return;

    input.addEventListener('input', (e) => {
        if (window.handleMastersSearchInput) window.handleMastersSearchInput(e.target.value);
    });
});

// ========== CUSTOMERS ==========
function openAddCustomerModal() {
    document.getElementById('customerId').value = '';
    document.getElementById('customerForm').reset();
    openModal('customerModal');
}

async function saveCustomer(e) {
    if (e) e.preventDefault();

    App.utils.clearValidation(document.getElementById('customerForm'));
    const name = (document.getElementById('customerName').value || '').trim();
    if (!name) {
        App.utils.markInvalid(document.getElementById('customerName'), 'Name required');
        App.ui.showToast('Customer name is required', 'error');
        return;
    }

    const id = document.getElementById('customerId').value || 'CUST_' + Date.now();

    // Use factory if available, else simple object
    const cust = ModelFactory ? ModelFactory.createEmptyParty('CUSTOMER') : { type: 'CUSTOMER' };
    cust.id = id;
    cust.id = id;
    cust.display_name = name;
    cust.name = name; // Schema requires 'name'
    // Add other fields if form has them

    try {
        console.log('Attempting to save customer:', cust);
        // App.db.saveMaster is not defined in core.js, using direct fbPut
        await fbPut('customers', id, cust);
        console.log('Customer save successful');

        const isNew = !document.getElementById('customerId').value;
        recordActionLog(isNew ? 'Customer Created' : 'Customer Updated', `${isNew ? 'Created' : 'Updated'} customer ${name}`, {
            entityType: 'customer',
            entityId: id,
            name
        });
        closeModal('customerModal');
        App.ui.showToast('Customer saved', 'success');
        refreshCustomersTable();
    } catch (err) {
        console.error('Error saving customer', err);
        App.ui.showToast(err.message || 'Unable to save customer', 'error');
        alert('Error saving customer: ' + err.message);
    }
}

async function refreshCustomersTable() {
    try {
        const custs = (App.state.customers && App.state.customers.length) ? App.state.customers : await fbGetAll('customers');
        updateCaches(custs, 'customers');
        const tbody = document.querySelector('#customersTable tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        const masterDisabled = App.hasPermission('manageMasters') ? '' : 'disabled aria-disabled="true"';
        custs.forEach(c => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td class="checkbox-column"><input type="checkbox" class="rowCheckbox" data-id="${c.id}"></td>
                <td>${c.display_name}</td>
                <td><div class="action-buttons"><button type="button" ${masterDisabled} onclick="editCustomer('${c.id}')" style="width:auto;padding:5px 10px;font-size:12px;">Edit</button><button type="button" class="danger" ${masterDisabled} onclick="deleteCustomer('${c.id}')" style="width:auto;padding:5px 10px;font-size:12px;">Delete</button></div></td>`;
            tbody.appendChild(row);
        });
        if (window.applyMastersSearchFilter) window.applyMastersSearchFilter();
    } catch (error) {
        App.ui.reportIssue('Error refreshing customers', error, 'error');
    }
}

async function editCustomer(id) {
    let cust = await fbGet('customers', id);

    // Lazy Restore
    if (!cust) {
        const localList = (App.state.customers && App.state.customers.length) ? App.state.customers : [];
        const localCust = localList.find(c => c.id === id);
        if (localCust) {
            console.log(`Lazy restoring customer ${id} to Firebase...`);
            try {
                await fbPut('customers', id, localCust);
                cust = localCust;
                App.ui.showToast('Customer restored to server', 'success');
            } catch (err) {
                console.error('Failed to lazy restore customer', err);
                App.ui.showToast('Failed to restore customer to server', 'error');
            }
        }
    }

    if (cust) {
        document.getElementById('customerId').value = id;
        document.getElementById('customerName').value = cust.display_name;
        openModal('customerModal');
    }
}

async function deleteCustomer(id) {
    if (!confirm('Delete customer?')) return;
    try {
        await fbDelete('customers', id);
        recordActionLog('Customer Deleted', `Deleted customer ${id}`, {
            entityType: 'customer',
            entityId: id
        });
        App.ui.showToast('Customer deleted', 'success');
        refreshCustomersTable();
    } catch (err) {
        console.error('Error deleting customer', err);
        App.ui.showToast(err.message || 'Unable to delete customer', 'error');
    }
}

// ========== SUPPLIERS ==========
function openAddSupplierModal() {
    document.getElementById('supplierId').value = '';
    document.getElementById('supplierForm').reset();
    openModal('supplierModal');
}

async function saveSupplier(e) {
    if (e) e.preventDefault();

    App.utils.clearValidation(document.getElementById('supplierForm'));
    const name = (document.getElementById('supplierName').value || '').trim();
    if (!name) {
        App.utils.markInvalid(document.getElementById('supplierName'), 'Name required');
        App.ui.showToast('Supplier name is required', 'error');
        return;
    }
    const id = document.getElementById('supplierId').value || 'SUPP_' + Date.now();

    const supp = ModelFactory ? ModelFactory.createEmptyParty('SUPPLIER') : { type: 'SUPPLIER' };
    supp.id = id;
    supp.supplier_name = name;
    supp.name = name; // Schema requires 'name'
    supp.display_name = name; // redundancy for unified party lookup

    try {
        console.log('Attempting to save supplier:', supp);
        // App.db.saveMaster is not defined in core.js, using direct fbPut
        await fbPut('suppliers', id, supp);
        console.log('Supplier save successful');

        const isNew = !document.getElementById('supplierId').value;
        recordActionLog(isNew ? 'Supplier Created' : 'Supplier Updated', `${isNew ? 'Created' : 'Updated'} supplier ${name}`, {
            entityType: 'supplier',
            entityId: id,
            name
        });
        closeModal('supplierModal');
        App.ui.showToast('Supplier saved', 'success');
        refreshSuppliersTable();
    } catch (err) {
        console.error('Error saving supplier', err);
        App.ui.reportIssue('Error saving supplier', err, 'error');
        alert('Error saving supplier: ' + err.message);
    }
}

async function refreshSuppliersTable() {
    try {
        const supps = (App.state.suppliers && App.state.suppliers.length) ? App.state.suppliers : await fbGetAll('suppliers');
        updateCaches(supps, 'suppliers');
        const tbody = document.querySelector('#suppliersTable tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        const masterDisabled = App.hasPermission('manageMasters') ? '' : 'disabled aria-disabled="true"';
        supps.forEach(s => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td class="checkbox-column"><input type="checkbox" class="rowCheckbox" data-id="${s.id}"></td>
                <td>${s.supplier_name}</td>
                <td><div class="action-buttons"><button type="button" ${masterDisabled} onclick="editSupplier('${s.id}')" style="width:auto;padding:5px 10px;font-size:12px;">Edit</button><button type="button" class="danger" ${masterDisabled} onclick="deleteSupplier('${s.id}')" style="width:auto;padding:5px 10px;font-size:12px;">Delete</button></div></td>`;
            tbody.appendChild(row);
        });
        if (window.applyMastersSearchFilter) window.applyMastersSearchFilter();
    } catch (error) {
        App.ui.reportIssue('Error refreshing suppliers', error, 'error');
    }
}

async function editSupplier(id) {
    let supp = await fbGet('suppliers', id);

    // Lazy Restore
    if (!supp) {
        const localList = (App.state.suppliers && App.state.suppliers.length) ? App.state.suppliers : [];
        const localSupp = localList.find(s => s.id === id);
        if (localSupp) {
            console.log(`Lazy restoring supplier ${id} to Firebase...`);
            try {
                await fbPut('suppliers', id, localSupp);
                supp = localSupp;
                App.ui.showToast('Supplier restored to server', 'success');
            } catch (err) {
                console.error('Failed to lazy restore supplier', err);
                App.ui.showToast('Failed to restore supplier to server', 'error');
            }
        }
    }

    if (supp) {
        document.getElementById('supplierId').value = id;
        document.getElementById('supplierName').value = supp.supplier_name;
        openModal('supplierModal');
    }
}

async function deleteSupplier(id) {
    if (!confirm('Delete supplier?')) return;
    try {
        await fbDelete('suppliers', id);
        recordActionLog('Supplier Deleted', `Deleted supplier ${id}`, {
            entityType: 'supplier',
            entityId: id
        });
        App.ui.showToast('Supplier deleted', 'success');
        refreshSuppliersTable();
    } catch (err) {
        console.error('Error deleting supplier', err);
        App.ui.showToast(err.message || 'Unable to delete supplier', 'error');
    }
}


// ========== SIZES (SCREWS & WIRE) ==========


async function populateWireDropdown() {
    const sel = document.getElementById('sizeWireTypeId');
    if (!sel) return;

    // Ensure we have sizes
    let list = (App.state.sizes && App.state.sizes.list) ? App.state.sizes.list : [];
    if (!list.length) list = await fbGetAll('sizes');

    const wires = list.filter(w => w && w.type === 'Wire');
    wires.sort((a, b) => (a.size_name || a.wire_name || a.label || '').localeCompare(b.size_name || b.wire_name || b.label || ''));

    sel.innerHTML = '<option value="">-- None --</option>';
    wires.forEach(w => {
        const opt = document.createElement('option');
        opt.value = w.id;
        opt.textContent = w.label; // e.g. "MS Wire (4mm)"
        sel.appendChild(opt);
    });
}

function openAddSizeModal() {
    // Default to Screw
    window.sizeModalContext = 'screw';
    document.getElementById('sizeId').value = '';
    document.getElementById('sizeForm').reset();

    // Toggle Fields Visibility
    toggleSizeModalFields('screw');

    // Populate dropdown
    populateWireDropdown();

    openModal('sizeModal');
}

function openAddWireSizeModal() {
    window.sizeModalContext = 'wire';
    document.getElementById('sizeId').value = '';
    document.getElementById('sizeForm').reset();

    const unitField = document.getElementById('sizeUnitType');
    if (unitField) unitField.value = 'KG';

    // Toggle Fields Visibility
    toggleSizeModalFields('wire');

    openModal('sizeModal');
}

function toggleSizeModalFields(context) {
    // This assumes CSS classes or IDs to hide/show specific inputs based on context
    // Ideally we add specific classes to the form groups in HTML

    const screwOnly = document.querySelectorAll('.screw-field');
    const wireOnly = document.querySelectorAll('.wire-field');

    if (context === 'wire') {
        screwOnly.forEach(el => el.style.display = 'none');
        wireOnly.forEach(el => el.style.display = 'block');
        const title = document.getElementById('sizeModalTitle');
        if (title) title.textContent = 'Add/Edit Wire';
    } else {
        screwOnly.forEach(el => el.style.display = 'block');
        wireOnly.forEach(el => el.style.display = 'none');
        const title = document.getElementById('sizeModalTitle');
        if (title) title.textContent = 'Add/Edit Screw';
    }
}

async function editWireSize(id) {
    window.sizeModalContext = 'wire';
    await editSize(id);
}

async function saveSize(e) {
    if (e) e.preventDefault();
    App.utils.clearValidation(document.getElementById('sizeForm'));

    const context = window.sizeModalContext || 'screw';
    const isWire = (context === 'wire');
    const normalizeLabel = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const isActiveUnmerged = (s) => {
        if (!s) return false;
        if (s.isActive === false) return false;
        if (String(s.mergedInto || '').trim()) return false;
        return true;
    };
    const isWireRecord = (s) => {
        if (!s) return false;
        const type = String(s.type || '').toLowerCase();
        const id = String(s.id || '').trim();
        return type === 'wire' || id.startsWith('WR_') || !!s.wire_name;
    };

    const id = document.getElementById('sizeId').value || (isWire ? 'WR_' : 'SZ_') + Date.now();
    const priceKg = parseFloat(document.getElementById('sizePriceKG').value) || 0;
    const pricePkt = parseFloat(document.getElementById('sizePricePKT').value) || 0;
    let name, size, code, desc;

    let sz;

    if (isWire) {
        // WIRE Handling
        name = (document.getElementById('wireName').value || '').trim(); // New Field
        size = (document.getElementById('wireSize').value || '').trim(); // New Field
        if (!name) {
            App.utils.markInvalid(document.getElementById('wireName'), 'Name required');
            return;
        }

        // DUPLICATE CHECK (Wire)
        const normalizedName = normalizeLabel(name);
        const existingWire = (App.state.sizes && Array.isArray(App.state.sizes.list))
            ? App.state.sizes.list.find(s => isActiveUnmerged(s) && isWireRecord(s) && normalizeLabel(s.wire_name || s.size_name) === normalizedName && String(s.id) !== String(id))
            : null;
        if (existingWire) {
            alert(`❌ Duplicate Wire Name!\n\nA wire with the name "${name}" already exists.\nPlease edit the existing one instead.`);
            return;
        }

        sz = ModelFactory.createEmptyWire();
        sz.id = id;
        sz.wire_name = name;
        sz.wire_size = size;
        sz.price_per_kg = priceKg;
        sz.default_unit_type = 'KG';
        sz.size_name = name; // Standardize on size_name

    } else {
        // SCREW Handling
        name = (document.getElementById('sizeName').value || '').trim();
        code = (document.getElementById('sizeCode').value || '').trim();
        desc = document.getElementById('sizeDesc').value || '';

        if (!name || !code) {
            if (!code) App.utils.markInvalid(document.getElementById('sizeCode'), 'Code required');
            if (!name) App.utils.markInvalid(document.getElementById('sizeName'), 'Name required');
            App.ui.showToast('Size code and name are required', 'error');
            return;
        }

        // DUPLICATE CHECK
        const normalizedName = normalizeLabel(name);
        const existing = (App.state.sizes && Array.isArray(App.state.sizes.list))
            ? App.state.sizes.list.find(s => isActiveUnmerged(s) && !isWireRecord(s) && normalizeLabel(s.size_name) === normalizedName && String(s.id) !== String(id))
            : null;

        if (existing) {
            alert(`❌ Duplicate Size Name!\n\nA size with the name "${name}" already exists (Code: ${existing.code}).\nPlease use a different name or edit the existing one.`);
            return;
        }

        sz = ModelFactory.createEmptyScrew();
        sz.id = id;
        sz.code = code;
        sz.size_name = name;
        sz.description = desc;
        sz.price_per_kg = priceKg;
        sz.price_per_pkt = pricePkt;
        sz.default_unit_type = document.getElementById('sizeUnitType').value || 'PKT';
        sz.type = document.getElementById('sizeType').value || 'Screw';
        sz.weight_per_piece = parseFloat(document.getElementById('sizeWeightPerPiece').value) || 0;
        sz.pieces_per_pkt = parseFloat(document.getElementById('sizePiecesPerPkt').value) || 0;
    }

    try {
        console.log('Attempting to save size:', sz);
        // App.db.saveMaster is not defined in core.js, using direct fbPut
        await fbPut('sizes', id, sz);
        console.log('Size save successful');

        const isNew = !document.getElementById('sizeId').value;
        recordActionLog(isNew ? 'Size Created' : 'Size Updated', `${isNew ? 'Created' : 'Updated'} ${context} ${sz.size_name || sz.wire_name}`, {
            entityType: isWire ? 'wire' : 'size',
            entityId: id,
            payload: sz
        });

        window.sizeModalContext = null;
        closeModal('sizeModal');
        document.getElementById('sizeForm').reset();
        App.ui.showToast(`${isWire ? 'Wire' : 'Screw'} saved`, 'success');

        // Refresh appropriate table
        if (isWire) refreshWireSizesTable();
        else refreshSizesTable();

    } catch (err) {
        console.error('Error saving size', err);
        App.ui.showToast(err.message || 'Unable to save size', 'error');
        alert('Error saving size: ' + err.message);
    }
}

async function refreshSizesTable() {
    try {
        const rawSizes = (App.state.sizes && Array.isArray(App.state.sizes.list) && App.state.sizes.list.length > 0)
            ? App.state.sizes.list
            : await fbGetAll('sizes');

        // Only filter out items that are explicitly Wire type, and hide merged/inactive sizes
        const list = rawSizes.filter(s => s && s.type !== 'Wire' && s.isActive !== false);

        // Sort by label
        list.sort((a, b) => (a.size_name || a.label || '').localeCompare(b.size_name || b.label || ''));

        const tbody = document.querySelector('#sizesTable tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        const masterDisabled = App.hasPermission('manageMasters') ? '' : 'disabled aria-disabled="true"';

        list.forEach(s => {
            const row = document.createElement('tr');
            row.innerHTML = `
        <td class="checkbox-column"><input type="checkbox" class="rowCheckbox" data-id="${s.id}"></td>
        <td>${s.code || ''}</td>
        <td>${s.size_name || s.label || ''}</td>
        <td>${s.description || ''}</td>
        <td>${s.default_unit_type || '-'}</td>
        <td>${s.type || '-'}</td>
        <td>₹${(s.price_per_kg || 0).toFixed(2)}</td>
        <td>₹${(s.price_per_pkt || 0).toFixed(2)}</td>
        <td>${s.weight_per_piece || '-'}</td>
        <td>${s.pieces_per_pkt || '-'}</td>
        <td><div class="action-buttons"><button type="button" ${masterDisabled} onclick="editSize('${s.id}')" style="width:auto;padding:5px 10px;font-size:12px;">Edit</button><button type="button" class="danger" ${masterDisabled} onclick="deleteSize('${s.id}')" style="width:auto;padding:5px 10px;font-size:12px;">Delete</button></div></td>`;
            tbody.appendChild(row);
        });
        updateSizeOptionsDatalist();
        if (window.applyMastersSearchFilter) window.applyMastersSearchFilter();
    } catch (error) {
        App.ui.reportIssue('Error refreshing sizes', error, 'error');
    }
}

async function refreshWireSizesTable() {
    try {
        const rawSizes = (App.state.sizes && Array.isArray(App.state.sizes.list) && App.state.sizes.list.length > 0)
            ? App.state.sizes.list
            : await fbGetAll('sizes');

        // Filter ONLY Wires, and hide merged/inactive sizes
        const list = rawSizes.filter(s => s && s.type === 'Wire' && s.isActive !== false);

        list.sort((a, b) => (a.label || '').localeCompare(b.label || ''));

        const tbody = document.querySelector('#wireSizesTable tbody');
        if (!tbody) return;

        tbody.innerHTML = '';
        const masterDisabled = App.hasPermission('manageMasters') ? '' : 'disabled aria-disabled="true"';

        list.forEach(s => {
            const row = document.createElement('tr');
            row.innerHTML = `
        <td class="checkbox-column">
            <input type="checkbox" class="rowCheckbox wireSizeCheckbox" data-id="${s.id}">
        </td>
        <td>${s.size_name || s.wire_name || s.label || ''}</td>
        <td>${s.wire_size || ''}</td>
        <td>₹${(s.price_per_kg || 0).toFixed(2)}</td>
        <td>
            <div class="action-buttons">
                <button type="button" ${masterDisabled}
                        onclick="editWireSize('${s.id}')"
                        style="width:auto;padding:5px 10px;font-size:12px;">Edit</button>
                <button type="button" class="danger" ${masterDisabled}
                        onclick="deleteSize('${s.id}')"
                        style="width:auto;padding:5px 10px;font-size:12px;">Delete</button>
            </div>
        </td>
    `;
            tbody.appendChild(row);
        });
        if (window.applyMastersSearchFilter) window.applyMastersSearchFilter();
    } catch (error) {
        App.ui.reportIssue('Error refreshing wire sizes', error, 'error');
    }
}

async function editSize(id) {
    console.log(`[editSize] Clicked for ID: ${id}`);
    try {
        let sz = null;
        try {
            sz = await fbGet('sizes', id);
            console.log(`[editSize] Fetched from FB:`, sz);
        } catch (e) {
            console.warn(`[editSize] fbGet failed`, e);
        }

        // Fallback to local state if FB returns null or fails
        if (!sz) {
            console.log(`[editSize] Not found in FB, checking local state...`);
            const localList = (App.state.sizes && App.state.sizes.list) ? App.state.sizes.list : [];
            sz = localList.find(s => s.id === id);
        }

        if (!sz) {
            console.error(`[editSize] Size ${id} NOT FOUND anywhere.`);
            alert(`Error: Size Data not found for ID: ${id}`);
            return;
        }

        console.log(`[editSize] Opening Modal for:`, sz);

        // No normalization needed - Raw Data Mode

        document.getElementById('sizeId').value = id;
        await populateWireDropdown();

        const isWire = (sz.type === 'Wire');
        window.sizeModalContext = isWire ? 'wire' : 'screw';
        toggleSizeModalFields(window.sizeModalContext);
        // Populate dropdown so it can be set
        await populateWireDropdown();

        if (isWire) {
            document.getElementById('wireName').value = sz.wire_name || sz.size_name || '';
            document.getElementById('wireSize').value = sz.wire_size || sz.code || '';
            document.getElementById('sizePriceKG').value = sz.price_per_kg || '';
        } else {
            document.getElementById('sizeCode').value = sz.code || '';
            document.getElementById('sizeName').value = sz.size_name || '';
            document.getElementById('sizeUnitType').value = sz.default_unit_type || 'KG';
            document.getElementById('sizeDesc').value = sz.description || '';
            document.getElementById('sizeType').value = sz.type || 'Screw';
            document.getElementById('sizePriceKG').value = sz.price_per_kg || '';
            document.getElementById('sizePricePKT').value = sz.price_per_pkt || '';
            document.getElementById('sizeWeightPerPiece').value = sz.weight_per_piece || '';
            document.getElementById('sizePiecesPerPkt').value = sz.pieces_per_pkt || '';
            const wireTypeEl = document.getElementById('sizeWireTypeId');
            if (wireTypeEl) wireTypeEl.value = sz.wire_type_id || '';
        }

        openModal('sizeModal');

    } catch (err) {
        console.error('[editSize] Critical Error:', err);
        alert('Critical Error opening Edit Modal: ' + err.message);
    }
}

async function deleteSize(id) {
    if (!confirm('Delete this size?')) return;
    try {
        await fbDelete('sizes', id);
        recordActionLog('Size Deleted', `Deleted size ${id}`, {
            entityType: 'size',
            entityId: id
        });
        App.ui.showToast('Size deleted', 'success');
        refreshSizesTable();
        refreshWireSizesTable();
    } catch (err) {
        console.error('Error deleting size', err);
        App.ui.showToast(err.message || 'Unable to delete size', 'error');
    }
}

// ========== BULK ACTIONS ==========
function toggleSelectAll(type) {
    const selectAllCheckbox = document.getElementById(`selectAll${type.charAt(0).toUpperCase() + type.slice(1)}`);
    const checkboxes = document.querySelectorAll(`#${type}Table .rowCheckbox`);

    checkboxes.forEach(checkbox => {
        checkbox.checked = selectAllCheckbox.checked;
    });
}

function applyBulkAction(type) {
    const selectElement = document.getElementById(`bulkAction${type.charAt(0).toUpperCase() + type.slice(1)}`);
    const action = selectElement.value;

    if (!action) {
        alert('Please select a bulk action');
        return;
    }

    const checkboxes = document.querySelectorAll(`#${type}Table .rowCheckbox:checked`);

    if (checkboxes.length === 0) {
        alert('Please select at least one item');
        return;
    }

    const selectedIds = Array.from(checkboxes).map(checkbox => checkbox.dataset.id);

    if (action === 'edit') {
        if (selectedIds.length > 1) {
            alert('Please select only one item to edit');
            return;
        }

        // Edit the first selected item
        if (type === 'customers') {
            editCustomer(selectedIds[0]);
        } else if (type === 'suppliers') {
            editSupplier(selectedIds[0]);
        } else if (type === 'sizes') {
            editSize(selectedIds[0]);
        } else if (type === 'wireSizes') {
            editWireSize(selectedIds[0]);
        }
    } else if (action === 'delete') {
        if (!confirm(`Are you sure you want to delete ${selectedIds.length} selected items?`)) {
            return;
        }

        // Delete all selected items
        selectedIds.forEach(id => {
            if (type === 'customers') {
                deleteCustomer(id);
            } else if (type === 'suppliers') {
                deleteSupplier(id);
            } else if (type === 'sizes') {
                deleteSize(id);
            } else if (type === 'wireSizes') {
                deleteSize(id);
            }
        });

        // Reset the bulk action dropdown
        selectElement.value = '';

        // Uncheck select all checkbox
        document.getElementById(`selectAll${type.charAt(0).toUpperCase() + type.slice(1)}`).checked = false;
    }
}

// ==========================================
// UTILITY: Merge Duplicate Sizes
// ==========================================
async function mergeDuplicateSizes() {
    if (!App.state.sizes || !App.state.sizes.list) {
        alert("Size data not loaded yet.");
        return;
    }

    const sizes = App.state.sizes.list;
    const groups = {};

    // 1. Group by Normalized Name
    sizes.forEach(s => {
        const name = (s.size_name || '').trim().toLowerCase();
        if (!name) return;
        if (!groups[name]) groups[name] = [];
        groups[name].push(s);
    });

    // 2. Filter for duplicates
    const duplicateGroups = Object.values(groups).filter(g => g.length > 1);

    if (duplicateGroups.length === 0) {
        alert("✅ No duplicate sizes found!");
        return;
    }

    if (!confirm(`⚠️ Found ${duplicateGroups.length} groups of duplicate sizes.\n\nThis tool will:\n1. Keep the first size in each group as the 'Master'.\n2. Move all inventory from duplicates to the Master.\n3. Update machines using duplicate sizes.\n4. PERMANENTLY DELETE the duplicate records.\n\nAre you sure you want to proceed?`)) {
        return;
    }

    const atomicUpdates = {};
    let movedInventoryCount = 0;
    let updatedMachinesCount = 0;
    let deletedSizesCount = 0;

    // 3. Process each group
    duplicateGroups.forEach(group => {
        const winner = group[0];
        const losers = group.slice(1);

        console.log(`Merging into Master: ${winner.size_name} (${winner.id})`);

        losers.forEach(loser => {
            console.log(`  - Processing Loser: ${loser.id}`);

            // A. Move Inventory
            if (App.state.inventory) {
                Object.keys(App.state.inventory).forEach(stage => {
                    const stageInventory = App.state.inventory[stage];
                    if (stageInventory && stageInventory[loser.id]) {
                        const loserVal = stageInventory[loser.id];
                        const loserQty = (typeof loserVal === 'object') ? loserVal.qty : parseFloat(loserVal);

                        if (loserQty > 0) {
                            if (stage === 'Plating') {
                                atomicUpdates[`inventory/${stage}/${winner.id}/qty`] = firebase.database.ServerValue.increment(loserQty);
                            } else {
                                atomicUpdates[`inventory/${stage}/${winner.id}`] = firebase.database.ServerValue.increment(loserQty);
                            }
                            movedInventoryCount++;
                        }
                        atomicUpdates[`inventory/${stage}/${loser.id}`] = null;
                    }
                });
            }

            // B. Update Machines
            if (App.state.machines) {
                Object.values(App.state.machines).forEach(machine => {
                    if (machine.currentSize === loser.id) {
                        atomicUpdates[`machines/${machine.id}/currentSize`] = winner.id;
                        updatedMachinesCount++;
                    }
                    if (machine.pendingSize === loser.id) {
                        atomicUpdates[`machines/${machine.id}/pendingSize`] = null;
                    }
                });
            }

            // C. Delete the loser record
            atomicUpdates[`sizes/${loser.id}`] = null;
            deletedSizesCount++;
        });
    });

    // 4. Execute Atomic Update
    try {
        await firebase.database().ref().update(atomicUpdates);
        alert(`✅ Cleanup Complete!\n\nMerged inventory from ${movedInventoryCount} buckets.\nUpdated ${updatedMachinesCount} machines.\nDeleted ${deletedSizesCount} duplicate size records.\n\nRefreshing...`);
        // Refresh local cache
        if (typeof loadMasters === 'function') loadMasters();
    } catch (err) {
        console.error("Cleanup failed", err);
        alert("Cleanup failed: " + err.message);
    }
}



// Expose to window
window.mergeDuplicateSizes = mergeDuplicateSizes;
