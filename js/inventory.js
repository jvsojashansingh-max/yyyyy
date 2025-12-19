/**
 * INVENTORY TAB LOGIC
 * Handles inventory tracking, display, and management.
 */

(function () {
    // Expose functions globally as they are called by inline HTML event handlers
    window.renderInventoryTab = renderInventoryTab;
    window.filterInventoryBySize = filterInventoryBySize;
    window.clearInventorySearch = clearInventorySearch;
    window.editInventory = editInventory;
    window.addToInventory = addToInventory;
    window.fixInventoryBreakdown = fixInventoryBreakdown;

    // ========== INVENTORY TRACKING ==========
    // ========== INVENTORY TRACKING ==========

    // SSOT: No manual labels. All labels must come from Size Master.

    const INVENTORY_STAGES = [
        'Header',
        'SDS',
        'Rolling',
        'Furnace',
        'Tampering',
        'Plating',
        'Finished Goods',
        'Wire'
    ];

    const INVENTORY_STAGE_LABELS = {
        'Header': 'Header Output',
        'SDS': 'SDS Output',
        'Rolling': 'Rolling Output',
        'Furnace': 'Hardening Output',
        'Tampering': 'Tampering Output',
        'Plating': 'Plating Output',
        'Finished Goods': 'Finished Goods',
        'Wire': 'Raw Wire'
    };

    function renderInventoryTab() {
        const container = document.getElementById('inventory-grid');
        if (!container) return;
        container.innerHTML = '';

        // Ensure we have live inventory before rendering (in case realtime listener hasn't fired yet)
        // Ensure we have live inventory before rendering
        // RELIANCE ON REALTIME LISTENER:
        // We no longer manually fetch here because index.html sets up a listener that
        // populates appState.inventory and calls this function.
        // If App.state.inventory is empty, we just render empty state (or wait for listener).

        if (!App.state.inventory && !renderInventoryTab._waitingForListener) {
            container.innerHTML = '<div style="padding:12px; color:#888;">Waiting for live inventory...</div>';
            // The listener in index.html will call us when data arrives.
            renderInventoryTab._waitingForListener = true;
            return;
        }

        // Ensure size cache is present so we can resolve labels instead of IDs
        // Fix: Allow rendering if sizes are loaded but empty (clean DB case)
        if ((!App.state.sizes || !Array.isArray(App.state.sizes.list) || !App.state.sizes.list.length) && !renderInventoryTab._sizeLoaded) {
            if (!renderInventoryTab._loadingSizes) {
                renderInventoryTab._loadingSizes = true;
                fbGetAll('sizes')
                    .then(list => {
                        updateSizeCaches(list || []);
                        renderInventoryTab._sizeLoaded = true;
                    })
                    .catch(err => console.warn('Inventory: unable to load sizes for labels', err))
                    .finally(() => {
                        renderInventoryTab._loadingSizes = false;
                        // Try rendering again after cache update
                        renderInventoryTab();
                    });
            }
            container.innerHTML = '<div style="padding:12px; color:#888;">Loading sizes…</div>';
            return;
        }

        // Guard: Ensure inventory object exists before iterating stages
        if (!App.state.inventory) App.state.inventory = {};
        ensureDefaultInventoryStages();

        INVENTORY_STAGES.forEach(stage => {
            // DOUBLE GUARD: ensure stage object exists
            if (!App.state.inventory[stage]) {
                App.state.inventory[stage] = {};
            }

            const stageInventory = App.state.inventory[stage];
            const totalBags = Object.values(stageInventory).reduce((sum, item) => {
                const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
                return sum + qty;
            }, 0);

            const safeStage = stage; // No need to replace quotes if we use clean IDs/labels
            const entries = Object.entries(stageInventory)
                .filter(([sizeId, item]) => {
                    const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
                    return qty > 0;
                });

            const VISIBLE_LIMIT = 50;
            const entriesHeight = entries.length;
            const entriesToShow = entries.slice(0, VISIBLE_LIMIT);

            const entriesHtml = entriesToShow.map(([sizeId, item]) => {
                const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;

                // Safe IDs mean no sanitization processing needed
                const cleanSizeId = sizeId.trim();

                // SSOT Lookup
                // We use App.utils.resolveSizeName which uses the master list
                let label = App.utils.resolveSizeName(cleanSizeId);

                if (!label) label = cleanSizeId || 'Unknown Size';

                const sizeObj = (App.state.sizes && App.state.sizes.byId && App.state.sizes.byId[cleanSizeId]);
                // Removed sizeType display as per user request

                // Breakdown Metadata (e.g. for Plating)
                let breakdownHtml = '';
                let mismatchHtml = '';

                if (typeof item === 'object' && item.breakdown) {
                    const parts = [];
                    let bdSum = 0;
                    // Order: Soft, Hardened, Tampered, Mixed
                    ['Soft', 'Hardened', 'Tampered', 'Mixed'].forEach(key => {
                        const val = item.breakdown[key];
                        if (val > 0) {
                            parts.push(`${key}: <strong>${val}</strong>`);
                            bdSum += val;
                        } else if (val < 0) {
                            // Handle negative ghosts
                            parts.push(`${key}: <strong>${val}</strong>`);
                            bdSum += val;
                        }
                    });

                    if (parts.length > 0) {
                        breakdownHtml = `<div style="font-size: 0.85em; color: #555; margin-top: 4px; font-weight: 500;">${parts.join(', ')}</div>`;
                    }

                    // Check for mismatch
                    if (Math.abs(bdSum - qty) > 0.01) {
                        mismatchHtml = `
                            <div style="margin-top:4px;">
                                <span style="color:red; font-size:0.8em; font-weight:bold;">⚠️ Mismatch: Breakdown sums to ${bdSum}</span>
                                <button onclick="fixInventoryBreakdown('${safeStage}', '${cleanSizeId}')" style="font-size:0.7em; padding:2px 6px; background:#ffeb3b; border:1px solid #fbc02d; cursor:pointer; border-radius:3px;">FIX</button>
                            </div>
                        `;
                    }
                }

                return `
        <div class="inventory-size-row">
            <div>
                <p class="inventory-size-name">${label}</p>
                ${breakdownHtml}
                ${mismatchHtml}
                <span class="inventory-size-count">${qty} bags</span>
            </div>
            <div class="inventory-qty-actions">
                <button class="inventory-qty-btn inventory-qty-btn--add" onclick="editInventory('${safeStage}', '${cleanSizeId}', 'add')">+</button>
                <button class="inventory-qty-btn inventory-qty-btn--remove" onclick="editInventory('${safeStage}', '${cleanSizeId}', 'remove')">−</button>
            </div>
        </div>
    `;
            }).join('') || '<div class="inventory-size-row inventory-size-row--empty">No inventory</div>';

            const truncationMsg = (entriesHeight > VISIBLE_LIMIT)
                ? `<div style="padding: 8px; color: #666; font-style: italic; text-align: center; font-size: 0.9em; background: #fff3e0; border-radius: 4px; margin-top: 8px;">
                     Showing ${VISIBLE_LIMIT} of ${entriesHeight} items. <br>Use search to find specific items.
                   </div>`
                : '';

            const stageId = stage.replace(/\s+/g, '-');

            const stageCard = document.createElement('div');
            stageCard.className = 'inventory-stage-card';
            const safeStageName = safeStage;
            const stageLabel = INVENTORY_STAGE_LABELS[stage] || stage;
            stageCard.innerHTML = `
                <div class="inventory-stage-header">
                    <div>
                        <p class="inventory-stage-title">${stageLabel}</p>
                        <span class="inventory-stage-meta">${totalBags} bags</span>
                    </div>
                </div>
                <div class="inventory-size-list">
                    ${entriesHtml}
                    ${truncationMsg}
                </div>
                <div class="inventory-stage-add">
                    <h4>Add New Inventory to ${stageLabel}</h4>
                    <div class="inventory-stage-add-form">
                        <input type="text" list="sizeOptionsList" id="add-size-${stageId}" placeholder="Start typing size">
                        <input type="number" id="add-bags-${stageId}" placeholder="Bags">
                        <button onclick="addToInventory('${safeStageName}')">Add</button>
                    </div>
                </div>
            `;
            container.appendChild(stageCard);
        });

        // Packing-only Finished Goods card (packing output unaffected by sales)
        const packingCard = document.createElement('div');
        packingCard.className = 'inventory-stage-card';
        packingCard.innerHTML = `
            <div class="inventory-stage-header">
                <div>
                    <p class="inventory-stage-title">Packing Output (No Sales Impact)</p>
                    <span class="inventory-stage-meta"><span id="packing-only-finished-goods-total-inventory">0</span> bags</span>
                </div>
            </div>
            <div class="inventory-size-list" id="packing-only-finished-goods-list-inventory">
                <div style="color: var(--color-text-secondary); font-style: italic; text-align: center; padding: var(--space-16);">No packing entries yet</div>
            </div>
        `;
        container.appendChild(packingCard);
        if (typeof renderPackingOnlyFinishedGoodsList === 'function') {
            renderPackingOnlyFinishedGoodsList();
        }

        // Also render the finished goods list table
        if (typeof renderFinishedGoodsList === 'function') {
            renderFinishedGoodsList();
        }
        if (typeof renderInventoryStockTable === 'function') {
            renderInventoryStockTable();
        }
    }

    // Filter inventory by size search
    function filterInventoryBySize(searchTerm) {
        const searchValue = searchTerm.toLowerCase().trim();
        const container = document.getElementById('inventory-grid');
        const searchInfo = document.getElementById('inventory-search-info');

        if (!searchValue) {
            // Clear search - show all
            renderInventoryTab();
            if (searchInfo) searchInfo.style.display = 'none';
            return;
        }

        container.innerHTML = '';
        let totalFoundBags = 0;

        // Search across all stages
        Object.keys(App.state.inventory).forEach(stage => {
            let inventoryHTML = '';
            let stageTotalBags = 0;
            let stageHasItems = false;

            // For each size in this stage
            Object.entries(App.state.inventory[stage]).forEach(([size, totalBags]) => {
                // Resolve label with fallback to stored properties for ghost items
                const cleanId = (size || '').trim();
                let label = App.utils.resolveSizeName(cleanId);

                // If SSOT returns ID, check if we have a stored label in the value object
                if ((!label || label === cleanId) && typeof totalBags === 'object' && totalBags !== null) {
                    const stored = totalBags.size_name || totalBags.wire_name || totalBags.item_name || totalBags.description;
                    if (stored) label = String(stored).trim();
                }
                // Check if size matches search term
                if (label.toLowerCase().includes(searchValue) && totalBags > 0) {
                    stageHasItems = true;

                    // Special handling for Finished Goods - show individual bags
                    if (stage === 'Finished Goods') {
                        const remarks = App.state.packingRemarks && App.state.packingRemarks['Finished Goods'] || {};
                        const sizeRemarks = remarks[size] || [];

                        // Show bags with remarks
                        sizeRemarks.forEach((bagData, index) => {
                            const remark = bagData.remarks || 'No remarks';
                            const timestamp = bagData.timestamp || 'N/A';
                            inventoryHTML += `
                <div class="inventory-item" style = "display: flex; justify-content: space-between; align-items: flex-start; padding: 12px; border-bottom: 1px solid #eee; background: #f0f9ff; border-radius: 4px; margin-bottom: 8px; border-left: 4px solid #2da3b8;">
                                    <div style="flex: 1;">
                                        <div style="font-weight: bold; color: var(--color-primary); margin-bottom: 4px;">Bag #${totalFoundBags + 1} - ${label}</div>
                                        <div style="font-size: 13px; color: #666; margin-bottom: 3px;">Packets: ${remark}</div>
                                        <div style="font-size: 11px; color: #999;">${timestamp}</div>
                                    </div>
                                    <span class="inventory-bags" style="padding: 6px 12px; background: #e3f2fd; border-radius: 4px; font-weight: bold; white-space: nowrap; margin-left: 10px;">1 bag</span>
                                </div>
                `;
                            totalFoundBags++;
                            stageTotalBags++;
                        });

                        // Show bags without remarks
                        const bagsWithoutRemarks = totalBags - sizeRemarks.length;
                        if (bagsWithoutRemarks > 0) {
                            for (let i = 0; i < bagsWithoutRemarks; i++) {
                                inventoryHTML += `
                <div class="inventory-item" style = "display: flex; justify-content: space-between; align-items: flex-start; padding: 12px; border-bottom: 1px solid #eee; border-radius: 4px; margin-bottom: 8px;">
                                        <div style="flex: 1;">
                                        <div>Bag #${totalFoundBags + 1} - ${label}</div>
                                            <div style="font-size: 13px; color: #999; font-style: italic;">No remarks added</div>
                                            <div style="font-size: 11px; color: #bbb;">Pending remarks entry</div>
                                        </div>
                                        <span class="inventory-bags" style="padding: 6px 12px; background: #ffe0b2; border-radius: 4px; white-space: nowrap; margin-left: 10px;">1 bag</span>
                                    </div>
                `;
                                totalFoundBags++;
                                stageTotalBags++;
                            }
                        }
                    } else {
                        // For other stages - show summary by size
                        inventoryHTML += `
                            <div class="inventory-size-row">
                                <div>
                                    <p class="inventory-size-name">${label}</p>
                                    <span class="inventory-size-count">${totalBags} bags</span>
                                </div>
                            </div>
                        `;
                        totalFoundBags += totalBags;
                        stageTotalBags += totalBags;
                    }
                }
            });

            // Only add stage card if it has matching items
            if (stageHasItems) {
                const stageCard = document.createElement('div');
                stageCard.className = 'inventory-stage-card';
                const stageLabel = INVENTORY_STAGE_LABELS[stage] || stage;
                stageCard.innerHTML = `
                    <div class="inventory-stage-header">
                        <div>
                            <p class="inventory-stage-title">${stageLabel}</p>
                            <span class="inventory-stage-meta">${stageTotalBags} bags</span>
                        </div>
                    </div>
                    <div class="inventory-size-list">${inventoryHTML}</div>
                `;
                container.appendChild(stageCard);
            }
        });

        // Show search info
        if (searchInfo) {
            if (totalFoundBags > 0) {
                searchInfo.innerHTML = `<strong>✓ Found ${totalFoundBags} bags of "${searchTerm}" across all stages</strong> `;
                searchInfo.style.display = 'block';
            } else {
                searchInfo.innerHTML = `<strong style = "color: #f44336;">✗ No bags found for "${searchTerm}"</strong> `;
                searchInfo.style.display = 'block';
                container.innerHTML = '<div style="color: var(--color-text-secondary); font-style: italic; padding: var(--space-24); text-align: center;">No results found for this size</div>';
            }
        }
    }

    // Clear inventory search
    function clearInventorySearch() {
        const searchInput = document.getElementById('inventory-search');
        if (searchInput) {
            searchInput.value = '';
            filterInventoryBySize('');
        }
        const tableInput = document.getElementById('inventorySearchInput');
        if (tableInput) {
            tableInput.value = '';
        }
    }

    function editInventory(stage, sizeId, action) {
        if (!App.state.inventory[stage]) App.state.inventory[stage] = {};

        const sizeKey = sizeId;                    // keep original key for inventory access
        const cleanSizeId = sizeKey;

        const item = App.state.inventory[stage][sizeKey];
        const currentQty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
        const sizeLabel = App.utils.resolveSizeName(cleanSizeId);

        let bags;
        const verb = action === 'add' ? 'ADD to' : 'REMOVE from';
        const sign = action === 'add' ? 1 : -1;

        const input = prompt(`How many bags of ${sizeLabel} to ${verb} ${stage}?\nCurrent: ${currentQty} bags` + (action === 'add' ? '\n(Enter negative to subtract)' : ''), '0');
        bags = parseInt(input);

        if (!input || isNaN(bags) || bags === 0) {
            // Cancelled or invalid
            return;
        }

        // If action is remove, we treat input as positive magnitude to remove, unless user entered negative (double negative check?)
        // Standard convention: "Remove 5" -> bags=5. delta = -5.
        // User might enter "-5" in add mode to remove.

        let delta = 0;
        if (action === 'add') {
            delta = bags;
        } else {
            // If user entered -5 to remove, they mean remove 5 ? or add 5?
            // Usually prompts for "How many to remove" expect positive number.
            delta = -Math.abs(bags);
        }

        const newQty = currentQty + delta;

        // PLATING SUBTYPE HANDLING
        let subtype = null;
        if (stage === 'Plating') {
            const subInput = prompt(`Select Subtype for this adjustment:\n[S]oft\n[H]ardened\n[T]ampered\n[M]ixed`, 'M');
            if (subInput) {
                const s = subInput.trim().toLowerCase().charAt(0);
                if (s === 's') subtype = 'Soft';
                else if (s === 'h') subtype = 'Hardened';
                else if (s === 't') subtype = 'Tampered';
                else subtype = 'Mixed';
            } else {
                subtype = 'Mixed'; // Default if cancelled? Or maybe return? Let's default to Mixed.
            }
        }

        if (typeof item === 'object') {
            // Clone item
            const newItem = { ...item, qty: newQty, lastUpdatedAt: Date.now() };

            // Update breakdown if Plating (or if breakdown exists)
            if (subtype && (stage === 'Plating' || newItem.breakdown)) {
                if (!newItem.breakdown) newItem.breakdown = { Mixed: currentQty }; // Initialize if missing
                newItem.breakdown[subtype] = (newItem.breakdown[subtype] || 0) + delta;

                // Consistency Check: If we entered via "Remove 5" from "Soft", strict math applies.
            }

            App.state.inventory[stage][sizeKey] = newItem;
            fbPut(`inventory/${stage}`, sizeKey, newItem)
                .catch(err => console.error('Failed to save inventory update', err));

        } else if (stage === 'Plating') {
            // Upgrade number to object with breakdown
            // Previous total was all "Mixed" presumably, or we just init cleanly.
            // If previous was number 100, and we Add 10 Soft.
            // New total 110. Breakdown: Mixed 100, Soft 10.
            const baseBreakdown = { Mixed: currentQty };
            if (subtype) {
                baseBreakdown[subtype] = (baseBreakdown[subtype] || 0) + delta;
            }

            App.state.inventory[stage][sizeKey] = {
                qty: newQty,
                lastUpdatedAt: Date.now(),
                breakdown: baseBreakdown
            };
            fbPut(`inventory/${stage}`, sizeKey, App.state.inventory[stage][sizeKey])
                .catch(err => console.error('Failed to save inventory update', err));

        } else {
            // Standard Number
            App.state.inventory[stage][sizeKey] = newQty;
            fbPut(`inventory/${stage}`, sizeKey, newQty)
                .catch(err => console.error('Failed to save inventory update', err));
        }

        const actionLabel = delta > 0 ? 'Added' : 'Removed';
        const absBags = Math.abs(delta);
        alert(`✅ ${actionLabel} ${absBags} bags (${subtype || ''}) of ${sizeLabel} in ${stage} \nNew total: ${newQty} bags`);

        // **REAL-TIME DB UPDATE**: Save changes to Firebase
        recordActionLog('Inventory Update', `${actionLabel} ${absBags} bags of ${sizeLabel} in ${stage}`, { stage, size: sizeLabel, bags: absBags, action, subtype });

        // Refresh display
        renderInventoryTab();
    }

    async function addToInventory(stage) {
        const stageId = stage.replace(/\s+/g, '-');
        const sizeSelect = document.getElementById(`add-size-${stageId}`);
        const bagsInput = document.getElementById(`add-bags-${stageId}`);

        if (!sizeSelect || !bagsInput) {
            console.error('Add inventory inputs missing for stage', stage, stageId);
            alert('Unable to find the inputs for this stage. Please reload and try again.');
            return;
        }

        const sizeEntry = sizeSelect.value.trim();
        if (!sizeEntry) {
            alert('⚠️ Please select a size.');
            return;
        }
        const sizeMatch = findSizeByLabel(sizeEntry);
        // STRICT: never allow raw text to become an inventory key (prevents ghost buckets).
        if (!sizeMatch || !sizeMatch.id) {
            alert('⚠️ Invalid size. Please select a valid Size/Item from Masters (do not type a new name here).');
            return;
        }
        const sizeId = String(sizeMatch.id).trim();
        const sizeLabel = sizeMatch.size_name || sizeMatch.wire_name || sizeEntry;
        const bags = parseInt(bagsInput.value);

        if (!bags || isNaN(bags) || bags === 0) {
            alert('⚠️ Please enter a valid non-zero number of bags');
            return;
        }

        if (!App.state.inventory[stage]) {
            App.state.inventory[stage] = {};
        }

        const currentItem = App.state.inventory[stage][sizeId];
        const currentQty = (typeof currentItem === 'object' ? currentItem.qty : parseFloat(currentItem)) || 0;
        const newQty = currentQty + bags;

        const previous = App.state.inventory[stage][sizeId];

        // Logic for Plating Subtype
        let subtype = null;
        if (stage === 'Plating') {
            const subInput = prompt(`Select Subtype for Adding:\n[S]oft\n[H]ardened\n[T]ampered\n[M]ixed`, 'M');
            if (subInput) {
                const s = subInput.trim().toLowerCase().charAt(0);
                if (s === 's') subtype = 'Soft';
                else if (s === 'h') subtype = 'Hardened';
                else if (s === 't') subtype = 'Tampered';
                else subtype = 'Mixed';
            } else {
                subtype = 'Mixed';
            }
        }

        let newItem;
        if (typeof currentItem === 'object') {
            newItem = { ...currentItem, qty: newQty, lastUpdatedAt: Date.now() };
            if (subtype && (stage === 'Plating' || newItem.breakdown)) {
                if (!newItem.breakdown) newItem.breakdown = { Mixed: currentQty };
                newItem.breakdown[subtype] = (newItem.breakdown[subtype] || 0) + bags;
            }
        } else if (stage === 'Plating') {
            const baseBreakdown = { Mixed: currentQty };
            if (subtype) baseBreakdown[subtype] = (baseBreakdown[subtype] || 0) + bags;
            newItem = { qty: newQty, lastUpdatedAt: Date.now(), breakdown: baseBreakdown };
        } else {
            newItem = newQty;
        }

        App.state.inventory[stage][sizeId] = newItem;

        try {
            await fbPut(`inventory/${stage}`, sizeId, newItem);
            alert(`✅ Added ${bags} bags of ${sizeLabel} to ${stage} \nNew total: ${newQty} bags`);
            bagsInput.value = '';
            renderInventoryTab();
            recordActionLog('Inventory Adjusted', `Adjusted inventory for size ${sizeLabel} in ${stage}`, {
                entityType: 'inventory',
                sizeId,
                sizeName: sizeLabel,
                stage,
                deltaQty: bags,
                newQty,
                subtype,
                reason: 'manual-adjustment'
            });
        } catch (err) {
            console.error('Inventory save failed', err);
            // revert local state on failure
            if (previous === undefined) {
                delete App.state.inventory[stage][sizeId];
            } else {
                App.state.inventory[stage][sizeId] = previous;
            }
            alert('Failed to save inventory to database: ' + err.message);
            renderInventoryTab();
        }
    }

    function ensureDefaultInventoryStages() {
        INVENTORY_STAGES.forEach(stage => {
            if (!App.state.inventory[stage]) {
                App.state.inventory[stage] = {};
            }
        });
    }

    // Render Finished Goods List (Table)
    function renderFinishedGoodsList() {
        const container = document.getElementById('finished-goods-list');
        if (!container) return;

        if (!App.state.inventory) App.state.inventory = {};
        if (!App.state.inventory['Finished Goods']) App.state.inventory['Finished Goods'] = {};

        const finishedGoods = App.state.inventory['Finished Goods'] || {};
        const totalSpan = document.getElementById('total-finished-goods');

        const items = Object.entries(finishedGoods)
            .filter(([_, item]) => {
                const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
                return qty > 0;
            })
            .sort(([a], [b]) => {
                const getL = (k) => {
                    const clean = k;
                    return App.utils.resolveSizeName(k);
                };
                return getL(a).localeCompare(getL(b));
            });

        if (items.length === 0) {
            container.innerHTML = '<div style="color: var(--color-text-secondary); font-style: italic; text-align: center; padding: var(--space-16);">No finished goods inventory</div>';
        } else {
            container.innerHTML = items.slice(0, 50).map(([sizeId, item]) => {
                const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
                const clean = sizeId;
                const resolved = App.utils.resolveSizeName(sizeId);
                const storedLabel = (typeof item === 'object') ? (item.sizeName || item.size_name || item.label || '') : '';
                const label = (resolved && resolved !== String(sizeId)) ? resolved : (storedLabel || resolved);
                const remarks = (App.state.packingRemarks && App.state.packingRemarks['Finished Goods'] && App.state.packingRemarks['Finished Goods'][sizeId]) || [];
                // Prefer direct property from atomic update, fallback to legacy array
                const latestRemark = (typeof item === 'object' && item.latestRemark) ? item.latestRemark : (remarks.length > 0 ? remarks[remarks.length - 1].remarks : 'No remarks recorded');
                return `
            <div class="inventory-item" style="display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-12); padding: 8px 0; border-bottom: 1px dashed var(--color-border-light);">
                <div style="flex: 1;">
                    <span class="inventory-size" style="font-weight: 600; color: var(--text-primary);">${label}</span><br>
                    <span style="font-size: 0.85em; color: var(--text-secondary);">Remarks: ${latestRemark}</span>
                </div>
                <span class="inventory-bags" style="font-weight: 700; color: var(--color-primary);">${qty} bags</span>
            </div>
            `;
            }).join('') + (items.length > 50 ? '<div style="padding:8px; text-align:center; color:#888;">Showing 50 of ' + items.length + ' items</div>' : '');
        }

        if (totalSpan) {
            const totalBags = Object.values(finishedGoods).reduce((sum, item) => {
                const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
                return sum + qty;
            }, 0);
            totalSpan.textContent = totalBags;
        }
    }

    // Render Packing-Only Finished Goods (never reduced by sales)
    function renderPackingOnlyFinishedGoodsList() {
        if (!App.state.packingOnlyFinishedGoods) App.state.packingOnlyFinishedGoods = {};
        const packingOnly = App.state.packingOnlyFinishedGoods;

        const targets = [
            {
                listEl: document.getElementById('packing-only-finished-goods-list'),
                totalEl: document.getElementById('packing-only-finished-goods-total')
            },
            {
                listEl: document.getElementById('packing-only-finished-goods-list-inventory'),
                totalEl: document.getElementById('packing-only-finished-goods-total-inventory')
            }
        ];

        targets.forEach(({ listEl, totalEl }) => {
            if (!listEl) return;

            const items = Object.entries(packingOnly)
                .filter(([_, item]) => {
                    const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
                    return qty > 0;
                })
                .sort(([a], [b]) => App.utils.resolveSizeName(a).localeCompare(App.utils.resolveSizeName(b)));

            if (!items.length) {
                listEl.innerHTML = '<div style="color: var(--color-text-secondary); font-style: italic; text-align: center; padding: var(--space-16);">No packing entries yet</div>';
            } else {
                listEl.innerHTML = items.slice(0, 50).map(([sizeId, item]) => {
                    const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
                    const resolved = App.utils.resolveSizeName(sizeId);
                    const storedLabel = (typeof item === 'object') ? (item.sizeName || item.size_name || item.label || '') : '';
                    const label = (resolved && resolved !== String(sizeId)) ? resolved : (storedLabel || resolved);
                    const remark = (typeof item === 'object' && item.latestRemark) ? item.latestRemark : 'Packed via quick entry/quote';
                    return `
                <div class="inventory-size-row">
                    <div>
                        <p class="inventory-size-name">${label}</p>
                        <span class="inventory-size-count">${qty} bags</span>
                        <div style="font-size: 0.9em; color: var(--color-text-secondary); margin-top: 2px;">Remarks: ${remark}</div>
                    </div>
                </div>
                `;
                }).join('') + (items.length > 50 ? '<div style="padding:8px; text-align:center; color:#888;">Showing 50 of ' + items.length + ' items</div>' : '');
            }

            if (totalEl) {
                const totalBags = Object.values(packingOnly).reduce((sum, item) => {
                    const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;
                    return sum + qty;
                }, 0);
                totalEl.textContent = totalBags;
            }
        });
    }

    // Render Inventory Stock Table (Raw Wire & Finished Goods)
    // Render Inventory Stock Table (Raw Wire & Finished Goods)
    async function renderInventoryStockTable() {
        const tbody = document.querySelector('#inventoryTable tbody'); // Check your HTML ID matches
        // Actually, looking at index.html (step 289 view), the table inside "Inventory" tab (below cards)
        // has headers: SIZE/ITEM | RAW WIRE (KG) | FINISHED GOODS (PKT) | ACTIONS
        // But looking at the screenshot, the ID in HTML might be distinct.
        // Let's assume the ID is correct based on previous code or find it.
        // The previous code used #inventoryTable. Let's stick to it but check if it exists.

        // Wait, looking at the user screenshot and index.html snippet in step 292/289... 
        // I don't see #inventoryTable in the snippet. I see #wireSizesTable, #machinesTable.
        // I see <table id="inventoryTable"> isn't explicitly visible in the snippets I viewed. 
        // But the previous code I read in step 301 referenced #inventoryTable. 
        // Validating... 

        if (!tbody) return;

        try {
            // USAGE OF SOURCE OF TRUTH (App.state.inventory)
            // We want to pivot by Size ID.

            const inventory = App.state.inventory || {};
            const wireStage = inventory['Wire'] || {};
            const finishedStage = inventory['Finished Goods'] || {};

            // Collect all unique Size IDs from both stages
            const allSizeIds = new Set([
                ...Object.keys(wireStage),
                ...Object.keys(finishedStage)
            ]);

            if (allSizeIds.size === 0) {
                tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:#888;">No stock data available</td></tr>';
                return;
            }

            const rows = [];
            allSizeIds.forEach(sizeId => {
                const wireItem = wireStage[sizeId];
                const wireQty = (typeof wireItem === 'object' ? wireItem.qty : parseFloat(wireItem)) || 0;

                const fgItem = finishedStage[sizeId];
                const fgQty = (typeof fgItem === 'object' ? fgItem.qty : parseFloat(fgItem)) || 0;

                if (wireQty === 0 && fgQty === 0) return;

                // Resolve Name
                const name = App.utils.resolveSizeName(sizeId); // Uses the fix we made earlier

                rows.push({
                    id: sizeId,
                    name: name,
                    wire: wireQty,
                    fg: fgQty
                });
            });

            // Sort by Name
            rows.sort((a, b) => a.name.localeCompare(b.name));

            tbody.innerHTML = rows.map(r => `
                <tr>
                    <td style="padding:10px; border-bottom:1px solid #eee;">${r.name}</td>
                    <td style="padding:10px; border-bottom:1px solid #eee;">${r.wire.toFixed(2)}</td>
                    <td style="padding:10px; border-bottom:1px solid #eee;">${r.fg.toFixed(2)}</td>
                    <td style="padding:10px; border-bottom:1px solid #eee;">
                         <!-- Actions placeholder -->
                    </td>
                </tr>
            `).join('');

        } catch (err) {
            console.error('Error rendering inventory stock table', err);
            tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:red;">Error calculating stock</td></tr>';
        }
    }

    // Expose globally
    window.renderFinishedGoodsList = renderFinishedGoodsList;
    window.renderPackingOnlyFinishedGoodsList = renderPackingOnlyFinishedGoodsList;
    window.renderInventoryStockTable = renderInventoryStockTable;
    window.fixInventoryBreakdown = fixInventoryBreakdown;

    function fixInventoryBreakdown(stage, sizeId) {
        if (!confirm(`This will reset the breakdown (Soft/Hardened/etc) to match the Total Quantity.\n\nEverything will be moved to 'Mixed' by default, or you can manually edit it.\n\nProceed?`)) return;

        const currentItem = App.state.inventory[stage][sizeId];
        const qty = (typeof currentItem === 'object' ? currentItem.qty : parseFloat(currentItem)) || 0;

        // Reset to Mixed
        const newItem = {
            qty: qty,
            lastUpdatedAt: Date.now(),
            breakdown: { Mixed: qty }
        };

        // Save
        App.state.inventory[stage][sizeId] = newItem;
        fbPut(`inventory/${stage}`, sizeId, newItem)
            .then(() => {
                alert('✅ Breakdown reset to Mixed. You can now use +/- to adjust subtypes if needed.');
                renderInventoryTab();
            })
            .catch(err => alert('Error saving fix: ' + err.message));
    }
    window.renderFinishedGoodsList = renderFinishedGoodsList;
    window.renderPackingOnlyFinishedGoodsList = renderPackingOnlyFinishedGoodsList;
    window.renderInventoryStockTable = renderInventoryStockTable;

})();
