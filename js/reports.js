/**
 * REPORTS LOGIC
 * Encapsulates all reporting functionality.
 * Dependencies: js/core.js, js/invoice.js (App.invoiceEngine)
 */

(function () {
    // Shared caches for reports
    let sizewiseSalesRowsCache = [];
    let sizewisePurchaseRowsCache = [];

    // Shared helpers for reports to ensure consistent totals
    // (Originally defined in index.html)
    async function getReportInvoices(type) {
        try {
            if (window.App && App.db && App.db.listInvoices) {
                return await App.db.listInvoices(type);
            }
        } catch (err) {
            console.warn(`Report fetch failed for ${type}, falling back to cache`, err);
        }
        // Fallback to cache if App.db.listInvoices is not available
        if (window.App && App.state && App.state.invoices) {
            return Array.isArray(App.state.invoices[type === 'sales' ? 'sales' : 'purchase']) ? App.state.invoices[type === 'sales' ? 'sales' : 'purchase'] : [];
        }
        return [];
    }

    function computeInvoiceTotalsForReport(inv, type) {
        const lines = Array.isArray(inv.lines) ? inv.lines : [];
        if (window.App && App.invoiceEngine && App.invoiceEngine.calculateTotals) {
            return App.invoiceEngine.calculateTotals(type, lines, inv.invoice_tax);
        }
        // Fallback calculation if App.invoiceEngine.calculateTotals is not available
        return { subtotal: 0, lineTax: 0, invoiceTax: 0, grand: 0, lines: lines };
    }

    // ========== COMMON GENERATE ==========
    async function generateAllReports() {
        // Show loading state if needed
        const btn = document.querySelector('.common-filters button');
        const originalText = btn ? btn.textContent : 'Generate All';
        if (btn) btn.textContent = 'Generating...';

        try {
            await Promise.all([
                generateSizewiseReport(),
                generateSizewisePurchaseReport(),
                generateCustomerwiseReport(),
                generatePLReport(),
                generateBusinessIntelligenceReport(),
                generateElaborateReport(),
                generatePLTaxReport(),
                generateGSTReport(),
                generateMastersReport(),
                generateActivityLogs(false)
            ]);
        } catch (err) {
            console.error('Error generating all reports:', err);
        } finally {
            if (btn) btn.textContent = originalText;
        }
    }

    // ========== SIZE-WISE REPORTS ==========

    async function generateSizewiseReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;
            const sales = await App.db.listInvoices('sales');

            // Create a map for fast size lookup
            const sizeMap = {};
            if (App.state.sizes && App.state.sizes.list) {
                App.state.sizes.list.forEach(s => sizeMap[s.id] = s);
            }

            const agg = {};
            for (const inv of sales) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const normalizedLines = App.invoiceEngine.normalizeLines('sales', inv.lines);
                for (const line of normalizedLines) {
                    const sizeId = line.size_id || line.sizeId || line.size || '';
                    if (!sizeId) continue;
                    const sizeSnapshot = line.size_name_snapshot || line.sizeName || line.size_name || '';
                    const sizeLabel = App.utils.resolveSizeName(sizeId, sizeSnapshot);
                    if (!agg[sizeId]) agg[sizeId] = {
                        size_name: sizeLabel,
                        total_kg: 0,
                        total_pkt: 0,
                        total_value: 0,
                        calculated_weight_kg: 0
                    };
                    // If we first saw an ID-only label but now have a better snapshot/name, upgrade it
                    if ((agg[sizeId].size_name === String(sizeId)) && sizeLabel && sizeLabel !== String(sizeId)) {
                        agg[sizeId].size_name = sizeLabel;
                    }

                    if (line.unit_type === 'KG') {
                        agg[sizeId].total_kg += line.qty;
                    } else if (line.unit_type === 'PKT') {
                        agg[sizeId].total_pkt += line.qty;

                        // Calculate Weight Logic
                        const sizeObj = sizeMap[sizeId];
                        let weightInKg = 0;
                        const weightPerPiece = Number(sizeObj?.weight_per_piece) || 0;
                        const piecesPerPkt = Number(sizeObj?.pieces_per_pkt) || 0;

                        if (weightPerPiece > 0 && piecesPerPkt > 0) {
                            // Formula: (Qty * Pcs/Pkt * Weight/Pc_grams) / 1000 -> KG
                            weightInKg = (line.qty * piecesPerPkt * weightPerPiece) / 1000;
                        } else {
                            // Fallback: assume 1 KG per packet when master data is missing
                            weightInKg = line.qty * 1;
                        }

                        agg[sizeId].calculated_weight_kg += weightInKg;
                    }

                    agg[sizeId].total_value += line.line_grand_total;
                }
            }

            sizewiseSalesRowsCache = Object.values(agg);
            applySizewiseSalesFilter();

        } catch (error) {
            console.error("Error generating size-wise report:", error);
            alert('Error generating report: ' + error.message);
        }
    }

    function renderSizewiseSalesTable(rows) {
        const tbody = document.querySelector('#sizewiseTable tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        let totalKg = 0;
        let totalPkt = 0;
        let totalCalcWeight = 0;
        let totalVal = 0;

        rows.forEach(row => {
            totalKg += row.total_kg;
            totalPkt += row.total_pkt;
            totalCalcWeight += (row.calculated_weight_kg || 0);
            totalVal += row.total_value;

            const tr = document.createElement('tr');
            tr.innerHTML = `<td>${row.size_name}</td>
                            <td>${row.total_kg.toFixed(2)}</td>
                            <td>${row.total_pkt.toFixed(2)}</td>
                            <td>${(row.calculated_weight_kg || 0).toFixed(2)}</td>
                            <td class="currency">₹${row.total_value.toFixed(2)}</td>`;
            tbody.appendChild(tr);
        });

        // Update footer totals
        const tKg = document.getElementById('sizewiseTotalKg');
        const tPkt = document.getElementById('sizewiseTotalPkt');
        const tCalcWeight = document.getElementById('sizewiseTotalCalcWeight');
        const tVal = document.getElementById('sizewiseTotalValue');

        if (tKg) tKg.textContent = totalKg.toFixed(2);
        if (tPkt) tPkt.textContent = totalPkt.toFixed(2);
        if (tCalcWeight) tCalcWeight.textContent = totalCalcWeight.toFixed(2);
        if (tVal) tVal.textContent = '₹' + totalVal.toFixed(2);
    }

    function applySizewiseSalesFilter() {
        const searchInput = document.getElementById('sizewiseSalesSearch');
        const q = (searchInput ? searchInput.value : '').toLowerCase();

        if (!q) {
            renderSizewiseSalesTable(sizewiseSalesRowsCache);
            return;
        }

        const filtered = sizewiseSalesRowsCache.filter(r => {
            return (r.size_name || '').toLowerCase().includes(q)
                || String(r.total_kg).includes(q)
                || String(r.total_pkt).includes(q)
                || String(r.calculated_weight_kg || '').includes(q)
                || String(r.total_value).includes(q);
        });

        renderSizewiseSalesTable(filtered);
    }

    async function generateSizewisePurchaseReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;
            const purchases = await App.db.listInvoices('purchase');

            const agg = {};
            for (const inv of purchases) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const normalizedLines = App.invoiceEngine.normalizeLines('purchase', inv.lines);
                for (const line of normalizedLines) {
                    const sizeId = line.size_id || line.sizeId || line.size || '';
                    if (!sizeId) continue;
                    const sizeSnapshot = line.size_name_snapshot || line.sizeName || line.size_name || '';
                    const sizeLabel = App.utils.resolveSizeName(sizeId, sizeSnapshot);

                    // Capture Category for filtering
                    const cat = (line.category || '').trim().toUpperCase();

                    if (!agg[sizeId]) agg[sizeId] = {
                        size_name: sizeLabel,
                        category: cat,
                        total_kg: 0,
                        total_pkt: 0,
                        total_value: 0
                    };
                    if ((agg[sizeId].size_name === String(sizeId)) && sizeLabel && sizeLabel !== String(sizeId)) {
                        agg[sizeId].size_name = sizeLabel;
                    }
                    if (line.unit_type === 'KG') agg[sizeId].total_kg += line.qty;
                    else if (line.unit_type === 'PKT') agg[sizeId].total_pkt += line.qty;
                    agg[sizeId].total_value += line.line_grand_total;
                }
            }

            sizewisePurchaseRowsCache = Object.values(agg);
            applySizewisePurchaseFilter();

        } catch (error) {
            console.error("Error generating size-wise purchase report:", error);
            alert('Error generating report: ' + error.message);
        }
    }

    function renderSizewisePurchaseTable(rows) {
        const tbody = document.querySelector('#sizewisePurchaseTable tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        let totalKg = 0;
        let totalPkt = 0;
        let totalVal = 0;

        rows.forEach(row => {
            totalKg += row.total_kg;
            totalPkt += row.total_pkt;
            totalVal += row.total_value;

            const tr = document.createElement('tr');
            tr.innerHTML = `<td>${row.size_name}</td><td>${row.total_kg.toFixed(2)}</td><td>${row.total_pkt.toFixed(2)}</td><td class="currency">₹${row.total_value.toFixed(2)}</td>`;
            tbody.appendChild(tr);
        });

        // Update footer totals
        const tKg = document.getElementById('sizewisePurchaseTotalKg');
        const tPkt = document.getElementById('sizewisePurchaseTotalPkt');
        const tVal = document.getElementById('sizewisePurchaseTotalValue');

        if (tKg) tKg.textContent = totalKg.toFixed(2);
        if (tPkt) tPkt.textContent = totalPkt.toFixed(2);
        if (tVal) tVal.textContent = '₹' + totalVal.toFixed(2);
    }

    function applySizewisePurchaseFilter() {
        const searchInput = document.getElementById('sizewisePurchaseSearch');
        const catFilter = document.getElementById('sizewisePurchaseCategoryFilter');

        const q = (searchInput ? searchInput.value : '').toLowerCase().trim();
        const cat = catFilter ? catFilter.value : 'All';

        if (!q && cat === 'All') {
            renderSizewisePurchaseTable(sizewisePurchaseRowsCache);
            return;
        }

        const filtered = sizewisePurchaseRowsCache.filter(r => {
            // 1. Text Search
            const matchesText = !q || (
                (r.size_name || '').toLowerCase().includes(q)
                || String(r.total_kg).includes(q)
                || String(r.total_pkt).includes(q)
                || String(r.total_value).includes(q)
            );

            // 2. Category Filter
            let matchesCat = true;
            if (cat !== 'All') {
                const rCat = (r.category || '').toUpperCase();
                if (cat === 'Wire') {
                    matchesCat = (rCat === 'WIRE');
                } else if (cat === 'Ready Screws') {
                    matchesCat = (rCat === 'READY SCREWS');
                } else if (cat === 'Consumables') {
                    // Show everything else (including empty? Assuming empty is old data, let's include it in "All" but maybe exclude here? 
                    // Let's say Consumables = NOT Wire AND NOT Ready Screws AND NOT Empty? 
                    // Or more simply: NOT Wire AND NOT Ready Screws.
                    matchesCat = (rCat !== 'WIRE' && rCat !== 'READY SCREWS');
                }
            }

            return matchesText && matchesCat;
        });

        renderSizewisePurchaseTable(filtered);
    }

    // ========== CUSTOMER-WISE REPORT ==========

    async function generateCustomerwiseReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;
            const filter = document.getElementById('reportCustFilter').value.toLowerCase();
            const sales = await App.db.listInvoices('sales');
            const sizes = await fbGetAll('sizes');

            const sizeMap = {};
            sizes.forEach(s => { sizeMap[s.id] = s; });

            const agg = {};
            for (const inv of sales) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const custName = getPartyNameDisplay('sales', inv.partyId, inv.partyNameSnapshot || inv.customer_name || 'Unknown');
                if (filter && !custName.toLowerCase().includes(filter)) continue;
                const key = inv.partyId || 'UNKNOWN';
                if (!agg[key]) agg[key] = { customer_name: custName, total_value: 0, total_kg: 0, total_pkt: 0, sizes: {} };

                const totals = computeInvoiceTotalsForReport(inv, 'sales');
                agg[key].total_value += totals.grand;

                const normalizedLines = App.invoiceEngine.normalizeLines('sales', inv.lines);
                for (const line of normalizedLines) {
                    if (!line.size_id) continue;
                    const size = sizeMap[line.size_id];
                    if (!size) continue;
                    if (line.unit_type === 'KG') agg[key].total_kg += line.qty;
                    else if (line.unit_type === 'PKT') agg[key].total_pkt += line.qty;
                    if (!agg[key].sizes[size.size_name]) agg[key].sizes[size.size_name] = 0;
                    agg[key].sizes[size.size_name] += line.qty;
                }
            }

            const tbody = document.querySelector('#customerwiseTable tbody');
            tbody.innerHTML = '';
            for (const key in agg) {
                const topSizes = Object.entries(agg[key].sizes).sort((a, b) => b[1] - a[1]).slice(0, 3).map(s => s[0]).join(', ');
                const row = document.createElement('tr');
                row.innerHTML = `<td>${agg[key].customer_name}</td><td class="currency">₹${agg[key].total_value.toFixed(2)}</td><td>${agg[key].total_kg.toFixed(2)}</td><td>${agg[key].total_pkt.toFixed(2)}</td><td>${topSizes}</td>`;
                tbody.appendChild(row);
            }
        } catch (error) {
            console.error("Error generating customer-wise report:", error);
            alert('Error generating report: ' + error.message);
        }
    }

    // ========== BI REPORT ==========

    async function generateBusinessIntelligenceReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;

            const purchases = await App.db.listInvoices('purchase');

            let totalWireKg = 0;
            let totalReadyScrewsKg = 0;

            purchases.forEach(inv => {
                if (!isDateWithinRange(inv.date, fromDate, toDate)) return;

                const normalizedLines = App.invoiceEngine.normalizeLines('purchase', inv.lines || []);
                normalizedLines.forEach(line => {
                    const unit = (line.unit_type || '').toUpperCase();
                    if (unit !== 'KG') return; // Only count KG

                    const qty = parseFloat(line.qty) || 0;
                    const category = (line.category || '').toUpperCase();

                    if (category === 'WIRE') {
                        totalWireKg += qty;
                    } else if (category === 'READY SCREWS') {
                        totalReadyScrewsKg += qty;
                    }
                });
            });

            const wireEl = document.getElementById('biTotalWirePurchaseKg');
            if (wireEl) wireEl.textContent = totalWireKg.toFixed(2);

            const readyEl = document.getElementById('biTotalReadyScrewsPurchaseKg');
            if (readyEl) readyEl.textContent = totalReadyScrewsKg.toFixed(2);

            App.ui.showToast('BI Totals Updated', 'success');

        } catch (error) {
            console.error("Error generating BI report:", error);
            alert('Error generating report: ' + error.message);
        }
    }

    // ========== ELABORATE REPORT ==========

    async function generateElaborateReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;

            App.db.listInvoices('purchase')

            let productionHistory = Array.isArray(App.state.productionHistory) ? [...App.state.productionHistory] : [];
            if (!productionHistory.length && isConnected) {
                try {
                    const persisted = await fbGet('appState', 'appState');
                    if (persisted?.productionHistory?.length) {
                        productionHistory = persisted.productionHistory;
                    }
                } catch (err) {
                    console.warn('Unable to fetch production history from Firebase', err);
                }
            }

            // Factory production aggregation
            const factoryAgg = {};
            productionHistory.forEach(entry => {
                const ts = entry?.timestamp || entry?.time || null;
                if (!isDateWithinRange(ts, fromDate, toDate)) return;
                const sizeId = entry.size || entry.size_id || entry.sizeId || entry.size_name;
                if (!sizeId) return;
                if (!factoryAgg[sizeId]) {
                    factoryAgg[sizeId] = {
                        sizeName: App.utils.resolveSizeName(sizeId),
                        totalBags: 0,
                        machines: new Set(),
                        stages: new Set(),
                        lastTimestamp: null
                    };
                }
                factoryAgg[sizeId].totalBags += Number(entry.bags) || 0;
                if (entry.machineName) factoryAgg[sizeId].machines.add(entry.machineName);
                if (entry.stage) factoryAgg[sizeId].stages.add(entry.stage);
                const parsedTs = parseAnyTimestamp(ts);
                if (parsedTs && (!factoryAgg[sizeId].lastTimestamp || parsedTs > factoryAgg[sizeId].lastTimestamp)) {
                    factoryAgg[sizeId].lastTimestamp = parsedTs;
                }
            });

            const factoryBody = document.querySelector('#elaborateFactoryTable tbody');
            factoryBody.innerHTML = '';
            const factoryEntries = Object.values(factoryAgg);
            if (!factoryEntries.length) {
                factoryBody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#6b7280;">No production entries for this range</td></tr>';
            } else {
                factoryEntries
                    .sort((a, b) => b.totalBags - a.totalBags)
                    .forEach(entry => {
                        const machines = Array.from(entry.machines).join(', ') || '-';
                        const stages = Array.from(entry.stages).join(', ') || '-';
                        const last = entry.lastTimestamp ? entry.lastTimestamp.toLocaleString() : '-';
                        const row = document.createElement('tr');
                        row.innerHTML = `<td>${entry.sizeName}</td><td>${entry.totalBags.toFixed(2)}</td><td>${stages}</td><td>${machines}</td><td>${last}</td>`;
                        factoryBody.appendChild(row);
                    });
            }

            // Purchase aggregation
            const purchases = await App.db.listInvoices('purchase');
            const purchaseAgg = {};
            purchases.forEach(inv => {
                if (!isDateWithinRange(inv.date, fromDate, toDate)) return;
                const normalizedLines = App.invoiceEngine.normalizeLines('purchase', inv.lines);
                normalizedLines.forEach(line => {
                    const sizeId = line.size_id || line.size || '';
                    if (!sizeId) return;
                    if (!purchaseAgg[sizeId]) {
                        purchaseAgg[sizeId] = {
                            sizeName: App.utils.resolveSizeName(sizeId),
                            total_kg: 0,
                            total_pkt: 0,
                            total_value: 0,
                            suppliers: new Set()
                        };
                    }
                    if ((line.unit_type || '').toUpperCase() === 'KG') purchaseAgg[sizeId].total_kg += line.qty || 0;
                    else purchaseAgg[sizeId].total_pkt += line.qty || 0;
                    purchaseAgg[sizeId].total_value += line.line_grand_total || 0;
                    const partyId = inv.partyId || inv.supplier_id;
                    if (partyId) {
                        const suppName = getPartyNameDisplay('purchase', partyId, 'Supplier');
                        purchaseAgg[sizeId].suppliers.add(suppName);
                    }
                });
            });

            const purchaseBody = document.querySelector('#elaboratePurchaseTable tbody');
            purchaseBody.innerHTML = '';
            const purchaseEntries = Object.values(purchaseAgg);
            if (!purchaseEntries.length) {
                purchaseBody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#6b7280;">No purchase entries for this range</td></tr>';
            } else {
                purchaseEntries
                    .sort((a, b) => b.total_value - a.total_value)
                    .forEach(entry => {
                        const supplierNames = Array.from(entry.suppliers).join(', ') || '-';
                        const row = document.createElement('tr');
                        row.innerHTML = `<td>${entry.sizeName}</td><td>${entry.total_kg.toFixed(2)}</td><td>${entry.total_pkt.toFixed(2)}</td><td class="currency">₹${entry.total_value.toFixed(2)}</td><td>${supplierNames}</td>`;
                        purchaseBody.appendChild(row);
                    });
            }

            // Stock snapshot - FROM LIVE INVENTORY (Root Path)
            const stockBody = document.querySelector('#elaborateStockTable tbody');
            stockBody.innerHTML = '';

            const inventory = App.state.inventory || {};
            const wireStage = inventory['Wire'] || {};
            const fgStage = inventory['Finished Goods'] || {};

            const allSizeIds = new Set([...Object.keys(wireStage), ...Object.keys(fgStage)]);

            if (allSizeIds.size === 0) {
                stockBody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:#6b7280;">No stock data available</td></tr>';
            } else {
                allSizeIds.forEach(sizeId => {
                    const sizeName = App.utils.resolveSizeName(sizeId);

                    const wireItem = wireStage[sizeId];
                    const wireQty = (typeof wireItem === 'object' ? wireItem.qty : parseFloat(wireItem)) || 0;

                    const fgItem = fgStage[sizeId];
                    const fgQty = (typeof fgItem === 'object' ? fgItem.qty : parseFloat(fgItem)) || 0;

                    if (wireQty === 0 && fgQty === 0) return;

                    const row = document.createElement('tr');
                    row.innerHTML = `<td>${sizeName}</td><td>${wireQty.toFixed(2)}</td><td>${fgQty.toFixed(2)}</td><td>Live</td>`;
                    stockBody.appendChild(row);
                });
            }

        } catch (error) {
            console.error('Error generating elaborate report:', error);
            alert('Error building elaborate report: ' + error.message);
        }
    }

    // ========== ACTIVITY LOGS ==========

    async function fetchActivityLogs(limit = 300) {
        if (!isConnected || typeof database === 'undefined') {
            return (App.state.activityLogs || []).slice(0, limit);
        }
        const snapshot = await database.ref('activityLogs').orderByChild('timestamp').limitToLast(limit).once('value');
        const logs = [];
        snapshot.forEach(child => {
            logs.push({
                id: child.key,
                ...(child.val() || {})
            });
        });
        return logs.sort((a, b) => {
            const aTime = parseAnyTimestamp(a.timestamp)?.getTime() || 0;
            const bTime = parseAnyTimestamp(b.timestamp)?.getTime() || 0;
            return bTime - aTime;
        });
    }

    async function generateActivityLogs(forceReload = false) {
        try {
            if (!activityLogsCache.length || forceReload) {
                let fetchedLogs = [];
                try {
                    fetchedLogs = await fetchActivityLogs(400);
                } catch (err) {
                    console.warn('Unable to fetch logs from server', err);
                }
                // Safe access to App.state.activityLogs
                const localLogs = (window.App && App.state && Array.isArray(App.state.activityLogs)) ? App.state.activityLogs.slice(0, 500) : [];
                const combined = [...fetchedLogs, ...localLogs];
                const seen = new Set();

                // Deduplicate and sort
                activityLogsCache = combined.filter(log => {
                    if (!log || !log.id) return false;
                    if (seen.has(log.id)) return false;
                    seen.add(log.id);
                    return true;
                }).sort((a, b) => {
                    const aTime = parseAnyTimestamp(a.timestamp)?.getTime() || 0;
                    const bTime = parseAnyTimestamp(b.timestamp)?.getTime() || 0;
                    return bTime - aTime;
                }).slice(0, 500);

                if (window.App && App.state) App.state.activityLogs = activityLogsCache.slice(0, 500);
            }
            const fromDate = document.getElementById('logsFromDate')?.value;
            const toDate = document.getElementById('logsToDate')?.value;
            const searchValue = (document.getElementById('logsSearch')?.value || '').toLowerCase();

            const hideNav = document.getElementById('logsHideNavigation')?.checked;
            // Navigation/report logs are no longer persisted, but keep the toggle for older history.
            const navActions = new Set([
                'Main Tab Switch',
                'Report Tab Switch',
                'AccessDenied',
                'Elaborate Report'
            ]);
            const filtered = activityLogsCache.filter((log) => {
                const inRange = isDateWithinRange(log.timestamp, fromDate, toDate);
                if (!inRange) return false;
                if (hideNav && navActions.has(log.action)) return false;
                if (!searchValue) return true;
                const haystack = [
                    log.user,
                    log.role,
                    log.action,
                    log.description,
                    JSON.stringify(log.details || {})
                ].join(' ').toLowerCase();
                return haystack.includes(searchValue);
            });

            const tbody = document.querySelector('#activityLogsTable tbody');
            if (!tbody) return;
            tbody.innerHTML = '';
            if (!filtered.length) {
                tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#6b7280;">No log entries for this selection</td></tr>';
                return;
            }
            filtered.slice(0, 400).forEach((log, index) => {
                const ts = parseAnyTimestamp(log.timestamp);

                // Format details nicely
                let detailsHtml = '';
                if (log.details && typeof log.details === 'object' && Object.keys(log.details).length > 0) {
                    const entries = Object.entries(log.details)
                        .filter(([k, v]) => k !== 'entityType' && k !== 'entityId' && k !== 'userId' && k !== 'role') // Hide redundant fields
                        .map(([k, v]) => `<span style="display:inline-block; margin-right:8px; background:rgba(0,0,0,0.03); padding:2px 6px; border-radius:4px;"><strong>${k}:</strong> ${v}</span>`)
                        .join('');
                    if (entries) detailsHtml = `<div style="margin-top:4px; font-size:0.85em; color:#555;">${entries}</div>`;
                } else if (log.extra && typeof log.extra === 'object') {
                    // Fallback for old logs
                    detailsHtml = `<div style="margin-top:4px; font-size:0.85em; color:#555;">${JSON.stringify(log.extra)}</div>`;
                }

                const row = document.createElement('tr');
                row.innerHTML = `<td>${index + 1}</td><td>${ts ? ts.toLocaleString() : '-'}</td><td>${log.user || '-'}</td><td>${log.role || '-'}</td><td>${log.action || '-'}</td><td>${log.description || ''}${detailsHtml}</td>`;
                tbody.appendChild(row);
            });
        } catch (error) {
            console.error('Error loading logs:', error);
            alert('Unable to load logs: ' + error.message);
        }
    }

    // ===== DELETE LOGS (Admin) =====
    function getMsForDateStart(dateStr) {
        // dateStr is YYYY-MM-DD
        if (!dateStr) return null;
        const d = new Date(`${dateStr}T00:00:00`);
        const ms = d.getTime();
        return Number.isFinite(ms) ? ms : null;
    }

    function setLogsDeleteStatus(msg, kind = 'info') {
        const el = document.getElementById('logsDeleteStatus');
        if (el) el.textContent = msg || '';
        if (window.App && App.ui && typeof App.ui.showToast === 'function' && msg) {
            const t = kind === 'danger' ? 'error' : kind === 'success' ? 'success' : kind === 'warn' ? 'warning' : 'info';
            App.ui.showToast(msg, t);
        }
    }

    async function deleteActivityLogsBeforeDate() {
        // Permission gate (best-effort)
        if (window.App && typeof App.hasPermission === 'function' && !App.hasPermission('manageMasters')) {
            setLogsDeleteStatus('You do not have permission to delete logs.', 'danger');
            return;
        }

        const dateStr = document.getElementById('logsDeleteBeforeDate')?.value || '';
        const cutoffMs = getMsForDateStart(dateStr);
        if (!cutoffMs) {
            setLogsDeleteStatus('Select a valid cutoff date first.', 'warn');
            return;
        }

        if (typeof database === 'undefined' || !database) {
            setLogsDeleteStatus('Firebase not initialized. Cannot delete logs.', 'danger');
            return;
        }

        // Delete strictly BEFORE this date (00:00)
        const endIso = new Date(cutoffMs - 1).toISOString();

        const proceed = confirm(
            'DELETE ACTIVITY LOGS\n\n' +
            `This will permanently delete all action logs with timestamp before:\n${dateStr} (start of day)\n\n` +
            'This cannot be undone. Make sure you have a backup/export if needed.\n\nProceed?'
        );
        if (!proceed) return;

        const btn = document.getElementById('deleteLogsBeforeBtn');
        if (btn) btn.disabled = true;
        setLogsDeleteStatus('Deleting logs… please wait.', 'info');

        let deleted = 0;
        try {
            // Batch delete to avoid payload limits
            // Loop until the query returns no more children
            while (true) {
                const snap = await database
                    .ref('activityLogs')
                    .orderByChild('timestamp')
                    .endAt(endIso)
                    .limitToFirst(500)
                    .once('value');

                const keys = [];
                snap.forEach((child) => { keys.push(child.key); });
                if (!keys.length) break;

                const updates = {};
                keys.forEach((k) => { updates[`activityLogs/${k}`] = null; });
                await database.ref().update(updates);

                deleted += keys.length;
                setLogsDeleteStatus(`Deleted ${deleted} log(s)…`, 'info');
            }

            // Clear memory caches everywhere
            const keep = (log) => {
                const ts = window.parseAnyTimestamp ? parseAnyTimestamp(log?.timestamp) : (log?.timestamp ? new Date(log.timestamp) : null);
                const ms = ts ? ts.getTime() : null;
                return ms !== null && ms >= cutoffMs;
            };

            if (window.App && App.state && Array.isArray(App.state.activityLogs)) {
                App.state.activityLogs = App.state.activityLogs.filter(keep).slice(0, 500);
            }
            if (typeof window.activityLogsCache !== 'undefined' && Array.isArray(window.activityLogsCache)) {
                window.activityLogsCache = window.activityLogsCache.filter(keep).slice(0, 500);
            }
            // Some modules refer to `activityLogsCache` without `window.`
            try {
                // eslint-disable-next-line no-undef
                if (typeof activityLogsCache !== 'undefined' && Array.isArray(activityLogsCache)) {
                    // eslint-disable-next-line no-undef
                    activityLogsCache = activityLogsCache.filter(keep).slice(0, 500);
                }
            } catch (_) { }

            setLogsDeleteStatus(`Done. Deleted ${deleted} log(s) before ${dateStr}.`, 'success');
            try { await generateActivityLogs(true); } catch (_) { }
        } catch (err) {
            console.error('Delete logs failed', err);
            setLogsDeleteStatus(`Delete failed: ${err?.message || err}`, 'danger');
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    window.deleteActivityLogsBeforeDate = deleteActivityLogsBeforeDate;

    // ========== P&L REPORTS ==========

    async function generatePLReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;
            const sales = await getReportInvoices('sales');
            const purchases = await getReportInvoices('purchase');

            let totalSales = 0;
            let totalPurchases = 0;

            sales.forEach(inv => {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) return;
                const totals = computeInvoiceTotalsForReport(inv, 'sales');
                totalSales += totals.grand;
            });

            purchases.forEach(inv => {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) return;
                const normalizedLines = App.invoiceEngine.normalizeLines('purchase', inv.lines);
                normalizedLines.forEach(line => {
                    if ((line.category || '').trim() === 'P E') return;
                    totalPurchases += Number(line.line_grand_total || 0);
                });
            });

            const net = totalSales - totalPurchases;

            const tbody = document.querySelector('#plTable tbody');
            tbody.innerHTML = `
                <tr><td>Total Sales (Including All Taxes)</td><td style="text-align: right;" class="currency">₹${totalSales.toFixed(2)}</td></tr>
                <tr><td>Total Purchases (Excluding P E Category)</td><td style="text-align: right;" class="currency">₹${totalPurchases.toFixed(2)}</td></tr>
            `;
            document.getElementById('plNetResult').textContent = `₹${net.toFixed(2)}`;
        } catch (error) {
            console.error("Error generating P&L report:", error);
            alert('Error generating report: ' + error.message);
        }
    }

    /**
     * Override Actual Cost vs Tax P&L to EXCLUDE "P E" purchase lines
     * - Sums sales as before (actual + tax)
     * - For purchases, sums only non-PE lines split into actual (before tax) and tax
     */
    async function generatePLTaxReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;
            const sales = await App.db.listInvoices('sales');
            const purchases = await App.db.listInvoices('purchase');

            let totalSales = 0, totalSalesTax = 0;
            let totalPurchase = 0, totalPurchaseTax = 0;

            for (const inv of sales) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const lineTax = Number(inv.invoice_line_tax_total || 0);
                const invTax = Number(inv.invoice_tax || 0);
                const grand = Number(inv.invoice_grand_total || 0);
                totalSalesTax += (lineTax + invTax);
                totalSales += (grand - (lineTax + invTax));
            }

            for (const inv of purchases) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const normalizedLines = App.invoiceEngine.normalizeLines('purchase', inv.lines);
                for (const line of normalizedLines) {
                    const cat = (line.category || '').trim();
                    if (cat === 'P E') continue;
                    totalPurchase += Number(line.line_total_before_tax || 0);
                    totalPurchaseTax += Number(line.line_tax_total || 0);
                }
            }

            const net = (totalSales - totalPurchase);

            const tbody = document.querySelector('#plTaxTable tbody');
            tbody.innerHTML = `
                <tr><td>Total Sales (Actual Cost)</td><td style="text-align: right;" class="currency">₹${totalSales.toFixed(2)}</td></tr>
                <tr><td>Total Sales Taxes</td><td style="text-align: right;" class="currency">₹${totalSalesTax.toFixed(2)}</td></tr>
                <tr><td>Total Purchases (Actual Cost, Excl. P E)</td><td style="text-align: right;" class="currency">₹${totalPurchase.toFixed(2)}</td></tr>
                <tr><td>Total Purchase Taxes (Excl. P E)</td><td style="text-align: right;" class="currency">₹${totalPurchaseTax.toFixed(2)}</td></tr>
            `;
            document.getElementById('plTaxNetResult').textContent = `₹${net.toFixed(2)}`;
        } catch (error) {
            console.error("Error generating P&L tax report:", error);
            alert('Error generating report: ' + error.message);
        }
    }

    async function generateGSTReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;
            const sales = await getReportInvoices('sales');
            const purchases = await getReportInvoices('purchase');

            let totalSalesLineTax = 0;
            let totalPurchaseLineTax = 0;

            // Total Sales (only line tax)
            for (const inv of sales) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const totals = computeInvoiceTotalsForReport(inv, 'sales');
                totalSalesLineTax += Number(totals.lineTax || 0);
            }

            // Total Purchases (only line tax) excluding P E category
            for (const inv of purchases) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const normalizedLines = App.invoiceEngine.normalizeLines('purchase', inv.lines);
                normalizedLines.forEach(line => {
                    if ((line.category || '').trim() === 'P E') return;
                    totalPurchaseLineTax += Number(line.line_tax_total || 0);
                });
            }

            const netGST = totalSalesLineTax - totalPurchaseLineTax;

            const tbody = document.querySelector('#gstTable tbody');
            tbody.innerHTML = `
                <tr><td>Total Sales Line Tax</td><td style="text-align: right;" class="currency">₹${totalSalesLineTax.toFixed(2)}</td></tr>
                <tr><td>Total Purchase Line Tax (Excluding P E)</td><td style="text-align: right;" class="currency">₹${totalPurchaseLineTax.toFixed(2)}</td></tr>
            `;
            document.getElementById('gstNetResult').textContent = `₹${netGST.toFixed(2)}`;
        } catch (error) {
            console.error("Error generating GST report:", error);
            alert('Error generating report: ' + error.message);
        }
    }

    // ========== CATEGORY-WISE PURCHASE FILTER ==========
    async function filterPurchaseByCategory() {
        App.invoiceEngine.renderInvoiceTable('purchase');
    }

    // ========== MASTERS REPORT ==========

    async function generateMastersReport() {
        try {
            const fromDate = document.getElementById('reportCommonFromDate').value;
            const toDate = document.getElementById('reportCommonToDate').value;

            const sales = await getReportInvoices('sales');
            const purchases = await getReportInvoices('purchase');

            let totalSaleAmount = 0;      // qty * rate - disc (excluding line tax) for sales
            let totalPurchaseAmount = 0;  // qty * rate - disc (excluding line tax) for purchases
            let totalSalesInvoiceTax = 0;
            let totalPurchaseInvoiceTax = 0;
            let totalSalesLineTax = 0;
            let totalPurchaseLineTax = 0;

            // Process sales invoices
            for (const inv of sales) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const totals = computeInvoiceTotalsForReport(inv, 'sales');
                totalSaleAmount += totals.subtotal;
                totalSalesLineTax += totals.lineTax;
                totalSalesInvoiceTax += totals.invoiceTax;
            }

            // Process purchase invoices
            for (const inv of purchases) {
                if ((fromDate && inv.date < fromDate) || (toDate && inv.date > toDate)) continue;
                const totals = computeInvoiceTotalsForReport(inv, 'purchase');
                totalPurchaseAmount += totals.subtotal;
                totalPurchaseLineTax += totals.lineTax;
                totalPurchaseInvoiceTax += totals.invoiceTax;
            }

            const tbody = document.querySelector('#mastersTable tbody');
            tbody.innerHTML = `
                <tr><td>Total Sales Amount (Excl. Line Tax)</td><td style="text-align: right;" class="currency">₹${totalSaleAmount.toFixed(2)}</td></tr>
                <tr><td>Total Purchase Amount (Excl. Line Tax)</td><td style="text-align: right;" class="currency">₹${totalPurchaseAmount.toFixed(2)}</td></tr>
                <tr><td>Total Sales Invoice Tax</td><td style="text-align: right;" class="currency">₹${totalSalesInvoiceTax.toFixed(2)}</td></tr>
                <tr><td>Total Purchase Invoice Tax</td><td style="text-align: right;" class="currency">₹${totalPurchaseInvoiceTax.toFixed(2)}</td></tr>
                <tr><td>Total Sales Line Tax</td><td style="text-align: right;" class="currency">₹${totalSalesLineTax.toFixed(2)}</td></tr>
                <tr><td>Total Purchase Line Tax</td><td style="text-align: right;" class="currency">₹${totalPurchaseLineTax.toFixed(2)}</td></tr>
            `;
        } catch (error) {
            console.error("Error generating masters report:", error);
            alert('Error generating report: ' + error.message);
        }
    }

    // Export functions to global window object
    window.generateSizewiseReport = generateSizewiseReport;
    window.renderSizewiseSalesTable = renderSizewiseSalesTable;
    window.applySizewiseSalesFilter = applySizewiseSalesFilter;
    window.generateSizewisePurchaseReport = generateSizewisePurchaseReport;
    window.renderSizewisePurchaseTable = renderSizewisePurchaseTable;
    window.applySizewisePurchaseFilter = applySizewisePurchaseFilter;
    window.generateCustomerwiseReport = generateCustomerwiseReport;
    window.generateBusinessIntelligenceReport = generateBusinessIntelligenceReport;
    window.generateElaborateReport = generateElaborateReport;
    window.fetchActivityLogs = fetchActivityLogs;
    window.generateActivityLogs = generateActivityLogs;
    window.generatePLReport = generatePLReport;
    window.generatePLTaxReport = generatePLTaxReport;
    window.generateGSTReport = generateGSTReport;
    window.filterPurchaseByCategory = filterPurchaseByCategory;
    window.generateMastersReport = generateMastersReport;
    window.generateAllReports = generateAllReports;

})();
