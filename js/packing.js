/**
 * PACKING TAB LOGIC
 * Handles packing of goods from various stages to Finished Goods.
 */

(function () {
    // Expose functions globally
    window.renderPackingTab = renderPackingTab;
    window.updatePackingSizeOptions = updatePackingSizeOptions;
    window.handlePackingSizeInput = handlePackingSizeInput;
    window.clearPackingForm = clearPackingForm;
    window.packItems = packItems;
    window.moveInventoryToFinished = moveInventoryToFinished; // Helper might be used elsewhere

    // Render Packing Tab
    function renderPackingTab() {
        const container = document.getElementById('packing-grid');
        if (!container) return;

        // Initialize global state
        if (!App.state.packingRemarks) App.state.packingRemarks = {};

        // Render packing-only Finished Goods (packed output, no sales impact)
        if (typeof renderPackingOnlyFinishedGoodsList === 'function') {
            renderPackingOnlyFinishedGoodsList();
        }

        // Render pending orders from quotes (from quotes.js)
        if (typeof renderPendingOrders === 'function') {
            renderPendingOrders();
        }

        // Setup size dropdown for packing
        updatePackingSizeOptions();
    }

    function updatePackingSizeOptions() {
        const stage = document.getElementById('packing-source-stage')?.value || 'Rolling';
        const sizeInput = document.getElementById('packing-size-search');
        const bagsInput = document.getElementById('packing-bags');
        if (!sizeInput) return;
        sizeInput.value = '';
        sizeInput.dataset.selectedSize = '';
        if (bagsInput) bagsInput.value = '';

        const stageInv = (App.state.inventory && App.state.inventory[stage]) || {};
        const options = Object.keys(stageInv).filter(key => {
            const val = stageInv[key];
            return ((typeof val === 'object' ? val.qty : parseFloat(val)) || 0) > 0;
        })
            .map(key => {
                return `<option value="${App.utils.resolveSizeName(key)}"></option>`;
            }).join('');
        const datalist = document.getElementById('packingSizeStageOptions');
        if (datalist) datalist.innerHTML = options;
    }

    function handlePackingSizeInput(value) {
        const stage = document.getElementById('packing-source-stage')?.value || 'Rolling';
        const sizeInput = document.getElementById('packing-size-search');
        const bagsInput = document.getElementById('packing-bags');
        const stageInv = (App.state.inventory && App.state.inventory[stage]) || {};
        const normalizedInput = (value || '').trim().toLowerCase();
        const foundKey = Object.keys(stageInv).find(k => {
            return App.utils.resolveSizeName(k).toLowerCase() === normalizedInput;
        });

        // Strict: store canonical sizeId (not the raw inventory key, which might be a legacy ghost label).
        const resolved = (window.resolveSizeIdFromAny && typeof window.resolveSizeIdFromAny === 'function')
            ? window.resolveSizeIdFromAny(foundKey || value)
            : null;

        if (foundKey && resolved) {
            sizeInput.dataset.selectedSize = resolved;
            // Keep the currently-existing inventory key for safe deduction on dirty DBs.
            // After full unify migration, foundKey will typically equal resolved.
            sizeInput.dataset.selectedInventoryKey = foundKey;
            if (bagsInput) {
                const val = stageInv[foundKey];
                const available = (typeof val === 'object' ? val.qty : parseFloat(val)) || 0;
                bagsInput.max = available || '';
                if (available > 0) {
                    bagsInput.placeholder = `Max ${available}`;
                }
            }
        } else {
            sizeInput.dataset.selectedSize = '';
            sizeInput.dataset.selectedInventoryKey = '';
            if (bagsInput) {
                bagsInput.max = '';
                bagsInput.placeholder = 'Qty';
            }
        }
    }

    function extractSizeFromInput(inputValue) {
        // Extract size name from "SizeName - Description" format
        if (inputValue && inputValue.includes(' - ')) {
            return inputValue.split(' - ')[0].trim();
        }
        return inputValue ? inputValue.trim() : '';
    }

    function clearPackingForm() {
        const searchInput = document.getElementById('packing-size-search');
        if (searchInput) {
            searchInput.value = '';
            searchInput.dataset.selectedSize = '';
        }
        const bagsInput = document.getElementById('packing-bags');
        if (bagsInput) bagsInput.value = '';
        const remarksInput = document.getElementById('packing-remarks');
        if (remarksInput) remarksInput.value = '';
        const sourceSelect = document.getElementById('packing-source-stage');
        if (sourceSelect) sourceSelect.selectedIndex = 0;

        const petiInput = document.getElementById('packing-peti');
        if (petiInput) petiInput.value = '';
        const factorInput = document.getElementById('packing-factor');
        if (factorInput) factorInput.value = '';
    }

    function moveInventoryToFinished(sourceStage, sizeId, bags, remarks, peti) {
        if (!App.state.inventory) App.state.inventory = {};
        if (!App.state.inventory[sourceStage]) App.state.inventory[sourceStage] = {};
        const available = parseFloat(App.state.inventory[sourceStage][sizeId]) || 0;

        // Validation should happen before calling this, but safe check
        if (available < bags) {
            throw new Error(`Not enough ${App.utils.resolveSizeName(sizeId)} in ${INVENTORY_STAGE_LABELS[sourceStage] || sourceStage}. Available ${available}, needed ${bags}`);
        }

        // Deduct source bags
        App.state.inventory[sourceStage][sizeId] = available - bags;
        if (App.state.inventory[sourceStage][sizeId] <= 0) {
            delete App.state.inventory[sourceStage][sizeId];
        }

        // Add to Finished Goods (PETI count)
        const quantityToAdd = peti || bags; // Fallback to bags if peti not provided (should be provided)

        if (!App.state.inventory['Finished Goods']) {
            App.state.inventory['Finished Goods'] = {};
        }
        if (!App.state.inventory['Finished Goods'][sizeId]) {
            App.state.inventory['Finished Goods'][sizeId] = 0;
        }
        App.state.inventory['Finished Goods'][sizeId] += quantityToAdd;

        // Add to remarks/history
        if (!App.state.packingRemarks) App.state.packingRemarks = {};
        if (!App.state.packingRemarks['Finished Goods']) App.state.packingRemarks['Finished Goods'] = {};
        if (!App.state.packingRemarks['Finished Goods'][sizeId]) App.state.packingRemarks['Finished Goods'][sizeId] = [];
        App.state.packingRemarks['Finished Goods'][sizeId].push({
            bags: quantityToAdd, // Label says 'bags' but logically it tracks Finished Goods units (Peti)
            sourceBags: bags, // Helper to know how many raw bags were consumed
            remarks: remarks || 'N/A',
            timestamp: new Date().toLocaleString()
        });
    }

    function packItems() {
        console.log('Packing items...');

        const searchInput = document.getElementById('packing-size-search');
        const datasetSizeId = searchInput.dataset.selectedSize || '';
        const datasetInvKey = searchInput.dataset.selectedInventoryKey || '';
        const fallbackLabel = extractSizeFromInput(searchInput.value);
        let sizeRecord = null;

        if (datasetSizeId) {
            sizeRecord = (App.state.sizes && App.state.sizes.list ? App.state.sizes.list : []).find(s => s.id === datasetSizeId);
        }
        if (!sizeRecord && fallbackLabel) {
            const lowerDesc = fallbackLabel.toLowerCase();
            sizeRecord = (App.state.sizes && App.state.sizes.list ? App.state.sizes.list : []).find(s => (s.size_name || '').toLowerCase() === lowerDesc || (s.wire_name || '').toLowerCase() === lowerDesc);
        }

        const sourceStage = document.getElementById('packing-source-stage').value;
        const bags = parseFloat(document.getElementById('packing-bags').value); // "Qty (from inventory)"
        const remarks = document.getElementById('packing-remarks').value.trim();

        const peti = parseFloat(document.getElementById('packing-peti').value);
        const factor = parseFloat(document.getElementById('packing-factor').value);
        const unit = document.getElementById('packing-unit').value;

        // STRICT: must resolve to an existing sizeId to prevent ghost entries.
        if (!sizeRecord || !sizeRecord.id) { alert('⚠️ Please select a valid size from the list.'); return; }

        const selectedSizeId = String(sizeRecord.id).trim();
        const selectedSizeLabel = (sizeRecord.size_name || sizeRecord.wire_name || sizeRecord.code) || App.utils.resolveSizeName(selectedSizeId);
        searchInput.dataset.selectedSize = selectedSizeId;

        // Validation
        if (!sourceStage) { alert('⚠️ Please select a source stage.'); return; }
        if (!peti || isNaN(peti) || peti <= 0) { alert('⚠️ Please enter a valid number of PETI.'); return; }
        if (!factor || isNaN(factor) || factor <= 0) { alert('⚠️ Please enter a valid bag factor / count.'); return; }
        if (!bags || isNaN(bags) || bags <= 0) { alert('⚠️ Please enter a valid number of bags from inventory.'); return; }

        // Check availability
        const sourceInv = (App.state.inventory && App.state.inventory[sourceStage]) || {};
        // Deduct from the *existing* key in the source stage if DB is still dirty (legacy label key).
        // Always output using canonical sizeId.
        const sourceKey = datasetInvKey || selectedSizeId;
        // sourceInv keys are raw IDs.
        // Let's safe-check:
        const availableBags = (sourceInv[sourceKey] || sourceInv[selectedSizeId] || 0);

        // Handle object vs number structure in source
        const availQty = (typeof availableBags === 'object') ? availableBags.qty : parseFloat(availableBags);

        if (availQty < bags) {
            alert(`⚠️ Not enough ${selectedSizeLabel} in ${sourceStage}.Available: ${availQty}, Requested: ${bags}`);
            return;
        }

        try {
            const fullRemarks = `${remarks ? remarks + ' | ' : ''}Packed ${peti} PETI (${factor} ${unit}/PETI)`;
            const entryId = `pack-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
            const timestamp = new Date().toISOString();

            // --- PHASE 3 REFACTOR: Use InventoryEngine ---
            // Calculate atomic updates via the centralized engine
            const atomicUpdates = InventoryEngine.calculatePackingImpact({
                entryId: entryId,
                sizeId: selectedSizeId,
                sourceKey: sourceKey,
                sourceStage: sourceStage,
                bagsUsed: bags,
                packetsProduced: peti, // Finished Goods Units (Peti)
                timestamp: timestamp,
                remarks: fullRemarks
            });

            // Additional Legacy/History Updates (kept here for now, or move to Engine later)
            // 3b. Add to packing-only finished goods (never reduced by sales)
            if (!App.state.packingOnlyFinishedGoods) App.state.packingOnlyFinishedGoods = {};
            const existingPackingOnly = App.state.packingOnlyFinishedGoods[selectedSizeId];
            const existingPackingOnlyQty = (typeof existingPackingOnly === 'object' ? existingPackingOnly.qty : parseFloat(existingPackingOnly)) || 0;
            const newPackingOnlyQty = existingPackingOnlyQty + peti;
            atomicUpdates[`packingOnlyFinishedGoods/${selectedSizeId}`] = {
                qty: newPackingOnlyQty,
                sizeId: selectedSizeId,
                sizeName: selectedSizeLabel,
                latestRemark: fullRemarks,
                lastUpdatedAt: Date.now(),
                category: 'Packing Only Finished Goods'
            };

            // 4. Persist remarks/history (numeric-only inventory keeps metadata out of inventory/*)
            if (!App.state.packingRemarks) App.state.packingRemarks = {};
            if (!App.state.packingRemarks['Finished Goods']) App.state.packingRemarks['Finished Goods'] = {};
            const existingRemarks = App.state.packingRemarks['Finished Goods'][selectedSizeId] || [];
            const remarksArray = Array.isArray(existingRemarks)
                ? existingRemarks.slice()
                : (existingRemarks && typeof existingRemarks === 'object' ? Object.values(existingRemarks) : []);

            // Add new remark locally (optimistic) and prepare for firebase
            remarksArray.push({
                bags: peti,          // FG quantity (PETI) (legacy field name kept for UI)
                sourceBags: bags,    // raw bags consumed from stage
                remarks: fullRemarks,
                timestamp: new Date().toLocaleString()
            });
            atomicUpdates[`packingRemarks/Finished Goods/${selectedSizeId}`] = remarksArray;


            // Execute Atomic Write
            database.ref().update(atomicUpdates)
                .then(() => {
                    console.log('Packing recorded atomically via InventoryEngine');
                    clearPackingForm();
                    // UI refresh triggers automatically via listeners

                    // Show success
                    const stageLabel = window.INVENTORY_STAGE_LABELS ? INVENTORY_STAGE_LABELS[sourceStage] : sourceStage;
                    recordActionLog('Packing Entry Saved', `Packed ${peti} PETI of ${selectedSizeLabel}`, {
                        entityType: 'packing', sizeId: selectedSizeId, qty: peti, sourceQty: bags, from: sourceStage, remarks: fullRemarks
                    });
                    alert(`✅ Successfully packed ${peti} PETI of ${selectedSizeLabel} to Finished Goods`);
                })
                .catch(err => {
                    console.error('Atomic Packing Save Failed', err);
                    alert('Shown Toast: Failed to save packing.');
                });

        } catch (error) {
            console.error('Packing error:', error);
            alert(`❌ Error during packing: ${error.message} `);
        }
    }

})();
