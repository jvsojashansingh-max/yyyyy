// ========== CORE LOGIC & SHARED UTILITIES ==========
// Namespaced under App
(function () {
    window.App = window.App || {};
    window.App.ui = window.App.ui || {};
    window.App.db = window.App.db || {};
    window.App.state = window.App.state || {}; // Central state store

    // Global Error Handlers
    window.addEventListener('error', (e) => {
        console.error('[GlobalError]', e.message, e.error || '');
    });
    window.addEventListener('unhandledrejection', (e) => {
        console.error('[UnhandledPromise]', e.reason || e);
    });

    // Helper: Safe Definition
    function safeDefine(name, fn) {
        window[name] = fn;
    }

    // Expose Global Helpers (for backward compatibility during refactor)
    safeDefine('switchMainTab', function (tabId, btn) {
        // ... (implementation same as before, ideally moved to App.ui.switchTab)
        App.ui.switchTab(tabId, btn);
    });
    // ... other aliases can be mapped here

    // UI Logic Namespace
    App.ui.switchTab = function (tabId, btn) {
        try {
            document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
            const el = document.getElementById(tabId);
            if (el) el.classList.add('active');

            document.querySelectorAll('.sidebar .menu-item').forEach(mi => mi.classList.remove('active'));
            if (btn && btn.classList) btn.classList.add('active');

            try { localStorage.setItem('activeMainTab', tabId); } catch (e) { }

            // Trigger render hooks
            const hooks = {
                'production-entry': 'renderProductionEntryTab',
                'production-new': 'renderProductionNewTab',
                'packing': 'renderPackingTab',
                'inventory': 'renderInventoryTab',
                'size-control': 'renderSizeControlTab'
            };

            if (hooks[tabId] && typeof window[hooks[tabId]] === 'function') {
                window[hooks[tabId]]();
            }
        } catch (e) { console.error('Tab Switch Error', e); }
    };

})();

// ========== Firebase Configuration ==========
// Source of truth is `window.__FIREBASE_CONFIG__` (set by `js/firebase_config_*.js`).
// Fallback kept for backwards compatibility.
const firebaseConfig = (window.__FIREBASE_CONFIG__ && typeof window.__FIREBASE_CONFIG__ === 'object')
    ? window.__FIREBASE_CONFIG__
    : {
        apiKey: "AIzaSyAvWG3-sFi3gjOzJj0AmpqK1M1KMTdA348",
        authDomain: "bokki-7bf3c.firebaseapp.com",
        databaseURL: "https://bokki-7bf3c-default-rtdb.firebaseio.com",
        projectId: "bokki-7bf3c",
        storageBucket: "bokki-7bf3c.firebasestorage.app",
        messagingSenderId: "1068686831368",
        appId: "1:1068686831368:web:96ed8e8a698e7900d0c6bd"
    };

// Initialize Firebase
const app = firebase.initializeApp(firebaseConfig);
const database = firebase.database();

// ========== CONNECTION STATUS ==========
let isConnected = false;

function updateConnectionStatus(connected) {
    isConnected = connected;
    const statusEl = document.getElementById('connectionStatus');
    if (statusEl) {
        statusEl.textContent = connected ? '🟢 Online' : '🔴 Offline';
        statusEl.className = connected ? 'connection-status connected' : 'connection-status disconnected';
    }
}

// Simple connection listener (No offline queue logic)
function checkConnection() {
    database.ref(".info/connected").on("value", function (snap) {
        updateConnectionStatus(snap.val() === true);
    });
}

// ========== PROMISE TIMEOUT UTIL ==========
function withTimeout(promise, ms, msg) {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(msg || 'Operation timed out')), ms))
    ]);
}

// ========== DATABASE HELPERS (With Validation) ==========

/**
 * Validates data before writing. Throws if invalid.
 */
function validateWrite(storeName, data) {
    if (window.App && window.App.schema) {
        const result = App.schema.validate(storeName, data);
        if (!result.valid) {
            throw new Error(`Schema Validation Failed for ${storeName}: ${result.error}`);
        }
    }
}

async function fbInsert(storeName, data) {
    validateWrite(storeName, data);

    const ref = database.ref(storeName).push();
    const key = ref.key;
    const payload = (data && typeof data === 'object') ? { ...data } : data;

    await withTimeout(ref.set(payload), 12000, 'DB Insert Timeout');
    return key;
}

async function fbPut(storeName, key, data) {
    validateWrite(storeName, data);

    const payload = (data && typeof data === 'object') ? { ...data } : data;
    await withTimeout(database.ref(`${storeName}/${key}`).set(payload), 12000, 'DB Put Timeout');
    return key;
}

async function fbDelete(storeName, key) {
    await database.ref(`${storeName}/${key}`).remove();
}

async function fbGet(storeName, key) {
    const s = await withTimeout(database.ref(`${storeName}/${key}`).once('value'), 15000, 'DB Get Timeout');
    const d = s.val();
    if (d) d.id = d.id || key;
    return d;
}

async function fbGetAll(storeName) {
    const s = await withTimeout(database.ref(storeName).once('value'), 20000, 'DB GetAll Timeout');
    const res = [];
    s.forEach(c => {
        let d = c.val();
        const id = c.key; // Use key if id missing
        if (d) {
            d.id = d.id || id;
            res.push(d);
        }
    });
    return res;
}

