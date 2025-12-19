/**
 * REAL-TIME DATA SYNCHRONIZATION
 * Handles live updates from Firebase for core data structures.
 */

window.setupRealtimeListeners = function () {
    console.log('[Realtime] Initializing setupRealtimeListeners...');

    if (!firebase || !database) {
        console.error('[Realtime] Firebase not initialized');
        return;
    }

    // ============================================
    // 1. QUOTES & PENDING ORDERS (Fix for Real-time Sync)
    // ============================================
    const quotesRef = database.ref('quotes');
    quotesRef.off();
    quotesRef.on('value', (snapshot) => {
        const val = snapshot.val();
        const list = [];
        if (val) {
            Object.keys(val).forEach(key => {
                const item = val[key];
                item.id = item.id || key;
                list.push(item);
            });
        }

        // Update Central State
        if (window.App && App.state) {
            App.state.quotes = list;
        }

        // Push to Quotes.js cache (Private Scope Access) - The Key Fix
        if (typeof window.updateQuotesCache === 'function') {
            window.updateQuotesCache(list);
        } else {
            // Fallback for UI if quote.js isn't ready or listening
            if (typeof renderQuotesTable === 'function') {
                renderQuotesTable(list);
                if (typeof renderPendingOrders === 'function') renderPendingOrders();
            }
        }
    });

    // ============================================
    // 2. INVENTORY & STOCK
    // ============================================
    const inventoryRef = database.ref('inventory');
    inventoryRef.off();
    inventoryRef.on('value', (snapshot) => {
        const val = snapshot.val() || {};
        if (window.App && App.state) App.state.inventory = val;

        // Trigger UI Refresh
        if (typeof renderInventoryTab === 'function') {
            renderInventoryTab._waitingForListener = false;
            // Force update if inventory tab is active
            const invTab = document.getElementById('inventory');
            if (invTab && invTab.classList.contains('active')) renderInventoryTab();
        }
        if (typeof renderInventoryStockTable === 'function') renderInventoryStockTable();
        if (typeof renderFinishedGoodsList === 'function') renderFinishedGoodsList();

        // Refresh dependent dropdowns
        if (typeof updateQuoteSizeOptions === 'function') {
            const quoteTab = document.getElementById('quotes');
            if (quoteTab && quoteTab.classList.contains('active')) updateQuoteSizeOptions();
        }
    });

    // ============================================
    // 3. PACKING & REMARKS
    // ============================================
    // Packing-only Finished Goods
    database.ref('packingOnlyFinishedGoods').off();
    database.ref('packingOnlyFinishedGoods').on('value', (snapshot) => {
        const val = snapshot.val() || {};
        if (window.App && App.state) App.state.packingOnlyFinishedGoods = val;
        if (typeof renderPackingOnlyFinishedGoodsList === 'function') renderPackingOnlyFinishedGoodsList();
    });

    // Packing Remarks
    database.ref('packingRemarks').off();
    database.ref('packingRemarks').on('value', (snapshot) => {
        const remarks = snapshot.val() || {};
        if (window.App && App.state) {
            if (!App.state.packingRemarks) App.state.packingRemarks = {};
            App.state.packingRemarks = remarks;
        }
        if (typeof renderFinishedGoodsList === 'function') renderFinishedGoodsList();
    });

    // ============================================
    // 4. INVOICES (Sales & Purchase)
    // ============================================
    // Sales
    database.ref('salesInvoices').limitToLast(500).on('value', (snapshot) => {
        const list = [];
        const seen = new Set();
        snapshot.forEach(child => {
            // Assume normalizeInvoice is globally available or handle raw
            const val = child.val();
            if (typeof normalizeInvoice === 'function') {
                const norm = normalizeInvoice(val, 'sales', child.key);
                if (norm && !seen.has(norm.invoice_id)) {
                    seen.add(norm.invoice_id);
                    list.push(norm);
                }
            } else {
                val.id = child.key;
                list.push(val);
            }
        });
        if (typeof setInvoicesInState === 'function') setInvoicesInState('sales', list);
        if (typeof debouncedRefreshSalesInvoiceList === 'function') debouncedRefreshSalesInvoiceList();
    });

    // Purchase
    database.ref('purchaseInvoices').limitToLast(500).on('value', (snapshot) => {
        const list = [];
        const seen = new Set();
        snapshot.forEach(child => {
            const val = child.val();
            if (typeof normalizeInvoice === 'function') {
                const norm = normalizeInvoice(val, 'purchase', child.key);
                if (norm && !seen.has(norm.purchase_id)) {
                    seen.add(norm.purchase_id);
                    list.push(norm);
                }
            } else {
                val.id = child.key;
                list.push(val);
            }
        });
        if (typeof setInvoicesInState === 'function') setInvoicesInState('purchase', list);
        if (typeof debouncedRefreshPurchaseInvoiceList === 'function') debouncedRefreshPurchaseInvoiceList();
    });

    // ============================================
    // 5. MASTERS (Sizes, Customers, Suppliers)
    // ============================================
    // Sizes
    database.ref('sizes').on('value', (snap) => {
        const list = [];
        snap.forEach(c => { let d = c.val(); d.id = d.id || c.key; list.push(d); });

        if (typeof updateSizeCaches === 'function') updateSizeCaches(list);
        if (typeof debouncedRefreshSizesTable === 'function') debouncedRefreshSizesTable();
        if (typeof debouncedRefreshWireSizesTable === 'function') debouncedRefreshWireSizesTable();

        // Re-render any UI that depends on size labels (prevents showing raw size IDs after refresh)
        if (typeof renderPendingOrders === 'function') renderPendingOrders();
        if (typeof renderFinishedGoodsList === 'function') renderFinishedGoodsList();
        if (typeof renderPackingOnlyFinishedGoodsList === 'function') renderPackingOnlyFinishedGoodsList();
        if (typeof renderInventoryStockTable === 'function') renderInventoryStockTable();
    });

    // Customers
    database.ref('customers').on('value', (snap) => {
        const list = [];
        snap.forEach(c => { let d = c.val(); d.id = d.id || c.key; list.push(d); });

        if (typeof updateCaches === 'function') updateCaches(list, 'customers');
        if (typeof debouncedRefreshCustomersTable === 'function') debouncedRefreshCustomersTable();

        // Ensure pending orders shows customer names (not IDs)
        if (typeof renderPendingOrders === 'function') renderPendingOrders();
    });

    // Suppliers
    database.ref('suppliers').on('value', (snap) => {
        const list = [];
        snap.forEach(c => { let d = c.val(); d.id = d.id || c.key; list.push(d); });

        if (typeof updateCaches === 'function') updateCaches(list, 'suppliers');
        if (typeof debouncedRefreshSuppliersTable === 'function') debouncedRefreshSuppliersTable();
    });

    // ============================================
    // 6. MACHINES & PRODUCTION
    // ============================================
    database.ref('machines').on('value', (snapshot) => {
        const machines = [];
        snapshot.forEach(child => {
            const val = child.val() || {};
            val.id = val.id || child.key;
            machines.push(val);
        });

        if (window.App && App.state) App.state.machines = machines;

        if (typeof renderMachinesTable === 'function') renderMachinesTable();
        if (typeof renderProductionEntryTab === 'function') renderProductionEntryTab();
        if (typeof renderProductionNewTab === 'function') renderProductionNewTab();
        if (typeof renderDashboardTab === 'function') renderDashboardTab();
    });

    database.ref('sizeChangeRequests').on('value', (snapshot) => {
        const val = snapshot.val();
        const list = Array.isArray(val) ? val : (val && typeof val === 'object' ? Object.values(val) : []);
        if (window.App && App.state) App.state.sizeChangeRequests = list;
        if (typeof renderSizeChangeRequests === 'function') renderSizeChangeRequests();
    });

    if (database.ref('activityLogs')) {
        database.ref('activityLogs').limitToLast(300).on('value', () => {
            if (typeof debouncedRefreshLogsTable === 'function') debouncedRefreshLogsTable();
        });
    }

    // ============================================
    // 7. USERS & ROLES
    // ============================================
    database.ref('users').on('value', (snapshot) => {
        const users = [];
        snapshot.forEach(child => {
            users.push({ id: child.key, ...child.val() });
        });
        if (window.App && App.auth) {
            App.auth.users = users;
            const usersTab = document.getElementById('users');
            if (usersTab && usersTab.classList.contains('active')) {
                if (typeof renderUsersList === 'function') renderUsersList();
            }
        }
    });

    database.ref('roles').on('value', (snapshot) => {
        const roles = {};
        snapshot.forEach(child => {
            roles[child.key] = child.val();
        });
        if (window.App && App.auth) {
            App.auth.rolesById = roles;
            const usersTab = document.getElementById('users');
            if (usersTab && usersTab.classList.contains('active')) {
                if (typeof renderRolesList === 'function') renderRolesList();
            }
        }
    });

    // One-time cleanup
    database.ref('appState').remove().catch(err => { });
};
