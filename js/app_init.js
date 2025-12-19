/**
 * APP INITIALIZATION & EVENT LISTENERS
 * Attaches global event listeners and handles initial setup.
 */

document.addEventListener('DOMContentLoaded', function () {
    // Immediate check for performance mode to prevent flash
    if (localStorage.getItem('performanceMode') === 'true') {
        document.body.classList.add('performance-mode');
    }
    // Mobile menu
    // Mobile menu (Self-healing attachment)
    const mobileMenuToggle = document.getElementById('mobileMenuToggle');
    if (mobileMenuToggle) {
        // Remove old listener to prevent duplicates if re-run
        mobileMenuToggle.removeEventListener('click', toggleMobileMenu);
        mobileMenuToggle.addEventListener('click', toggleMobileMenu);
    }

    const mobileOverlay = document.getElementById('mobileOverlay');
    if (mobileOverlay) {
        mobileOverlay.removeEventListener('click', closeMobileMenu);
        mobileOverlay.addEventListener('click', closeMobileMenu);
    }

    // Wire main navigation now that DOM exists
    wireMainTabs();
    wireUserTabs();
    wireAuthButtons();

    // Performance Toggle Logic
    setupPerformanceToggle();

    // Login button logic moved
    // const loginBtn = document.querySelector('.login-btn');
    // if (loginBtn) loginBtn.addEventListener('click', handleLogin);

    // Global Dropdown Closer
    document.addEventListener('click', function (e) {
        // Close all custom dropdowns if clicking outside
        if (!e.target.closest('.custom-dropdown')) {
            document.querySelectorAll('.custom-select-options').forEach(el => el.style.display = 'none');
            document.querySelectorAll('.custom-select-trigger').forEach(el => el.classList.remove('active'));
        }

        // Handle dropdown option selection
        if (e.target.classList.contains('custom-option')) {
            const dropdown = e.target.closest('.custom-dropdown');
            const options = dropdown.querySelector('.custom-select-options');
            const trigger = dropdown.querySelector('.custom-select-trigger');
            options.style.display = 'none';
            trigger.classList.remove('active');
        }
    });

    // Wire global dropdown toggles (delegated)
    document.addEventListener('click', function (e) {
        const trigger = e.target.closest('.custom-select-trigger');
        if (trigger) {
            const dropdown = trigger.closest('.custom-dropdown');
            const options = dropdown.querySelector('.custom-select-options');

            // Close others
            document.querySelectorAll('.custom-select-options').forEach(el => {
                if (el !== options) el.style.display = 'none';
            });
            document.querySelectorAll('.custom-select-trigger').forEach(el => {
                if (el !== trigger) el.classList.remove('active');
            });

            // Toggle current
            if (options.style.display === 'block') {
                options.style.display = 'none';
                trigger.classList.remove('active');
            } else {
                options.style.display = 'block';
                trigger.classList.add('active');
            }
        }
    });
});

function setupPerformanceToggle() {
    console.log('[setupPerformanceToggle] Initializing...');
    const perfToggleBtn = document.getElementById('perfToggle');
    if (!perfToggleBtn) {
        console.warn('[setupPerformanceToggle] Button not found');
        return;
    }

    // Remove existing listener to prevent duplicates (if called multiple times)
    const newBtn = perfToggleBtn.cloneNode(true);
    perfToggleBtn.parentNode.replaceChild(newBtn, perfToggleBtn);

    // Load saved preference
    const isPerfMode = localStorage.getItem('performanceMode') === 'true';
    if (isPerfMode) {
        document.body.classList.add('performance-mode');
        newBtn.classList.add('active');
    }

    newBtn.addEventListener('click', function (e) {
        e.preventDefault();
        console.log('[PerformanceToggle] Clicked');
        const wasPerfMode = document.body.classList.contains('performance-mode');

        if (wasPerfMode) {
            document.body.classList.remove('performance-mode');
            localStorage.setItem('performanceMode', 'false');
            newBtn.classList.remove('active');
            if (window.App && App.ui && App.ui.showToast) {
                App.ui.showToast('Performance Mode Disabled', 'info');
            }
        } else {
            document.body.classList.add('performance-mode');
            localStorage.setItem('performanceMode', 'true');
            newBtn.classList.add('active');
            if (window.App && App.ui && App.ui.showToast) {
                App.ui.showToast('Performance Mode Enabled', 'success');
            }
        }
    });
    console.log('[setupPerformanceToggle] Listener attached');
}
// const loginBtn = document.querySelector('.login-btn');
// if (loginBtn) loginBtn.addEventListener('click', handleLogin);

function wireMainTabs() {
    document.querySelectorAll('[data-tab-id]').forEach(btn => {
        btn.addEventListener('click', function (e) {
            const tabId = this.getAttribute('data-tab-id');
            switchMainTab(tabId, this);

            // Special case for size-control tab
            if (tabId === 'size-control') {
                if (typeof renderMachinesTable === 'function') {
                    renderMachinesTable();
                }
            }
        });
    });

    const logoutBtn = document.querySelector('.tab-button[style*="margin-top: 20px"]');
    if (logoutBtn) logoutBtn.addEventListener('click', function () { App.auth.logout(); });
}

function wireUserTabs() {
    document.querySelectorAll('#users .subtab-btn').forEach(btn => {
        btn.addEventListener('click', function () {
            const label = this.textContent.toLowerCase();
            const subId = label.includes('role') ? 'users-roles' : 'users-list';
            switchUsersSubtab(subId, this);
            if (subId === 'users-list' && typeof renderUsersTab === 'function') {
                renderUsersTab();
            } else if (subId === 'users-roles' && typeof renderRolesTab === 'function') {
                renderRolesTab();
            }
        });
    });
}