// Expose legacy globals for now
window.fbInsert = fbInsert;
window.fbPut = fbPut;
window.fbDelete = fbDelete;
window.fbGet = fbGet;
window.fbGetAll = fbGetAll;
window.checkConnection = checkConnection;
// Wait until Firebase .info/connected flips true (up to timeout). Returns boolean instead of throwing.
async function waitForOnline(timeoutMs = 10000) {
    const start = Date.now();
    while (!isConnected && (Date.now() - start) < timeoutMs) {
        await new Promise(r => setTimeout(r, 150));
    }
    return isConnected;
}

// ========== MODEL FACTORY ==========
const ModelFactory = {
    createEmptyScrew() {
        return {
            id: '',
            code: '',
            size_name: '', // Consolidated to size_name
            description: '',
            default_unit_type: 'KG', // Screws often sold by weight/pkt, but tracking base might differ
            type: 'Screw',
            price_per_kg: 0,
            price_per_pkt: 0,
            weight_per_piece: 0,
            pieces_per_pkt: 0,
            wire_type_id: '', // Link to Wire
            isActive: true
        };
    },
    createEmptyWire() {
        return {
            id: '',
            wire_name: '', // e.g. "MS Wire 4mm"
            wire_size: '', // e.g. "4mm"
            description: '',
            default_unit_type: 'KG',
            type: 'Wire',
            price_per_kg: 0,
            isActive: true
        };
    },
    createEmptySize() {
        // Legacy fallback or generic wrapper
        return this.createEmptyScrew();
    },
    createEmptyParty(type = '') {
        return {
            id: '',
            type,
            name: '',
            phone: '',
            gstNumber: '',
            address: '',
            city: '',
            state: '',
            openingBalance: 0,
            isActive: true,
            createdAt: 0,
            updatedAt: 0
        };
    },
    createEmptyInvoiceLine() {
        return {
            id: '',
            sizeId: '',
            description: '',
            hsn: '',
            quantity: 0,
            rate: 0,
            amount: 0,
            taxPercent: 0,
            taxAmount: 0,
            totalWithTax: 0,
            unit: '',
            remarks: ''
        };
    },
    createEmptyInvoice(type = '') {
        return {
            id: '',
            type,
            number: '',
            date: '',
            partyId: '',
            partyNameSnapshot: '',
            partyGstSnapshot: '',
            items: [],
            subtotal: 0,
            taxTotal: 0,
            additionalTax: 0,
            grandTotal: 0,
            roundOff: 0,
            paymentMode: '',
            narration: '',
            createdAt: 0,
            updatedAt: 0,
            createdBy: '',
            updatedBy: '',
            isCancelled: false
        };
    },
    createEmptyInventoryItem(category = '') {
        return {
            id: '',
            category,
            sizeId: '',
            quantity: 0,
            unit: '',
            source: '',
            lastUpdatedAt: 0,
            lastUpdatedBy: '',
            remarks: ''
        };
    }
};

// ========== NORMALIZATION & CACHING HELPERS ==========

function updateSizeCaches(sizesSnapshot) {
    const byId = {};
    const process = (raw, key) => {
        // PURE: Trust the data.
        if (!raw) return;
        // Use key as ID if missing, otherwise trust DB
        const id = raw.id || key;
        if (id) {
            // Ensure ID is set on the object in memory
            raw.id = id;
            byId[id] = raw;
        }
    };
    if (Array.isArray(sizesSnapshot)) {
        sizesSnapshot.forEach(raw => process(raw, raw.id));
    } else if (sizesSnapshot && typeof sizesSnapshot === 'object') {
        Object.keys(sizesSnapshot).forEach(key => process(sizesSnapshot[key], key));
    }

    if (!App.state.sizes) App.state.sizes = { byId: {}, list: [] };
    App.state.sizes.byId = byId;
    App.state.sizes.list = Object.values(byId);
}

function getSizeById(sizeId) {
    if (!sizeId || !App.state.sizes || !App.state.sizes.byId) return null;
    return App.state.sizes.byId[String(sizeId).trim()] || null;
}

function getSizeLabel(sizeId, fallback) {
    const rec = getSizeById(sizeId);
    if (rec) return rec.size_name || rec.wire_name || rec.code || fallback || (sizeId || '');
    return fallback || (sizeId || '');
}

function getSizeLabelLoose(item) {
    // Dead simple lookup
    if (!item) return '';
    const id = (typeof item === 'string') ? item : (item.sizeId || item.id);
    const rec = getSizeById(id);
    return rec ? (rec.item_name || rec.size_name || rec.wire_name) : (id || '');
}




