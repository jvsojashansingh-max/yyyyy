/**
 * PRODUCTION TAB LOGIC
 * Handles production entry, machine groups, and recording production.
 * Refactored to use App.constants and deduplicated rendering logic.
 */

(function () {
    // ===========================
    // DEPENDENCIES & CONSTANTS
    // ===========================
    const { MACHINE_TYPES, INVENTORY_STAGES, PRODUCTION_FLOW, INVENTORY_STAGE_LABELS } = App.constants;

    // Expose functions globally as they are called by inline HTML event handlers
    window.renderProductionEntryTab = renderProductionEntryTab;
    window.renderProductionNewTab = renderProductionNewTab;
    window.toggleProductionGroup = toggleProductionGroup;
    window.setProductionFilter = setProductionFilter;
    window.setProductionNewFilter = setProductionNewFilter;
    window.recordProduction = recordProduction;
    window.addOneBag = addOneBag;
    window.resetClicker = resetClicker;

    // Local state for production filters
    let productionFilter = localStorage.getItem('productionFilter') || 'All';
    let productionNewFilter = localStorage.getItem('productionNewFilter') || 'All';

    // Waterfall Priority for "Add +1" smart deduction
    // Defines "If primary input is empty, try these earlier stages"
    const SOURCE_PRIORITY_WATERFALL = {
        [INVENTORY_STAGES.PLATING]: [INVENTORY_STAGES.TAMPERING, INVENTORY_STAGES.FURNACE, INVENTORY_STAGES.ROLLING],
        [INVENTORY_STAGES.TAMPERING]: [INVENTORY_STAGES.FURNACE, INVENTORY_STAGES.ROLLING],
        [INVENTORY_STAGES.FURNACE]: [INVENTORY_STAGES.ROLLING],
        [INVENTORY_STAGES.ROLLING]: [INVENTORY_STAGES.SDS, INVENTORY_STAGES.HEADER],
        [INVENTORY_STAGES.SDS]: [INVENTORY_STAGES.HEADER],
        [INVENTORY_STAGES.HEADER]: [INVENTORY_STAGES.WIRE]
    };


    // ===========================
    // HELPER FUNCTIONS
    // ===========================

    // Helper: Find stock key by trying all mutations (ID, Name, Trimmed, Case-insensitive)
    function findMatchingInventoryKey(stageInventory, sizeId) {
        if (!stageInventory) return null;

        // 1. Direct ID match
        if (stageInventory[sizeId]) return sizeId; // Fast path

        const targetName = App.utils.resolveSizeName(sizeId).trim().toLowerCase();

        // 2. Scan all keys
        const keys = Object.keys(stageInventory);
        for (const key of keys) {
            // A. Exact Name match (common legay)
            if (key === App.utils.resolveSizeName(sizeId)) return key;

            // B. Trimmed/Case match
            const keyName = App.utils.resolveSizeName(key).trim().toLowerCase();
            if (keyName === targetName) return key;

            // C. Direct Trim match (if key is "6x19 CSKP ")
            if (key.trim().toLowerCase() === targetName) return key;
        }
        return null;
    }

    function ensureHeaderWireAvailable(machine, requiredQty) {
        const wireSizeId = machine.wire_size_id || machine.wireSizeId || '';
        if (!wireSizeId) {
            alert(`⚠️ Set a wire size for ${getMachineDisplayName(machine)} in Size Control before recording production.`);
            return { ok: false };
        }
        const wireInv = (App.state.inventory && App.state.inventory[INVENTORY_STAGES.WIRE]) || {};
        const rawItem = wireInv[wireSizeId];
        const available = (typeof rawItem === 'object' ? rawItem.qty : parseFloat(rawItem)) || 0;
        if (available < requiredQty) {
            alert(`⚠️ Insufficient Raw Wire for ${getMachineDisplayName(machine)}\nWire: ${App.utils.resolveSizeName(wireSizeId)}\nRequired: ${requiredQty} Bags\nAvailable: ${available} Bags`);
            return { ok: false };
        }
        return { ok: true, wireSizeId, available };
    }

    function updateMachineUI(machineId, newTotal, inputIdToClear) {
        // Update Old Tab UI
        const totalEl = document.getElementById(`total-${machineId}`);
        if (totalEl) totalEl.textContent = `${newTotal} bags`;

        // Update New Tab UI
        const totalNewEl = document.getElementById(`total-new-${machineId}`);
        if (totalNewEl) totalNewEl.textContent = `${newTotal} bags`;

        if (inputIdToClear) {
            const input = document.getElementById(inputIdToClear);
            if (input) input.value = '';
        }
    }


    // ===========================
    // UI RENDERING (UNIFIED)
    // ===========================

    function renderProductionEntryTab() {
        renderMachineGroups('production-entry-grid', productionFilter, {
            suffix: '',
            largeText: false,
            showPlusOne: true,
            showDate: false
        });
    }

    function renderProductionNewTab() {
        renderMachineGroups('production-new-grid', productionNewFilter, {
            suffix: '-new',
            largeText: true,
            showPlusOne: false,
            showDate: true
        });

        // Update Date Display specific to New Tab
        const dateEl = document.getElementById('production-new-date');
        if (dateEl) dateEl.textContent = new Date().toLocaleDateString();

        // Update Filter Select
        const select = document.getElementById('productionNewFilterSelect');
        if (select) select.value = productionNewFilter;
    }

    /**
     * Generic renderer for machine groups
     * @param {string} containerId - DOM ID of the container
     * @param {string} currentFilter - Current machine type filter
     * @param {Object} options - { suffix, largeText, showPlusOne, showDate }
     */
    function renderMachineGroups(containerId, currentFilter, options) {
        const container = document.getElementById(containerId);
        if (!container) return;

        container.innerHTML = '';
        container.className = ''; // Remove grid class as we use sections

        if (!App.state.machines) App.state.machines = [];
        if (!App.state.machineDailyTotals) App.state.machineDailyTotals = {};

        const machineGroups = [
            { name: 'Header Machines', type: MACHINE_TYPES.HEADER },
            { name: 'SDS Machines', type: MACHINE_TYPES.SDS },
            { name: 'Rolling Machines', type: MACHINE_TYPES.ROLLING },
            { name: 'Hardening Furnace', type: MACHINE_TYPES.FURNACE },
            { name: 'Tampering Machine', type: MACHINE_TYPES.TAMPERING },
            { name: 'Plating Machines', type: MACHINE_TYPES.PLATING }
        ];

        const roleAllowedTypes = getCurrentRoleMachineTypes(); // null => no restriction
        let renderedAnyGroup = false;

        machineGroups.forEach(group => {
            // Filter Logic
            if (currentFilter !== 'All' && group.type !== currentFilter) return;
            if (roleAllowedTypes && !roleAllowedTypes.includes(group.type)) return;

            const groupMachines = App.state.machines.filter(m => (m.machine_type || m.type) === group.type);
            if (groupMachines.length === 0) return;

            renderedAnyGroup = true;

            const sectionDiv = document.createElement('div');
            sectionDiv.className = 'machine-group-section production-new'; // 'production-new' class gives card styling
            sectionDiv.style = 'margin-bottom: var(--space-24);';

            // Check collapse state if desired (omitted for simplicity, default expanded)
            const contentId = `prod${options.suffix}-content-${group.type}`;
            const toggleId = `prod${options.suffix}-toggle-${group.type}`;
            const toggleFn = options.suffix === '-new' ? `toggleProductionNewGroup('${group.type}')` : `toggleProductionGroup('${group.type}')`;

            sectionDiv.innerHTML = `
                <div class="machine-group-header" style="display: flex; align-items: center; gap: var(--space-12); margin-bottom: var(--space-16); cursor: pointer;" onclick="${toggleFn}">
                    <span class="group-toggle-icon" id="${toggleId}" style="font-size: var(--font-size-lg); transition: transform var(--duration-normal);">▼</span>
                    <h3 style="margin: 0; color: var(--color-primary);">${group.name} (${groupMachines.length})</h3>
                </div>
                <div class="machine-group-content" id="${contentId}" style="display: block;">
                    <div class="machine-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--space-16);">
                        ${groupMachines.map(machine => renderMachineCard(machine, options)).join('')}
                    </div>
                </div>
            `;
            container.appendChild(sectionDiv);
        });

        if (!renderedAnyGroup) {
            container.innerHTML = '<p style="color:#ccc;">No machines available for your role / filters.</p>';
        }
    }

    function renderMachineCard(machine, options) {
        const idSuffix = options.suffix || ''; // '' or '-new'
        const inputId = `${machine.id}-bags${idSuffix}`;
        const totalId = `total${idSuffix}-${machine.id}`;
        const currentSizeId = `current-size${idSuffix}-${machine.id}`;

        // Styles
        const largeText = options.largeText;
        const totalSize = largeText ? 'calc(var(--font-size-lg) * 1.69)' : 'var(--font-size-lg)';
        const labelSize = largeText ? '1.3em' : '1em';
        const btnSize = largeText ? '1.3em' : '1em';

        const plusOneBtn = options.showPlusOne
            ? `<button class="prod-action-btn ghost" onclick="addOneBag('${machine.id}')">+1</button>`
            : '';

        // Record Action: Force ID override if using suffixes
        const recordAction = `recordProduction('${machine.id}', '${inputId}')`;

        return `
            <div class="machine-card">
                <div class="machine-header">
                    <span class="machine-name">${getMachineDisplayName(machine)}</span>
                    <span class="status ${(machine.status || 'Idle').toLowerCase()}">${machine.status || 'Idle'}</span>
                </div>
                
                <div style="margin-bottom: var(--space-12); font-size: var(--font-size-sm); color: var(--color-text-secondary);">
                    Current Size: <strong id="${currentSizeId}" style="${largeText ? 'font-size: 1.3em;' : ''}">${App.utils.resolveSizeName(getMachineSizeId(machine))}</strong><br>
                    Today's Total: <strong id="${totalId}" style="color: var(--color-primary); font-size: ${totalSize};">${machine.dailyProduction || 0} bags</strong>
                </div>
                
                <div class="production-input">
                    <div style="flex: 1;">
                        <label class="form-label" style="${largeText ? 'font-size: ' + labelSize : ''}">Bags Since Last Reading:</label>
                        <input type="number" class="form-control" id="${inputId}" 
                               placeholder="Enter bag count" min="0">
                    </div>
                    <button class="prod-action-btn" style="${largeText ? 'font-size: ' + btnSize : ''}" onclick="${recordAction}">${options.showPlusOne ? 'Record' : 'Enter'}</button>
                    ${plusOneBtn}
                    <button class="prod-action-btn secondary" style="${largeText ? 'font-size: ' + btnSize : ''}" onclick="resetClicker('${machine.id}')">Reset</button>
                </div>
            </div>
        `;
    }

    // Toggle Groups
    function toggleGroupGeneric(groupType, suffix) {
        const contentId = `prod${suffix}-content-${groupType}`;
        const iconId = `prod${suffix}-toggle-${groupType}`;
        const content = document.getElementById(contentId);
        const icon = document.getElementById(iconId);
        if (!content || !icon) return;

        if (content.style.display === 'none') {
            content.style.display = 'block';
            icon.textContent = '▼';
            icon.style.transform = 'rotate(0deg)';
        } else {
            content.style.display = 'none';
            icon.textContent = '▶';
            icon.style.transform = 'rotate(-90deg)';
        }
    }

    function toggleProductionGroup(groupType) { toggleGroupGeneric(groupType, ''); }
    function toggleProductionNewGroup(groupType) { toggleGroupGeneric(groupType, '-new'); }

    // Filters
    function setProductionFilter(type) {
        productionFilter = type;
        try { localStorage.setItem('productionFilter', type); } catch (e) { }
        const select = document.getElementById('productionFilterSelect');
        if (select) select.value = type;
        renderProductionEntryTab();
    }

    function setProductionNewFilter(type) {
        productionNewFilter = type;
        try { localStorage.setItem('productionNewFilter', type); } catch (e) { }
        renderProductionNewTab();
    }


    // ===========================
    // CORE LOGIC (DB OPS)
    // ===========================

    function recordProduction(machineId, inputIdOverride = null) {
        console.log(`Recording production for machine: ${machineId}`);

        const machine = App.state.machines.find(m => m.id === machineId);
        if (!machine) { alert(`⚠️ Machine ${machineId} not found`); return; }

        const inputId = inputIdOverride || `${machineId}-bags`;
        const bagsInput = document.getElementById(inputId);
        // Fallback to checking typical IDs if input not found (in case called programmatically)
        const secondaryInputId = inputId.endsWith('-new') ? `${machineId}-bags` : `${machineId}-bags-new`;
        const finalInput = bagsInput || document.getElementById(secondaryInputId);

        if (!finalInput) { alert('⚠️ Unable to find the bag input. Reload page.'); return; }

        const bags = parseInt(finalInput.value);
        if (!bags || isNaN(bags) || bags <= 0) { alert('⚠️ Please enter a valid positive number of bags'); return; }

        executeProductionRecord(machine, bags, inputId);
    }

    // Logic for +1 Button
    function addOneBag(machineId) {
        const machine = App.state.machines.find(m => m.id === machineId);
        if (!machine) return;
        executeProductionRecord(machine, 1, null);
    }

    // Shared internal execution logic that uses InventoryEngine
    function executeProductionRecord(machine, bags, inputIdToClear) {
        const machineId = machine.id;
        const machineName = getMachineDisplayName(machine);
        const sizeId = getMachineSizeId(machine);

        if (!sizeId) {
            alert(`⚠️ Please set a size for ${machineName} in Size Control first`);
            return;
        }

        // STRICT SIZE VALIDATION (with self-heal)
        // Prevent recording production if the machine is mapped to a "Ghost ID".
        // If it looks resolvable (label / ID_123), auto-resolve once and write back to the machine.
        if (App.state.sizes && App.state.sizes.byId && !App.state.sizes.byId[sizeId]) {
            const resolved = (window.resolveSizeIdFromAny && typeof window.resolveSizeIdFromAny === 'function')
                ? window.resolveSizeIdFromAny(sizeId)
                : null;
            if (resolved && App.state.sizes.byId[resolved]) {
                try {
                    machine.current_size = resolved;
                    delete machine.currentSize;
                    fbPut('machines', machineId, machine).catch(() => { });
                } catch (e) { }
            } else {
                alert(`❌ Invalid Size ID Error!\n\nThe machine "${machineName}" is configured with an invalid Size ID: "${sizeId}".\n\nPlease go to the Dashboard > Size Control and re-select the valid size from the dropdown.`);
                return;
            }
        }

        const sizeLabel = App.utils.resolveSizeName(sizeId);

        const stage = getMachineStage(machine);

        let deductFromStage = null;
        let warningMessage = '';
        let usedKey = null;
        let wireSizeId = null;

        // 1. Special Case: Header (Consumes Wire)
        if (stage === MACHINE_TYPES.HEADER) {
            const wireCheck = ensureHeaderWireAvailable(machine, bags);
            if (!wireCheck || !wireCheck.ok) return;
            wireSizeId = wireCheck.wireSizeId;
        } else {
            // 2. Standard Prerequisite Check (Centralized in InventoryEngine)
            const result = InventoryEngine.findAvailableStock(stage, sizeId, bags, App.state.inventory);

            if (result) {
                deductFromStage = result.sourceStage;
                usedKey = result.sourceKey;
                if (result.isWaterfall) {
                    warningMessage = ` (Stock from ${deductFromStage})`;
                }
            } else {
                // Formatting helpful error message (Legacy formatting kept for UX consistency)
                const priorities = InventoryEngine.SOURCE_PRIORITY_WATERFALL[stage] || [];
                const checks = priorities.map(p => {
                    const inv = App.state.inventory?.[p] || {};
                    const keys = Object.keys(inv).join(', ');
                    return `- ${p}: [Keys: ${keys.substring(0, 50)}...]`;
                }).join('\n');

                alert(`⚠️ Insufficient Inventory!\nRequired: ${bags} bags of ${sizeLabel}\n\nChecked in:\n${checks}\n\nCould not find sufficient stock in previous stages.`);
                return;
            }
        }

        // --- PHASE 3 REFACTOR: Use InventoryEngine ---
        const entryId = `prod-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;

        // Prepare complex inputs (newWireQty, currentInventoryItem)
        let newWireQty = undefined;
        let currentInventoryItem = undefined;

        if (wireSizeId) {
            const wireInv = (App.state.inventory && App.state.inventory[INVENTORY_STAGES.WIRE]) || {};
            const rawItem = wireInv[wireSizeId];
            const currentAvailable = (typeof rawItem === 'object' ? rawItem.qty : parseFloat(rawItem)) || 0;
            newWireQty = currentAvailable - bags;
            if (newWireQty < 0) newWireQty = 0;
        }

        // For Plating logic (breakdown preservation), we need the CURRENT state of the TARGET inventory
        if (stage === (App.constants.INVENTORY_STAGES.PLATING || 'Plating')) {
            const sizeKey = sizeId;
            const targetInv = (App.state.inventory && App.state.inventory[stage]) || {};
            currentInventoryItem = targetInv[sizeKey];
        }

        const atomicUpdates = InventoryEngine.calculateProductionImpact({
            entryId: entryId,
            machineId: machine.id,
            machineName: machineName,
            sizeId: sizeId,
            bags: bags,
            stage: stage,
            deductFromStage: deductFromStage,
            deductKey: usedKey,
            wireSizeId: wireSizeId,
            newWireQty: newWireQty,
            currentInventoryItem: currentInventoryItem, // Pass entire object
            timestamp: new Date().toISOString(),
            remarks: warningMessage ? warningMessage.trim() : null
        });

        // Optimistic UI Data
        const currentDailyTotal = (machine.dailyProduction || 0);

        database.ref().update(atomicUpdates)
            .then(() => {
                console.log('Production recorded atomically via InventoryEngine');
                updateMachineUI(machineId, currentDailyTotal + bags, inputIdToClear);
                App.ui.showToast(`Recorded ${bags} bags of ${sizeLabel} from ${machineName}${warningMessage}`, 'success');

                recordActionLog('Production Entry', `${machineName} recorded ${bags} bags`, {
                    machineId, size: sizeLabel, bags, stage, source: deductFromStage
                });
            })
            .catch(err => {
                console.error('Atomic Production Save Failed', err);
                alert('Shown Toast: Failed to save production.');
            });
    }

    function resetClicker(machineId) {
        if (!confirm('Reset daily total?')) return;
        const machine = App.state.machines.find(m => m.id === machineId);
        if (!machine) return;

        const atomicUpdates = {};
        atomicUpdates[`machines/${machineId}/dailyProduction`] = 0;
        atomicUpdates[`machines/${machineId}/clickerCount`] = 0;

        database.ref().update(atomicUpdates)
            .then(() => {
                updateMachineUI(machineId, 0);
                App.ui.showToast(`Counter reset`, 'success');
            })
            .catch(err => alert('Failed to reset counter'));

        recordActionLog('Production Reset', `${getMachineDisplayName(machine)} reset`, { machineId });
    }

})();