function wireAuthButtons() {
    const saveRoleBtn = document.getElementById('saveRoleBtn');
    if (saveRoleBtn) saveRoleBtn.addEventListener('click', saveRole);

    const deleteRoleBtn = document.getElementById('deleteRoleBtn');
    if (deleteRoleBtn) deleteRoleBtn.addEventListener('click', deleteRole);

    const saveUserBtn = document.getElementById('saveUserBtn');
    if (saveUserBtn) {
        saveUserBtn.onclick = null; // remove inline if any
        saveUserBtn.addEventListener('click', (e) => {
            e.preventDefault();
            saveUser();
        });
    }

    const cancelUserBtn = document.getElementById('cancelUserBtn');
    if (cancelUserBtn) {
        cancelUserBtn.onclick = null;
        cancelUserBtn.addEventListener('click', (e) => {
            e.preventDefault();
            clearUserForm();
        });
    }
}

// ========== CORE APP INITIALIZATION ==========

window.fetchCoreDataSnapshot = async function () {
    try {
        // OPTIMIZATION: Only fetch masters to unblock startup. 
        // Invoices are handled by realtime listeners or lazy loaded.
        const [customers, suppliers, sizes] = await Promise.all([
            fbGetAll('customers').catch(() => []),
            fbGetAll('suppliers').catch(() => []),
            fbGetAll('sizes').catch(() => [])
        ]);

        updateCaches(customers, 'customers');
        updateCaches(suppliers, 'suppliers');
        updateCaches(sizes, 'sizes');

        if (window.App && App.state) {
            updatePartyCaches(customers, suppliers);
            updateSizeCaches(sizes);
        }

        debouncedRefreshCustomersTable();
        debouncedRefreshSuppliersTable();
        debouncedRefreshSizesTable();
        debouncedRefreshWireSizesTable();

        // UI will update when realtime listeners fire
        debouncedRefreshSalesInvoiceList();
        debouncedRefreshPurchaseInvoiceList();
    } catch (err) {
        if (window.App && App.ui && App.ui.reportIssue) {
            App.ui.reportIssue('Core data snapshot fetch failed', err, 'error');
        } else {
            console.error('Core data snapshot fetch failed', err);
        }
    }
}

window.initApp = async function () {
    try {
        console.info('[initApp] start');
        if (typeof checkConnection === 'function') checkConnection();
        if (typeof setupRealtimeListeners === 'function') setupRealtimeListeners();
        if (typeof fetchCoreDataSnapshot === 'function') await fetchCoreDataSnapshot();

        // Start automated backup system (check if App.backups exists)
        if (window.App && App.backups && typeof App.backups.startAutoBackup === 'function') {
            App.backups.startAutoBackup();
        }

        // Set default dates
        const today = getToday();
        const firstDay = getFirstDayOfMonth ? getFirstDayOfMonth() : today;
        const setDate = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };

        setDate('saleDate', today);
        setDate('purchaseDate', today);
        setDate('manualAdjDate', today);
        setDate('quoteDate', today);

        // Report Ranges
        ['reportPL', 'reportPLTax', 'reportGST', 'reportSize', 'reportSizePurchase', 'reportCust', 'reportElaborate', 'reportMasters', 'reportBI'].forEach(prefix => {
            setDate(prefix + 'FromDate', firstDay);
            setDate(prefix + 'ToDate', today);
        });
        // Common Reports range (top of Reports tab)
        setDate('reportCommonFromDate', firstDay);
        setDate('reportCommonToDate', today);

        setDate('logsFromDate', firstDay);
        setDate('logsToDate', today);
        // Logs delete cutoff (leave default = first day of month)
        setDate('logsDeleteBeforeDate', firstDay);

        // Initialize Admin Inventory Tools

        console.info('[initApp] complete');
    } catch (err) {
        if (window.App && App.ui && App.ui.reportIssue) {
            App.ui.reportIssue('Error in initApp', err, 'error');
        } else {
            console.error('Error in initApp', err);
        }
    }
}

// Helper needed for initApp
function getToday() {
    return new Date().toISOString().split('T')[0];
}

// Helper needed for initApp
function getFirstDayOfMonth() {
    const date = new Date();
    return new Date(date.getFullYear(), date.getMonth(), 1).toISOString().split('T')[0];
}



// ============================================
// MOBILE MENU FUNCTIONS (Moved from index.html)
// ============================================
window.toggleMobileMenu = function () {
    console.log('[MobileMenu] Toggling menu...');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('mobileOverlay');
    const menuToggle = document.getElementById('mobileMenuToggle');

    if (!sidebar || !overlay || !menuToggle) {
        console.error('[MobileMenu] Missing elements', { sidebar, overlay, menuToggle });
        return;
    }

    // Toggle Active Class
    sidebar.classList.toggle('active');
    overlay.classList.toggle('active');

    // Toggle Icon
    const isActive = sidebar.classList.contains('active');
    menuToggle.textContent = isActive ? '✕' : '☰';
    menuToggle.classList.toggle('open', isActive);

    // Toggle Body Scroll Lock
    document.body.classList.toggle('menu-open', isActive);

    console.log('[MobileMenu] New State:', isActive ? 'OPEN' : 'CLOSED');
}

window.closeMobileMenu = function () {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('mobileOverlay');
    const menuToggle = document.getElementById('mobileMenuToggle');

    if (sidebar) sidebar.classList.remove('active');
    if (overlay) overlay.classList.remove('active');
    if (menuToggle) {
        menuToggle.textContent = '☰';
        menuToggle.classList.remove('open');
    }
    document.body.classList.remove('menu-open');
}

// Close mobile menu when clicking on any tab
window.closeMobileMenuOnTabClick = function () {
    closeMobileMenu();
}