const FieldAccessors = {
    setSizeId(obj, value) {
        obj.sizeId = String(value || '').trim();
        delete obj.size_id; delete obj.size; delete obj.sizeKey; delete obj.current_size;
        return obj;
    },
    getSizeId(obj, fallback = '') { return (obj && (obj.sizeId || obj.id)) || fallback || ''; },
    setInvoiceId(obj, value, type) {
        if (type === 'purchase') { obj.purchase_id = String(value || '').trim(); obj.id = obj.purchase_id; }
        else { obj.invoice_id = String(value || '').trim(); obj.id = obj.invoice_id; }
        return obj;
    },
    getInvoiceId(obj, type) {
        if (type === 'purchase') return obj.purchase_id || obj.invoiceId || obj.id || '';
        return obj.invoice_id || obj.invoiceId || obj.id || '';
    },
    setPartyName(obj, value) {
        obj.display_name = String(value || '').trim();
        delete obj.name; delete obj.customer_name; delete obj.supplier_name;
        return obj;
    },
    getPartyName(obj, fallback = '') {
        return obj.display_name || obj.name || obj.customer_name || obj.supplier_name || fallback;
    }
};

function updatePartyCaches(customersData, suppliersData) {
    const customersById = {};
    const suppliersById = {};
    const process = (data, type, targetMap) => {
        if (!data) return;
        const add = (raw, key) => {
            if (!raw) return;
            const id = raw.id || key;
            if (id) {
                raw.id = id;
                // Force type only if missing (though strictly 'raw' means raw)
                if (!raw.type && type) raw.type = type;
                targetMap[id] = raw;
            }
        };

        if (Array.isArray(data)) {
            data.forEach(raw => add(raw, raw.id));
        } else if (typeof data === 'object') {
            Object.keys(data).forEach(key => add(data[key], key));
        }
    };
    process(customersData, 'customer', customersById);
    process(suppliersData, 'supplier', suppliersById);

    if (!App.state.parties) App.state.parties = { customersById: {}, suppliersById: {} };
    App.state.parties.customersById = customersById;
    App.state.parties.suppliersById = suppliersById;
}

function getCustomerById(id) {
    if (!id || !App.state.parties) return null;
    return App.state.parties.customersById[id] || null;
}

function getSupplierById(id) {
    if (!id || !App.state.parties) return null;
    return App.state.parties.suppliersById[id] || null;
}

function getPartyNameDisplay(type, partyId, fallbackName) {
    const rec = type === 'purchase' ? getSupplierById(partyId) : getCustomerById(partyId);
    if (rec && (rec.display_name || rec.name)) return rec.display_name || rec.name;
    return fallbackName || '';
}



function sortInvoicesByDateDesc(invoicesArray) {
    const list = Array.isArray(invoicesArray) ? [...invoicesArray] : [];
    return list.sort((a, b) => {
        const timeA = new Date(a.date || a.created_at || a.createdAt || 0).getTime();
        const timeB = new Date(b.date || b.created_at || b.createdAt || 0).getTime();
        if (timeA !== timeB) return timeB - timeA; // newer first
        // fallback to id for stable ordering
        return String(b.id || '').localeCompare(String(a.id || ''));
    });
}

function setInvoicesInState(type, invoicesArray) {
    if (!App.state.invoices) {
        App.state.invoices = { sales: [], purchase: [] };
    }
    if (type === 'sales') {
        App.state.invoices.sales = sortInvoicesByDateDesc(invoicesArray);
    } else if (type === 'purchase') {
        App.state.invoices.purchase = sortInvoicesByDateDesc(invoicesArray);
    }
}

function upsertInvoiceInState(type, normalizedInvoice) {
    if (!App.state.invoices) {
        App.state.invoices = { sales: [], purchase: [] };
    }
    const list = type === 'purchase'
        ? App.state.invoices.purchase
        : App.state.invoices.sales;

    const idx = list.findIndex(inv => inv.id === normalizedInvoice.id);
    if (idx >= 0) {
        list[idx] = normalizedInvoice;
    } else {
        list.push(normalizedInvoice);
    }
}

// ========== CONSTANTS ==========
const ALL_TABS = [
    'dashboard',
    'sales',
    'purchase',
    'inventory',
    'production-entry',
    'production-new',
    'packing',
    'reports',
    'ledger',
    'size-control',
    'masters',

    'users'
];
window.ALL_TABS = ALL_TABS;
window.sortInvoicesByDateDesc = sortInvoicesByDateDesc;
window.setInvoicesInState = setInvoicesInState;
window.upsertInvoiceInState = upsertInvoiceInState;
window.updateSizeCaches = updateSizeCaches;
window.updatePartyCaches = updatePartyCaches;

// Generic cache updater to match index.html logic
window.updateCaches = function (list, type) {
    if (type === 'customers') {
        updatePartyCaches(list, null);
    } else if (type === 'suppliers') {
        updatePartyCaches(null, list);
    }
};


// Expose utility functions
window.getApp = function () { return App; };
window.getDatabase = function () { return database; };

// Role visibility functions need to be defined in core.js
window.canAccessTab = function (tabId) {
    // This is a placeholder that will be overridden by the implementation in index.html
    // Keeping it here to prevent ReferenceError
    return true;
};

// ========== LOGGING & UTILITIES ==========
window.activityLogsCache = [];
window.App = window.App || {};
window.App.db = window.App.db || {};

function shouldPersistActivityLog(details) {
    const action = String(details && details.action ? details.action : '').trim().toLowerCase();
    if (!action) return false;

    // Keep ONLY important DB-changing events (space saver)
    if (action.startsWith('inventory')) return true;
    if (action.startsWith('sales')) return true;
    if (action.startsWith('purchase')) return true;
    if (action.startsWith('quote')) return true;
    if (action.startsWith('machine')) return true;
    if (action.startsWith('production')) return true;
    if (action.startsWith('packing')) return true;

    // Keep maintenance/migrations that rewrite DB
    if (action.includes('migration')) return true;
    if (action.includes('unify')) return true;
    if (action.includes('dedupe')) return true;
    if (action.includes('inventory rollback')) return true;
    if (action.includes('size change')) return true; // machine size control requests/completions

    // Drop everything else (tab switch, reports, login, users/roles, etc.)
    return false;
}

App.db.log = async function (details) {
    if (!shouldPersistActivityLog(details)) {
        return null;
    }

    // 1) Read current user safely
    const currentUser = (window.App && App.auth && App.auth.currentUser) ||
        (window.App && App.state && App.state.currentUser) ||
        null;

    // 2) Derive userName
    let userName = details.user || details.userName;
    if (!userName && currentUser) {
        userName = currentUser.name || currentUser.displayName || currentUser.username;
    }
    if (!userName) userName = 'User';

    // 3) Derive userId
    let userId = details.userId;
    if (!userId && currentUser) {
        userId = currentUser.id;
    }
    if (!userId) userId = userName || 'local';

    // 4) Derive role
    let role = details.role;
    if (!role && currentUser) {
        role = currentUser.role || currentUser.roleId;
    }
    if (!role && window.App && App.state) {
        role = App.state.role;
    }
    if (!role) role = 'Admin';

    // Sanitize details/extra to strip undefined values that Firebase rejects
    const cleanDetails = Object.fromEntries(
        Object.entries(details.details || details.extra || {}).filter(([, v]) => v !== undefined)
    );

    const entry = {
        id: details.id || `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: details.timestamp || new Date().toISOString(),
        action: details.action || 'event',
        entityType: details.entityType || '',
        entityId: details.entityId || '',
        userId: userId,
        user: userName,
        role: role,
        description: details.description || '',
        details: cleanDetails,
        extra: cleanDetails
    };

    // Do not gate logging on connectivity; let Firebase handle transient errors.
    // This avoids noisy "Action logging failed" during init.
    try {
        await database.ref('activityLogs/' + entry.id).set(entry);
    } catch (err) {
        console.warn('Activity log write skipped:', err?.message || err);
    }

    if (typeof App.state !== 'undefined') {
        if (!Array.isArray(App.state.activityLogs)) App.state.activityLogs = [];
        App.state.activityLogs.unshift(entry);
        App.state.activityLogs = App.state.activityLogs.slice(0, 500);
    }
    if (typeof activityLogsCache !== 'undefined') {
        if (!Array.isArray(activityLogsCache)) activityLogsCache = [];
        activityLogsCache.unshift(entry);
        activityLogsCache = activityLogsCache.slice(0, 500);
    }

    if (document.getElementById('report-activity-logs')?.classList.contains('active')) {
        setTimeout(() => {
            if (typeof generateActivityLogs === 'function') generateActivityLogs(true);
        }, 50);
    }
    return entry;
};

window.recordActionLog = function (actionType, description, details = {}) {
    // Strip undefined values to avoid Firebase validation errors
    const cleanDetails = Object.fromEntries(
        Object.entries(details || {}).filter(([, v]) => v !== undefined)
    );
    const entityId = cleanDetails.entityId || cleanDetails.invoiceId || cleanDetails.purchaseId || cleanDetails.quoteId || '';
    const entityType = cleanDetails.entityType || cleanDetails.type || '';

    return App.db.log({
        action: actionType,
        entityType,
        entityId,
        description,
        details: cleanDetails,
        extra: cleanDetails,
        userId: cleanDetails.userId,
        role: cleanDetails.role
    }).catch(err => {
        console.warn('Action logging failed (non-critical):', err);
    });
};

window.parseAnyTimestamp = function (value) {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value === 'object') {
        if (typeof value.toDate === 'function') return value.toDate();
        if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
        if (value.timestamp) return parseAnyTimestamp(value.timestamp);
    }
    const parsed = new Date(value);
    return isNaN(parsed.getTime()) ? null : parsed;
};

window.isDateWithinRange = function (value, fromDate, toDate) {
    if (!value) return false;
    const d = new Date(value);
    if (isNaN(d.getTime())) return false;

    // Normalize to YYYY-MM-DD for comparison if needed, or just compare times
    // The inputs are usually YYYY-MM-DD strings.
    // Let's compare as strings if possible or timestamps.
    // However, existing usage in index.html (line 8287) passes `inv.date` (string YYYY-MM-DD usually).
    // Let's stick to simple string comparison if inputs are strings, or date objects.

    // Original implementation in index.html line 9603:
    // function isDateWithinRange(value, fromDate, toDate) {
    //     if (!value) return false;
    //     let d = value;
    //     if (typeof d === 'object') d = d.date || d.timestamp || d; // Handle objects
    //     // Normalize to string YYYY-MM-DD
    //     if (d instanceof Date) d = d.toISOString().split('T')[0];
    //     else if (typeof d === 'string' && d.includes('T')) d = d.split('T')[0];
    //
    //     if (fromDate && d < fromDate) return false;
    //     if (toDate && d > toDate) return false;
    //     return true;
    // }

    // I will reproduce the original logic to be safe.
    let dateStr = value;
    if (typeof dateStr === 'object' && dateStr !== null) {
        // handle firestore timestamp/object
        if (typeof dateStr.toDate === 'function') dateStr = dateStr.toDate();
        else dateStr = dateStr.date || dateStr.timestamp || dateStr;
    }

    if (dateStr instanceof Date) {
        dateStr = dateStr.getFullYear() + '-' +
            String(dateStr.getMonth() + 1).padStart(2, '0') + '-' +
            String(dateStr.getDate()).padStart(2, '0');
    } else if (typeof dateStr === 'string') {
        if (dateStr.includes('T')) dateStr = dateStr.split('T')[0];
    } else {
        return false;
    }

    if (fromDate && dateStr < fromDate) return false;
    if (toDate && dateStr > toDate) return false;
    return true;
};

// Safe wrapper for safePut (fbPut)
window.safePut = fbPut;
window.safeDelete = fbDelete;

window.getCurrentRole = function () {
    // This is a placeholder that will be overridden by the implementation in index.html
    // Keeping it here to prevent ReferenceError
    return null;
};

window.applyRoleVisibility = function () {
    // This function will be overridden by the implementation in index.html
    // Keeping it here to prevent ReferenceError
};

// Tab rendering functions
window.renderProductionEntryTab = function () {
    // Placeholder
};



window.renderDashboardTab = function () {
    // Placeholder
};

// ========== APP OBJECT ==========
// App is initialized
// Initialize App properties
App.state = {
    customers: [],
    suppliers: [],
    sizes: { byId: {}, list: [] },
    invoices: { sales: [], purchase: [] },
    machines: [],
    inventory: {}, // populated by listener
    packingOnlyFinishedGoods: {}, // packing-only snapshot (no sales deductions)
    sizeChangeRequests: [], // For dashboard
    machineDailyTotals: {}, // For dashboard
    packingRemarks: {}, // For packing
    // pendingWrites removed; offline queue disabled
    role: 'Admin',
    currentUser: null,
    activityLogs: [] // Initialize logs array
};

// ALIAS FOR BACKWARD COMPATIBILITY
window.appState = App.state;

App.auth = {
    usersById: {},
    usersByUsername: {},
    rolesById: {},
    currentUser: null,
    login: null,
    logout: null,
    checkPermission: null
};

App.cache = {
    customersById: {},
    suppliersById: {},
    sizesById: {},
    clear: function (cacheType) {
        if (cacheType === 'all') { this.customersById = {}; this.suppliersById = {}; this.sizesById = {}; }
        else if (cacheType === 'customers') { this.customersById = {}; }
        else if (cacheType === 'suppliers') { this.suppliersById = {}; }
        else if (cacheType === 'sizes') { this.sizesById = {}; }
    }
};

App.permissions = {
    Admin: { editInvoices: true, deleteInvoices: true, manageMasters: true, viewReports: true },
    Manager: { editInvoices: true, deleteInvoices: false, manageMasters: true, viewReports: true },
    Viewer: { editInvoices: false, deleteInvoices: false, manageMasters: false, viewReports: true }
};

App.utils = App.utils || {};
App.ui = App.ui || {};

App.invoiceEngine = {};
App.pagination = {};
App.transactions = {};

App.hasPermission = function (capability) {
    const roleId = this.state.role || 'Admin';
    if (this.auth && this.auth.rolesById && this.auth.rolesById[roleId]) {
        const roleDef = this.auth.rolesById[roleId];
        if (roleDef.permissions && roleDef.permissions[capability]) return true;
    }
    return !!(this.permissions[roleId] && this.permissions[roleId][capability]);
};

App.beginTransaction = null;
App.captureSnapshot = null;
App.commitTransaction = null;
App.rollbackTransaction = null;

// Initialize App.db functions as placeholders to avoid ReferenceError
App.db.saveInvoice = App.db.saveInvoice || function () { };
App.db.listInvoices = App.db.listInvoices || async function (type) {
    // This will be overridden by the implementation in index.html
    // Returning empty array as fallback
    return [];
};
App.db.getInvoice = App.db.getInvoice || function () { };
App.db.deleteInvoice = App.db.deleteInvoice || function () { };
App.db.dedupePurchaseInvoices = App.db.dedupePurchaseInvoices || function () { };
App.db.saveMaster = App.db.saveMaster || function () { };
App.db.deleteMaster = App.db.deleteMaster || function () { };
App.db.log = App.db.log || function () { };

// Move this line to after App is fully initialized
App.utils.fields = FieldAccessors;

// Transaction System
App.transactions = { active: null, history: [] };
App.beginTransaction = function (operationName) {
    const transaction = {
        id: Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        name: operationName,
        startTime: Date.now(),
        snapshots: [],
        operations: []
    };
    App.transactions.active = transaction;
    return transaction;
};
App.captureSnapshot = async function (storeName, key) {
    if (!App.transactions.active) return;
    try {
        const oldValue = await fbGet(storeName, key);
        App.transactions.active.snapshots.push({
            storeName,
            key,
            oldValue: oldValue ? JSON.parse(JSON.stringify(oldValue)) : null
        });
    } catch (err) { console.warn('Snapshot capture failed:', storeName, key, err); }
};
App.commitTransaction = function () {
    if (!App.transactions.active) return;
    const tx = App.transactions.active;
    tx.endTime = Date.now();
    tx.status = 'committed';
    App.transactions.history.unshift(tx);
    if (App.transactions.history.length > 10) App.transactions.history.pop();
    App.transactions.active = null;
};
App.rollbackTransaction = async function (error) {
    if (!App.transactions.active) return;
    const tx = App.transactions.active;
    console.error('Rolling back transaction:', tx.name, error);
    for (let i = tx.snapshots.length - 1; i >= 0; i--) {
        const snap = tx.snapshots[i];
        try {
            if (snap.oldValue === null) await fbDelete(snap.storeName, snap.key);
            else await fbPut(snap.storeName, snap.key, snap.oldValue);
        } catch (rollbackErr) { console.error('Rollback failed for', snap, rollbackErr); }
    }
    tx.endTime = Date.now();
    tx.status = 'rolled_back';
    tx.error = error.message;
    App.transactions.history.unshift(tx);
    if (App.transactions.history.length > 10) App.transactions.history.pop();
    App.transactions.active = null;
    if (App.ui && App.ui.showToast) App.ui.showToast('Operation failed and was rolled back: ' + error.message, 'error');
};

App.utils.safeExecute = async function (fn, context, onError) {
    try { return await fn(); }
    catch (err) {
        console.error(`Error in ${context}:`, err);
        if (App.ui && App.ui.reportIssue) App.ui.reportIssue(context, err, 'error');
        if (App.transactions.active) await App.rollbackTransaction(err);
        if (onError && typeof onError === 'function') onError(err);
        return null;
    }
};

App.utils.withErrorBoundary = function (operationName, fn) {
    return async function (...args) {
        const tx = App.beginTransaction(operationName);
        try {
            const result = await fn.apply(this, args);
            App.commitTransaction();
            return result;
        } catch (err) {
            await App.rollbackTransaction(err);
            throw err;
        }
    };
};

// Automated Backup System
App.backups = {
    intervalId: null,
    lastBackupTime: null,

    /**
     * Start auto-backup (runs every 24 hours)
     */
    startAutoBackup() {
        // Check if already running
        if (this.intervalId) {
            console.log('Auto-backup already running');
            return;
        }

        // Check last backup time
        try {
            const lastBackup = localStorage.getItem('lastAutoBackup');
            if (lastBackup) {
                this.lastBackupTime = parseInt(lastBackup, 10);
            }
        } catch (e) {
            console.warn('Could not read last backup time', e);
        }

        // Run backup every 24 hours (86400000 ms)
        const BACKUP_INTERVAL = 24 * 60 * 60 * 1000;

        this.intervalId = setInterval(async () => {
            await this.performAutoBackup();
        }, BACKUP_INTERVAL);

        // Also run backup on app init if last backup was >24h ago
        const now = Date.now();
        if (!this.lastBackupTime || (now - this.lastBackupTime) > BACKUP_INTERVAL) {
            setTimeout(() => this.performAutoBackup(), 5000);  // Wait 5s after app load
        }

        // console.log('Auto-backup scheduler started');
    },

    /**
     * Perform automatic backup
     */
    async performAutoBackup() {
        try {
            console.log('Running automatic backup...');

            // Build backup object
            const backupData = await window.buildBackupObject();

            // Store in Firebase under auto_backups/
            const timestamp = Date.now();
            const backupKey = 'auto_' + timestamp;

            await fbPut('auto_backups', backupKey, {
                timestamp,
                data: backupData,
                version: '1.0'
            });

            // Update last backup time
            this.lastBackupTime = timestamp;
            try {
                localStorage.setItem('lastAutoBackup', timestamp.toString());
            } catch (e) {
                console.warn('Could not save backup time', e);
            }

            console.log('Auto-backup completed:', backupKey);

            // Clean up old backups (keep last 7 only)
            await this.cleanupOldBackups();

        } catch (err) {
            console.error('Auto-backup failed:', err);
        }
    },

    /**
     * Remove old auto-backups (keep last 7)
     */
    async cleanupOldBackups() {
        try {
            const allBackups = await fbGetAll('auto_backups');
            if (allBackups.length <= 7) return;

            // Sort by timestamp (oldest first)
            allBackups.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

            // Delete oldest backups, keep last 7
            const toDelete = allBackups.slice(0, allBackups.length - 7);
            for (const backup of toDelete) {
                await fbDelete('auto_backups', backup.id);
            }

            console.log(`Cleaned up ${toDelete.length} old backups`);
        } catch (err) {
            console.warn('Backup cleanup failed:', err);
        }
    },

    /**
     * Stop auto-backup
     */
    stopAutoBackup() {
        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
            console.log('Auto-backup stopped');
        }
    }
};

// Validators
App.validators = {
    validateInvoice(invoice, type) {
        const errors = [];
        if (!invoice.date || typeof invoice.date !== 'string') errors.push('Invalid or missing date');
        if (!invoice.partyId || typeof invoice.partyId !== 'string') errors.push('Invalid or missing party ID');
        if (!Array.isArray(invoice.lines) || invoice.lines.length === 0) errors.push('Invoice must have at least one line item');
        if (typeof invoice.invoice_grand_total !== 'number' || invoice.invoice_grand_total < 0) errors.push('Invalid grand total');
        invoice.lines.forEach((line, idx) => {
            if (typeof line.qty !== 'number' || line.qty <= 0) errors.push(`Line ${idx + 1}: Invalid quantity`);
            if (typeof line.rate_per_unit !== 'number' || line.rate_per_unit < 0) errors.push(`Line ${idx + 1}: Invalid rate`);
        });
        return { valid: errors.length === 0, errors };
    },
    validateMaster(record, type) {
        const errors = [];
        if (type === 'customer' || type === 'supplier') {
            if (!record.display_name || typeof record.display_name !== 'string') errors.push('Name is required');
        } else if (type === 'size') {
            if (!record.label || typeof record.label !== 'string') errors.push('Size label is required');
            if (!record.code || typeof record.code !== 'string') errors.push('Size code is required');
        }
        return { valid: errors.length === 0, errors };
    },
    validateStockAdjustment(adjustment) {
        const errors = [];
        if (!adjustment.sizeId) errors.push('Size ID is required');
        if (typeof adjustment.qtyChange !== 'number') errors.push('Quantity change must be a number');
        if (!adjustment.reason || adjustment.reason.trim().length === 0) errors.push('Reason is required for manual adjustments');
        return { valid: errors.length === 0, errors };
    }
};



// UI Utils
App.ui.toastTimeout = null;
App.ui.showToast = function (message, type = 'info') {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.className = '';
    toast.textContent = message;
    toast.classList.add('show', type);
    clearTimeout(App.ui.toastTimeout);
    App.ui.toastTimeout = setTimeout(() => {
        toast.classList.remove('show', 'success', 'error', 'warning', 'info');
    }, 3600);
};
App.ui.reportIssue = function (context, err, severity = 'error') {
    const base = context || 'Unexpected error';
    let msg = base;
    if (err && err.message) msg = `${base}: ${err.message}`;
    console.error(base, err);
    App.ui.showToast(msg, severity);
};
App.utils.debounce = function (fn, wait = 300) {
    let t;
    return (...args) => {
        clearTimeout(t);
        t = setTimeout(() => fn.apply(null, args), wait);
    };
};
App.utils.formatCurrency = (num) => `₹${(Number(num) || 0).toFixed(2)}`;
App.utils.resolveName = function (type, id, fallback = 'N/A') { return getPartyNameDisplay(type, id, fallback); };
// Helper to get ID from name or object (Strict Resolution)
App.utils.resolveSizeId = function (val) {
    if (typeof window.resolveSizeIdFromAny === 'function') {
        return window.resolveSizeIdFromAny(val);
    }
    return null;
};

// Canonical resolver for ANY "size-like" value (prevents ghost keys):
// - Accepts sizeId, "ID_<id>" strings, labels (size_name/wire_name/code), or objects with id fields
// - Returns a clean sizeId from App.state.sizes, or null if unknown
window.resolveSizeIdFromAny = window.resolveSizeIdFromAny || function resolveSizeIdFromAny(val) {
    const sizesState = (window.App && App.state && App.state.sizes) ? App.state.sizes : null;
    const byId = sizesState && sizesState.byId ? sizesState.byId : null;
    const list = sizesState && Array.isArray(sizesState.list) ? sizesState.list : [];

    const normalize = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

    // Object input (line, size record, etc.)
    if (val && typeof val === 'object') {
        const candidate = val.id || val.sizeId || val.size_id || val.size || val.sizeKey || val.current_size || val.wire_size_id;
        return window.resolveSizeIdFromAny(candidate);
    }

    // String input
    const raw = String(val || '').trim();
    if (!raw) return null;

    // Strip wrapping quotes
    const unquoted = raw.replace(/^['"]|['"]$/g, '').trim();
    // Strip ID_ prefix (legacy)
    const dePrefixed = unquoted.startsWith('ID_') ? unquoted.slice(3) : unquoted;
    const clean = dePrefixed.trim();

    // Direct ID match
    if (byId && byId[clean]) return clean;
    if (byId && byId[unquoted]) return unquoted;
    if (byId && byId[raw]) return raw;

    // Label match (exact normalized compare)
    const target = normalize(clean);
    if (!target) return null;
    const found = list.find((s) => {
        return normalize(s.size_name) === target || normalize(s.wire_name) === target || normalize(s.code) === target || normalize(s.id) === target;
    });
    return found && found.id ? String(found.id).trim() : null;
};

App.utils.resolveSizeName = function (sizeId, fallback = 'N/A') {
    const cleanId = String(sizeId || '').trim();
    const label = getSizeLabelLoose(cleanId);
    if (label && label !== cleanId) return label;

    const cleanFallback = String(fallback || '').trim();
    if (cleanFallback && cleanFallback !== 'N/A' && cleanFallback !== cleanId) return cleanFallback;

    if (cleanId) return cleanId;
    return fallback;
};

// Normalize stage input to canonical inventory stage keys.
// Used by Quotes and other flows that accept either a stage key or a display label.
window.normalizeStageKey = window.normalizeStageKey || function normalizeStageKey(stageValue) {
    const defaultStage = (window.App && App.constants && App.constants.INVENTORY_STAGES)
        ? App.constants.INVENTORY_STAGES.ROLLING
        : 'Rolling';
    if (!stageValue) return defaultStage;

    const stageText = String(stageValue).trim();
    if (!stageText) return defaultStage;

    // Legacy compatibility
    const legacyMap = {
        'Wire Input': 'Wire',
        'Packing': 'Packing Only Finished Goods',
    };
    if (legacyMap[stageText]) return legacyMap[stageText];

    // Direct match against live inventory keys
    if (App.state && App.state.inventory && App.state.inventory[stageText]) return stageText;

    const labels = (window.App && App.constants && App.constants.INVENTORY_STAGE_LABELS)
        ? App.constants.INVENTORY_STAGE_LABELS
        : (window.INVENTORY_STAGE_LABELS || {});

    // Key match (case-insensitive)
    const keyMatch = Object.keys(labels).find((k) => String(k).toLowerCase() === stageText.toLowerCase());
    if (keyMatch) return keyMatch;

    // Label match (case-insensitive)
    const labelMatch = Object.entries(labels).find(([, label]) => String(label).toLowerCase() === stageText.toLowerCase());
    if (labelMatch) return labelMatch[0];

    return stageText;
};

// Legacy global appState support
if (typeof window.appState === 'undefined') {
    window.appState = {
        inventory: {},
        packingRemarks: {},
        packingOnlyFinishedGoods: {},
        customers: [],
        suppliers: [],
        sizes: []
    };
}

// ========== PAGINATION SYSTEM ==========
App.pagination = {
    sales: { currentPage: 1, pageSize: 50, totalItems: 0 },
    purchase: { currentPage: 1, pageSize: 50, totalItems: 0 },
    customers: { currentPage: 1, pageSize: 100, totalItems: 0 },
    suppliers: { currentPage: 1, pageSize: 100, totalItems: 0 },
    sizes: { currentPage: 1, pageSize: 100, totalItems: 0 }
};

App.utils.paginate = function (items, page, pageSize) {
    const startIdx = (page - 1) * pageSize;
    const endIdx = startIdx + pageSize;
    return items.slice(startIdx, endIdx);
};

App.utils.renderPagination = function (containerId, type, totalItems) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const state = App.pagination[type];
    if (!state) return;

    state.totalItems = totalItems;
    const totalPages = Math.ceil(totalItems / state.pageSize);
    const currentPage = state.currentPage;

    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }

    let html = '<div class="pagination-controls" style="margin: 20px 0; text-align: center;">';

    if (currentPage > 1) {
        html += `<button onclick="App.utils.goToPage('${type}', ${currentPage - 1})" class="pagination-btn">← Previous</button>`;
    } else {
        html += '<button class="pagination-btn" disabled>← Previous</button>';
    }

    html += `<span style="margin: 0 20px; font-weight: 600;">Page ${currentPage} of ${totalPages} (${totalItems} items)</span>`;

    if (currentPage < totalPages) {
        html += `<button onclick="App.utils.goToPage('${type}', ${currentPage + 1})" class="pagination-btn">Next →</button>`;
    } else {
        html += '<button class="pagination-btn" disabled>Next →</button>';
    }

    html += '<span style="margin-left: 20px;">Go to page: <input type="number" min="1" max="' + totalPages + '" value="' + currentPage + '" style="width: 60px;" onchange="App.utils.goToPage(\'' + type + '\', parseInt(this.value))" /></span>';

    html += '</div>';
    container.innerHTML = html;
};

App.utils.goToPage = function (type, page) {
    const state = App.pagination[type];
    if (!state) return;

    const totalPages = Math.ceil(state.totalItems / state.pageSize);
    if (page < 1 || page > totalPages) return;

    state.currentPage = page;

    if (type === 'sales') {
        App.invoiceEngine.renderInvoiceTable('sales');
    } else if (type === 'purchase') {
        App.invoiceEngine.renderInvoiceTable('purchase');
    } else if (type === 'customers') {
        refreshCustomersTable();
    } else if (type === 'suppliers') {
        refreshSuppliersTable();
    } else if (type === 'sizes') {
        refreshSizesTable();
    }
};
// ========== MODAL UTILITIES ==========

function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.style.display = 'block';
        // Small timeout to allow display:block to perform transition if needed
        setTimeout(() => modal.classList.add('active'), 10);
    } else {
        console.error('Modal ID not found:', id);
    }
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) {
        modal.style.display = 'none';
        modal.classList.remove('active');
    }
}

// Global Expose
window.closeModal = closeModal;
// window.downloadBackup = downloadBackup; // Removed
// window.restoreBackup = restoreBackup; // Removed
// window.wipeDatabase = wipeDatabase; // Removed
