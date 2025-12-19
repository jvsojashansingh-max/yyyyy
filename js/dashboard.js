/**
 * DASHBOARD & MACHINE MANAGEMENT LOGIC
 * Handles the main dashboard, size control tab, and machine state.
 * Dependencies: js/core.js, App.state
 */

(function () {
    const MACHINE_STAGE_MAP = (window.App && App.constants && App.constants.INVENTORY_STAGES) ? {
        Header: App.constants.INVENTORY_STAGES.HEADER,
        SDS: App.constants.INVENTORY_STAGES.SDS,
        Rolling: App.constants.INVENTORY_STAGES.ROLLING,
        Furnace: App.constants.INVENTORY_STAGES.FURNACE,
        Tampering: App.constants.INVENTORY_STAGES.TAMPERING,
        Plating: App.constants.INVENTORY_STAGES.PLATING,
        Other: 'Production'
    } : {
        Header: 'Header',
        SDS: 'SDS',
        Rolling: 'Rolling',
        Furnace: 'Furnace',
        Tampering: 'Tampering',
        Plating: 'Plating',
        Other: 'Production'
    };

    // === HELPER FUNCTIONS ===

    function getSizeOptionLabel(size) {
        if (!size) return 'Size';
        return size.size_name || size.name || size.code || 'Size';
    }

    function findSizeByLabel(label) {
        const sizes = (App.state.sizes && App.state.sizes.list) ? App.state.sizes.list : [];
        return sizes.find(size => size.size_name === label || size.wire_name === label || size.code === label || size.id === label);
    }

    function getMachineDisplayName(machine) {
        if (!machine) return 'Machine';
        return machine.display_name || machine.name || 'Machine';
    }

    function getMachineSizeId(machine) {
        if (!machine) return '';
        return machine.current_size || machine.currentSize || '';
    }

    function getMachineStage(machine) {
        if (!machine) return 'Production';
        return machine.stage || MACHINE_STAGE_MAP[machine.machine_type] || machine.machine_type || 'Production';
    }

    // === RENDERING FUNCTIONS ===

    function renderMachinesTable() {
        // Safe check for App.state.machines
        if (!App.state.machines) App.state.machines = [];

        // Render Grid in Size Control Tab
        const grid = document.getElementById('size-control-grid');
        if (grid) {
            grid.innerHTML = '';
            const ALL_MACHINE_TYPES = ['Header', 'SDS', 'Rolling', 'Furnace', 'Tampering', 'Plating', 'Other'];

            // Role-based allowed machine types
            const roleAllowedTypes = getCurrentRoleMachineTypes(); // null => no restriction

            // Apply existing UI filter AND role filter
            let visibleTypes = machineFilter === 'All' ? ALL_MACHINE_TYPES.slice() : [machineFilter];

            if (roleAllowedTypes) {
                visibleTypes = visibleTypes.filter(t => roleAllowedTypes.includes(t));
            }

            let renderedAnything = false;

            visibleTypes.forEach(type => {
                const machines = App.state.machines.filter(m => (m.machine_type || 'Other') === type);
                if (machines.length === 0) return;

                renderedAnything = true;

                const groupHeader = document.createElement('div');
                groupHeader.style.gridColumn = '1 / -1';
                groupHeader.innerHTML = `<h3 style="margin:0 0 10px;color:#f5f8ff;">${type} Machines (${machines.length})</h3>`;
                grid.appendChild(groupHeader);

                machines.slice(0, 50).forEach(machine => {
                    const sizeLabel = App.utils.resolveSizeName(machine.current_size);
                    const displayValue = sizeLabel === 'Not set' ? '' : sizeLabel;
                    const wireSizeLabel = App.utils.resolveSizeName(machine.wire_size_id || machine.wireSizeId || '');
                    const wireDisplayValue = wireSizeLabel === 'Not set' ? '' : wireSizeLabel;

                    const wireSizeBlock = (machine.machine_type === 'Header')
                        ? `
                        <div class="size-selector" style="margin-top:10px;">
                            <label>Wire Size</label>
                            <div class="autocomplete-wrapper">
                                <input
                                    type="text"
                                    class="form-control machine-size-input"
                                    placeholder="Start typing wire size..."
                                    value="${wireDisplayValue}"
                                    data-machine-id="${machine.id}"
                                    oninput="handleMachineWireSizeAutocomplete(this, '${machine.id}')"
                                    onfocus="handleMachineWireSizeAutocomplete(this, '${machine.id}')"
                                    autocomplete="off"
                                >
                                <div class="autocomplete-dropdown" id="machineWireSizeDropdown_${machine.id}"></div>
                            </div>
                        </div>
                        `
                        : '';

                    const card = document.createElement('div');
                    card.className = 'machine-card';
                    card.innerHTML = `
                        <div class="machine-header">
                            <div class="machine-name">${machine.display_name}</div>
                            <div class="machine-status-badge status-${(machine.status || 'Idle').toLowerCase()}">
                                ${machine.status || 'Idle'}
                            </div>
                        </div>
                        <div class="size-selector">
                            <label>Current Size</label>
                            <div class="autocomplete-wrapper">
                                <input
                                    type="text"
                                    class="form-control machine-size-input"
                                    placeholder="Start typing size..."
                                    value="${displayValue}"
                                    data-machine-id="${machine.id}"
                                    oninput="handleMachineSizeAutocomplete(this, '${machine.id}')"
                                    onfocus="handleMachineSizeAutocomplete(this, '${machine.id}')"
                                    autocomplete="off"
                                >
                                <div class="autocomplete-dropdown" id="machineSizeDropdown_${machine.id}"></div>
                            </div>
                        </div>
                        <div class="machine-status">
                            <label class="status-radio running">
                                <input
                                    type="radio"
                                    name="status-${machine.id}"
                                    ${(machine.status || 'Idle') === 'Running' ? 'checked' : ''}
                                    onchange="updateMachineStatus('${machine.id}', 'Running')"
                                > Running
                            </label>
                            <label class="status-radio idle">
                                <input
                                    type="radio"
                                    name="status-${machine.id}"
                                    ${(machine.status || 'Idle') === 'Idle' ? 'checked' : ''}
                                    onchange="updateMachineStatus('${machine.id}', 'Idle')"
                                > Idle
                            </label>
                            <label class="status-radio maintenance">
                                <input
                                    type="radio"
                                    name="status-${machine.id}"
                                    ${(machine.status || 'Idle') === 'Maintenance' ? 'checked' : ''}
                                    onchange="updateMachineStatus('${machine.id}', 'Maintenance')"
                                > Maint.
                            </label>
                        </div>
                        ${wireSizeBlock}
                        <div style="text-align: right; margin-top: 5px; padding-right: 4px;">
                            <small style="color: rgba(255,255,255,0.4); font-size: 0.7em; letter-spacing: 0.5px;">${machine.machine_type}</small>
                        </div>
                    `;
                    grid.appendChild(card);
                });

                if (machines.length > 50) {
                    const msg = document.createElement('div');
                    msg.className = 'machine-card';
                    msg.style.display = 'flex';
                    msg.style.alignItems = 'center';
                    msg.style.justifyContent = 'center';
                    msg.style.color = '#888';
                    msg.innerHTML = `Showing 50 of ${machines.length} ${type} machines.`;
                    grid.appendChild(msg);
                }
            });

            if (!renderedAnything) {
                const msg = document.createElement('p');
                msg.textContent = 'No machines available for your role / filters.';
                msg.style.color = '#ccc';
                grid.appendChild(msg);
            }
        }

        // Render Table in Masters Tab
        const tbody = document.querySelector('#machinesTable tbody');
        if (tbody) {
            tbody.innerHTML = '';
            // Limit table to 100 items to prevent freeze
            App.state.machines.slice(0, 100).forEach(machine => {
                const row = document.createElement('tr');
                row.innerHTML = `
                    <td class="checkbox-column"><input type="checkbox" class="rowCheckbox" data-id="${machine.id}" onchange="toggleMachineSelected('${machine.id}')"></td>
                    <td>${machine.machine_type}</td>
                    <td>${machine.display_name}</td>
                    <td>
                        <div class="action-buttons">
                            <button class="btn btn--sm" onclick="editMachine('${machine.id}')">Edit</button>
                            <button class="btn btn--sm btn--outline danger" onclick="deleteMachine('${machine.id}')">Delete</button>
                        </div>
                    </td>
                `;
                tbody.appendChild(row);
            });
            if (App.state.machines.length > 100) {
                const row = document.createElement('tr');
                row.innerHTML = `<td colspan="4" style="text-align:center; color:#888;">Showing 100 of ${App.state.machines.length} machines. Contact admin if you see this.</td>`;
                tbody.appendChild(row);
            }
        }
        if (window.applyMastersSearchFilter) window.applyMastersSearchFilter();

        // Refresh specific related tabs if they exist
        if (window.renderProductionEntryTab) renderProductionEntryTab();
        if (window.renderProductionNewTab) renderProductionNewTab();
        renderDashboardTab();
    }

    async function updateMachineStatus(id, status) {
        const machine = App.state.machines.find(m => m.id === id);
        if (machine) {
            const previousStatus = machine.status || 'Idle';
            machine.status = status;
            await fbPut('machines', id, machine);
            renderMachinesTable(); // Re-render to update UI
            // persistFactoryAppState removed
            renderMachinesTable(); // Re-render to update UI - duplicate call but kept for safety

            const machineLabel = getMachineDisplayName(machine) || machine.display_name || machine.name || id;
            recordActionLog('Machine Status Changed', `Machine ${machineLabel} status changed from ${previousStatus} to ${status}`, {
                entityType: 'machine',
                entityId: id,
                machineId: id,
                machineName: machineLabel,
                fromStatus: previousStatus,
                toStatus: status
            });
        }
    }

    function getMachinesByStage(stage) {
        if (!Array.isArray(App.state.machines)) return [];
        if (!stage || stage === 'All') return App.state.machines.slice();
        return App.state.machines.filter(m => (m.machine_type || 'Other') === stage);
    }

    function updateDashboardMachineOptions() {
        const select = document.getElementById('dashboardMachineSelect');
        if (!select) return;
        const machines = getMachinesByStage(dashboardStageFilter);
        const options = ['<option value="">Select Machine</option>'].concat(
            machines.map(machine => `<option value="${machine.id}">${getMachineDisplayName(machine)}</option>`)
        );
        select.innerHTML = options.join('');
    }

    function updateDashboardSizeOptions() {
        const select = document.getElementById('dashboardSizeSelect');
        if (!select) return;
        const sizes = Array.isArray(App.state.sizes.list) ? App.state.sizes.list : [];
        const options = ['<option value="">Select Size</option>'].concat(
            sizes.map(size => `<option value="${size.id}">${getSizeOptionLabel(size)}</option>`)
        );
        select.innerHTML = options.join('');
    }

    function setDashboardStageFilter(value) {
        dashboardStageFilter = value || 'All';
        try { localStorage.setItem('dashboardStageFilter', dashboardStageFilter); } catch (e) { }
        updateDashboardMachineOptions();
        renderDashboardTab();
    }



    function renderDashboardTab() {
        const grid = document.getElementById('dashboard-grid');
        if (!grid) return;

        // Safe check
        if (!App.state.machineDailyTotals) App.state.machineDailyTotals = {};

        // Ensure global helper is available
        if (window.ensureDailyTotalsReset) ensureDailyTotalsReset();

        const stageSelect = document.getElementById('dashboardStageFilter');
        if (stageSelect) stageSelect.value = dashboardStageFilter;
        updateDashboardMachineOptions();
        updateDashboardSizeOptions();

        const machines = getMachinesByStage(dashboardStageFilter);
        if (!machines.length) {
            grid.innerHTML = '<div style="grid-column:1/-1; padding:20px; text-align:center; color:var(--text-secondary);">No machines found for this selection.</div>';
            renderSizeChangeRequests();
            return;
        }

        grid.innerHTML = machines.map(machine => {
            const sizeLabel = App.utils.resolveSizeName(getMachineSizeId(machine));
            const status = (machine.status || 'Idle');
            const stage = getMachineStage(machine);
            // DIRECT READ: Ensuring we use the machine object's live data
            const rawProd = machine.dailyProduction;
            const total = parseInt(rawProd || 0, 10);
            // console.log(`[Dashboard Debug] Machine: ${machine.display_name} (${machine.id}), dailyProduction: ${rawProd}, Parsed: ${total}`);
            return `
            <div class="machine-card">
                <div class="machine-header">
                    <div class="machine-name">${getMachineDisplayName(machine)}</div>
                    <div class="machine-status-badge ${status.toLowerCase()}">${status}</div>
                </div>
                <div style="margin-top:12px;">
                    <div style="font-size:0.85em; color:var(--text-secondary);">Stage</div>
                    <div style="font-weight:600;">${stage}</div>
                </div>
                <div style="margin-top:10px;">
                    <div style="font-size:0.85em; color:var(--text-secondary);">Current Size</div>
                    <div style="font-weight:600;">${sizeLabel || 'Not set'}</div>
                </div>
                <div style="margin-top:10px;">
                    <div style="font-size:0.85em; color:var(--text-secondary);">Bags since 8:30 AM</div>
                    <div style="font-size:1.4em; font-weight:700; color:var(--color-primary);">${total}</div>
                </div>
            </div>`;
        }).join('');
        renderSizeChangeRequests();
    }

    function renderSizeChangeRequests() {
        const containers = [
            document.getElementById('dashboard-change-requests'),
            document.getElementById('size-control-change-requests')
        ];
        const requests = Array.isArray(App.state.sizeChangeRequests) ? App.state.sizeChangeRequests : [];
        containers.forEach(container => {
            if (!container) return;
            if (!requests.length) {
                container.innerHTML = '<div style="padding:12px; color:var(--text-secondary);">No pending size change requests.</div>';
                return;
            }
            container.innerHTML = requests.map(req => {
                const stageLabel = window.INVENTORY_STAGE_LABELS && INVENTORY_STAGE_LABELS[req.stage] ? INVENTORY_STAGE_LABELS[req.stage] : (req.stage || '');
                const note = req.note ? `<div style="font-size:0.85em; color:var(--text-secondary); margin-top:4px;">Note: ${req.note}</div>` : '';
                const time = req.requestedAt ? new Date(req.requestedAt).toLocaleString() : '';
                return `
                    <div class="inventory-item" style="display:flex; justify-content:space-between; align-items:center; padding:10px 0; border-bottom:1px dashed rgba(255,255,255,0.1);">
                        <div>
                            <div style="font-weight:600;">${req.machineName || 'Machine'} → ${App.utils.resolveSizeName(req.sizeId)}</div>
                            <div style="font-size:0.85em; color:var(--text-secondary);">${stageLabel}${time ? ' • ' + time : ''}</div>
                            ${note}
                        </div>
                        <button class="success" style="padding:6px 12px;" onclick="completeSizeChangeRequest('${req.id}')">Done</button>
                    </div>`;
            }).join('');
        });
    }

    async function submitSizeChangeRequest() {
        const machineSelect = document.getElementById('dashboardMachineSelect');
        const sizeSelect = document.getElementById('dashboardSizeSelect');
        if (!machineSelect || !sizeSelect) return;
        const machineId = machineSelect.value;
        const sizeId = sizeSelect.value;
        if (!machineId) {
            alert('Select a machine first.');
            return;
        }
        if (!sizeId) {
            alert('Select the target size.');
            return;
        }
        const machine = (App.state.machines || []).find(m => m.id === machineId);
        if (!machine) {
            alert('Machine not found.');
            return;
        }
        const noteInput = document.getElementById('dashboardChangeNote');
        const note = noteInput ? noteInput.value.trim() : '';
        const request = {
            id: `SCR_${Date.now()}`,
            machineId,
            machineName: getMachineDisplayName(machine),
            stage: getMachineStage(machine) || 'Other',
            sizeId,
            note,
            requestedAt: new Date().toISOString()
        };
        if (!Array.isArray(App.state.sizeChangeRequests)) App.state.sizeChangeRequests = [];
        App.state.sizeChangeRequests.push(request);
        // Persist to Firebase so all browsers see the request instantly
        await database.ref(`appState/appState/sizeChangeRequests/${request.id}`).set(request);
        try {
            // persistFactoryAppState removed
        } catch (err) {
            console.error('Unable to save size change request', err);
        }
        if (noteInput) noteInput.value = '';
        renderSizeChangeRequests();
        const machineStage = getMachineStage(machine) || 'Production';
        const stageLabel = window.INVENTORY_STAGE_LABELS ? (INVENTORY_STAGE_LABELS[machineStage] || machineStage) : machineStage;

        recordActionLog('Size Change Request', `Requested ${App.utils.resolveSizeName(sizeId)} on ${getMachineDisplayName(machine)} (${stageLabel})`, {
            machineId,
            sizeId,
            note,
            stage: stageLabel
        });
        alert('Size change request submitted.');
    }

    async function completeSizeChangeRequest(id) {
        if (!Array.isArray(App.state.sizeChangeRequests)) return;
        const request = App.state.sizeChangeRequests.find(req => req.id === id);
        App.state.sizeChangeRequests = App.state.sizeChangeRequests.filter(req => req.id !== id);
        try {
            // Remove from Firebase so all browsers get the update
            await database.ref(`appState/appState/sizeChangeRequests/${id}`).remove();
        } catch (err) {
            console.error('Unable to update requests', err);
        }
        renderSizeChangeRequests();
        renderDashboardTab();
        if (request) {
            // Actually update the machine size in Firebase
            await updateMachineSize(request.machineId, request.sizeId);
            renderMachinesTable();

            const stageLabel = window.INVENTORY_STAGE_LABELS ? (INVENTORY_STAGE_LABELS[request.stage] || request.stage) : (request.stage || '');

            recordActionLog('Size Change Request Completed', `Completed size change for ${request.machineName} in ${stageLabel}`, {
                machineId: request.machineId,
                sizeId: request.sizeId,
                stage: stageLabel
            });
        }
    }

    async function updateMachineSize(id, sizeId) {
        const machine = App.state.machines.find(m => m.id === id);
        if (machine) {
            const previousSizeLabel = App.utils.resolveSizeName(machine.current_size);
            machine.current_size = sizeId;
            await fbPut('machines', id, machine);
            const newSizeLabel = App.utils.resolveSizeName(sizeId);
            recordActionLog('Machine Size Changed', `${getMachineDisplayName(machine)} size changed from ${previousSizeLabel || 'Unset'} to ${newSizeLabel || 'Unset'}`, { machineId: id, previousSize: previousSizeLabel, newSize: newSizeLabel });
        }
    }

    async function updateMachineWireSize(id, sizeId) {
        const machine = App.state.machines.find(m => m.id === id);
        if (machine) {
            const prevLabel = App.utils.resolveSizeName(machine.wire_size_id);
            machine.wire_size_id = sizeId;
            await fbPut('machines', id, machine);
            const newLabel = App.utils.resolveSizeName(sizeId);
            recordActionLog('Machine Wire Size Changed', `${getMachineDisplayName(machine)} wire size changed from ${prevLabel || 'Unset'} to ${newLabel || 'Unset'}`, {
                machineId: id,
                previousSize: prevLabel,
                newSize: newLabel
            });
        }
    }

    async function handleMachineSizeAutocomplete(input, machineId) {
        const dropdown = document.getElementById(`machineSizeDropdown_${machineId}`);
        if (!dropdown) return;

        const search = (input.value || '').trim().toLowerCase();
        if (!search) {
            dropdown.classList.remove('active');
            return;
        }

        // Use cached sizes if available, or fetch
        const sizes = (App.state.sizes && App.state.sizes.list) ? App.state.sizes.list : await fbGetAll('sizes');

        // Filter matches
        const matches = sizes.filter(s => {
            const name = (s.size_name || '').toLowerCase();
            const code = (s.code || '').toLowerCase();
            return name.includes(search) || code.includes(search);
        }).slice(0, 20); // Limit results

        if (matches.length === 0) {
            dropdown.classList.remove('active');
            return;
        }

        dropdown.innerHTML = '';
        matches.forEach(size => {
            const div = document.createElement('div');
            div.className = 'autocomplete-item';
            // Show Name and Code clearly
            div.innerHTML = `<strong>${size.size_name}</strong> <span style="color:#666; font-size:0.9em;">(${size.code || 'No Code'})</span>`;

            div.onclick = () => {
                // Set input value to Name (standard behavior)
                input.value = size.size_name;
                dropdown.classList.remove('active');

                // Trigger the existing change handler logic
                handleMachineSizeInput(size.size_name, machineId);
            };
            dropdown.appendChild(div);
        });

        dropdown.classList.add('active');
    }

    function handleMachineSizeInput(value, machineId) {
        const cleaned = (value || '').trim();
        if (!cleaned) {
            updateMachineSize(machineId, '');
            renderMachinesTable();
            return;
        }
        const size = findSizeByLabel(cleaned);
        if (!size) {
            // alert('⚠️ Please select a valid size from the list.'); // Can be annoying if typing
            renderMachinesTable(); // Revert
            return;
        }
        updateMachineSize(machineId, size.id);
        renderMachinesTable();
    }

    async function handleMachineWireSizeAutocomplete(input, machineId) {
        const dropdown = document.getElementById(`machineWireSizeDropdown_${machineId}`);
        if (!dropdown) return;

        const search = (input.value || '').trim().toLowerCase();
        if (!search) {
            dropdown.classList.remove('active');
            return;
        }

        const sizes = (App.state.sizes && App.state.sizes.list) ? App.state.sizes.list : await fbGetAll('sizes');
        const matches = sizes.filter(s => {
            if (s.type !== 'Wire') return false;
            const name = (s.size_name || '').toLowerCase();
            const code = (s.code || '').toLowerCase();
            const wire = (s.wire_name || '').toLowerCase();
            return name.includes(search) || code.includes(search) || wire.includes(search);
        }).slice(0, 20);

        if (!matches.length) {
            dropdown.classList.remove('active');
            return;
        }

        dropdown.innerHTML = '';
        matches.forEach(size => {
            const div = document.createElement('div');
            div.className = 'autocomplete-item';
            div.innerHTML = `<strong>${size.size_name || size.wire_name || size.code || 'Size'}</strong> <span style="color:#666; font-size:0.9em;">(${size.code || 'No Code'})</span>`;
            div.onclick = () => {
                input.value = size.size_name || size.wire_name || size.code || '';
                dropdown.classList.remove('active');
                handleMachineWireSizeInput(size.id, machineId);
            };
            dropdown.appendChild(div);
        });

        dropdown.classList.add('active');
    }

    async function handleMachineWireSizeInput(sizeIdOrLabel, machineId) {
        const size = findSizeByLabel(sizeIdOrLabel) || (Array.isArray(App.state.sizes.list) ? App.state.sizes.list.find(s => s.id === sizeIdOrLabel) : null);
        if (!size) {
            renderMachinesTable();
            return;
        }

        await updateMachineWireSize(machineId, size.id);
        App.ui.showToast('Wire size saved', 'success');
        renderMachinesTable();
    }

    function openAddMachineModal() {
        // Create modal if not exists
        let modal = document.getElementById('addMachineModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.className = 'modal';
            modal.id = 'addMachineModal';
            modal.innerHTML = `
                <div class="modal-content">
                    <span class="modal-close" onclick="closeModal('addMachineModal')">&times;</span>
                    <h3>Add New Machine</h3>
                    <form onsubmit="saveMachine(event)">
                        <div class="form-group">
                            <label class="form-label">Machine Type *</label>
                            <select class="form-control" id="machineType" required>
                                <option value="">Select Type</option>
                                <option value="Header">Header</option>
                                <option value="SDS">SDS</option>
                                <option value="Rolling">Rolling</option>
                                <option value="Furnace">Furnace</option>
                                <option value="Tampering">Tampering</option>
                                <option value="Plating">Plating</option>
                                <option value="Other">Other</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Display Name *</label>
                            <input type="text" class="form-control" id="machineDisplayName" required>
                        </div>
                        <button type="submit" class="btn btn--primary">Save Machine</button>
                    </form>
                </div>
                `;
            document.body.appendChild(modal);
        }
        modal.style.display = 'flex';
        modal.classList.add('active');
    }

    async function saveMachine(event) {
        if (event) event.preventDefault();

        const type = document.getElementById('machineType').value;
        const name = document.getElementById('machineDisplayName').value.trim();

        if (!type || !name) {
            console.warn('Machine type or name missing');
            return;
        }

        const machine = {
            id: 'machine-' + Date.now(),
            machine_type: type,
            display_name: name,
            status: 'Idle',
            current_size: ''
        };

        try {
            App.state.machines.push(machine);
            await fbPut('machines', machine.id, machine);

            closeModal('addMachineModal');
            renderMachinesTable();
            recordActionLog('Machine Created', `Created machine ${name} (${type})`, {
                entityType: 'machine',
                entityId: machine.id,
                machineId: machine.id,
                machineName: name,
                type
            });
            App.ui.showToast(`Machine "${name}" added successfully!`, 'success');
        } catch (err) {
            App.ui.reportIssue('Error saving machine', err, 'error');
        }
    }

    function editMachine(machineId) {
        const machine = App.state.machines.find(m => m.id === machineId);
        if (!machine) return;

        let modal = document.getElementById('editMachineModal');
        if (modal) modal.remove();

        modal = document.createElement('div');
        modal.className = 'modal';
        modal.id = 'editMachineModal';
        modal.innerHTML = `
            <div class="modal-content">
                <span class="modal-close" onclick="closeModal('editMachineModal')">&times;</span>
                <h3>Edit Machine</h3>
                <form onsubmit="updateMachine(event, '${machineId}')">
                    <div class="form-group">
                        <label class="form-label">Machine Type *</label>
                        <select class="form-control" id="editMachineType" required>
                            <option value="Header" ${machine.machine_type === 'Header' ? 'selected' : ''}>Header</option>
                            <option value="SDS" ${machine.machine_type === 'SDS' ? 'selected' : ''}>SDS</option>
                            <option value="Rolling" ${machine.machine_type === 'Rolling' ? 'selected' : ''}>Rolling</option>
                            <option value="Furnace" ${machine.machine_type === 'Furnace' ? 'selected' : ''}>Furnace</option>
                            <option value="Tampering" ${machine.machine_type === 'Tampering' ? 'selected' : ''}>Tampering</option>
                            <option value="Plating" ${machine.machine_type === 'Plating' ? 'selected' : ''}>Plating</option>
                            <option value="Other" ${machine.machine_type === 'Other' ? 'selected' : ''}>Other</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Display Name *</label>
                        <input type="text" class="form-control" id="editMachineDisplayName" value="${machine.display_name}" required>
                    </div>
                    <button type="submit" class="btn btn--primary">Update Machine</button>
                </form>
            </div>
        `;
        document.body.appendChild(modal);
        modal.style.display = 'flex';
        modal.classList.add('active');
    }

    async function updateMachine(event, machineId) {
        event.preventDefault();
        const type = document.getElementById('editMachineType').value;
        const name = document.getElementById('editMachineDisplayName').value.trim();
        if (!type || !name) return;

        const machine = App.state.machines.find(m => m.id === machineId);
        if (machine) {
            const previousName = machine.display_name;
            const previousType = machine.machine_type;
            machine.machine_type = type;
            machine.display_name = name;
            await fbPut('machines', machineId, machine);

            closeModal('editMachineModal');
            renderMachinesTable();
            recordActionLog('Machine Updated', `Updated machine ${previousName} (${previousType}) → ${name} (${type})`, { machineId, previousName, previousType, newName: name, newType: type });
            alert(`✅ Machine updated successfully!`);
        }
    }

    async function deleteMachine(machineId) {
        if (!confirm('Are you sure you want to delete this machine? This may affect production tracking.')) return;

        try {
            const machine = App.state.machines.find(m => m.id === machineId);
            App.state.machines = App.state.machines.filter(m => m.id !== machineId);
            await fbDelete('machines', machineId);
            renderMachinesTable();
            recordActionLog('Machine Deleted', `Deleted machine ${machine ? getMachineDisplayName(machine) : machineId}`, {
                entityType: 'machine',
                entityId: machineId,
                machineId,
                machineName: machine ? getMachineDisplayName(machine) : machineId
            });
            App.ui.showToast('Machine deleted successfully!', 'success');
        } catch (err) {
            App.ui.reportIssue('Error deleting machine', err, 'error');
        }
    }

    async function forceReinitializeMachines() {
        if (confirm('Are you sure you want to reset all machines to default? This cannot be undone.')) {
            App.state.machines = [];
            // Delete all from firebase first
            const machines = await fbGetAll('machines');
            for (const m of machines) {
                await fbDelete('machines', m.id);
            }
            if (window.initializeMachines) initializeMachines();
            alert('✅ Machines reset to default!');
        }
    }

    function toggleMachineSelected(machineId) {
        // Placeholder for bulk selection logic
    }

    function setMachineFilter(type) {
        machineFilter = type; // Ensure global var is used or window.machineFilter
        try { localStorage.setItem('machineFilter', type); } catch (e) { }
        const select = document.getElementById('machineFilterSelect');
        if (select) select.value = type;
        renderMachinesTable();
        // Assuming updatePackingSizeOptions is global
        if (window.updatePackingSizeOptions) updatePackingSizeOptions();
    }

    // EXPORTS to Global Scope
    window.getSizeOptionLabel = getSizeOptionLabel;
    window.findSizeByLabel = findSizeByLabel;
    window.getMachineDisplayName = getMachineDisplayName;
    window.getMachineSizeId = getMachineSizeId;
    window.getMachineStage = getMachineStage;
    window.renderMachinesTable = renderMachinesTable;
    window.updateMachineStatus = updateMachineStatus;
    window.getMachinesByStage = getMachinesByStage;
    window.updateDashboardMachineOptions = updateDashboardMachineOptions;
    window.updateDashboardSizeOptions = updateDashboardSizeOptions;
    window.setDashboardStageFilter = setDashboardStageFilter;
    window.renderDashboardTab = renderDashboardTab;
    window.renderSizeChangeRequests = renderSizeChangeRequests;
    window.submitSizeChangeRequest = submitSizeChangeRequest;
    window.completeSizeChangeRequest = completeSizeChangeRequest;
    window.updateMachineSize = updateMachineSize;
    window.handleMachineSizeAutocomplete = handleMachineSizeAutocomplete;
    window.handleMachineSizeInput = handleMachineSizeInput;
    window.updateMachineWireSize = updateMachineWireSize;
    window.handleMachineWireSizeAutocomplete = handleMachineWireSizeAutocomplete;
    window.handleMachineWireSizeInput = handleMachineWireSizeInput;
    window.openAddMachineModal = openAddMachineModal;
    window.saveMachine = saveMachine;
    window.editMachine = editMachine;
    window.updateMachine = updateMachine;
    window.addOneBag = addOneBag;
    window.resetClicker = resetClicker;
    window.deleteMachine = deleteMachine;
    window.forceReinitializeMachines = forceReinitializeMachines;
    window.toggleMachineSelected = toggleMachineSelected;
    window.setMachineFilter = setMachineFilter;

    // Override switchMastersSubtab to handle machines (same as original logic)
    // We attach this safely
    window.switchMastersSubtab = function (id, btn) {
        document.querySelectorAll('#masters .subtab-content').forEach(el => el.classList.remove('active'));
        document.querySelectorAll('#masters .subtab-btn').forEach(el => el.classList.remove('active'));

        const el = document.getElementById(id);
        if (el) el.classList.add('active');
        if (btn) btn.classList.add('active');

        if (id === 'masters-machines') {
            renderMachinesTable();
        } else if (id === 'masters-wire-sizes') {
            if (window.refreshWireSizesTable) refreshWireSizesTable();
        }
        if (window.applyMastersSearchFilter) window.applyMastersSearchFilter();
    };

    // Exposed global function for the "Refresh Performance" button
    window.refreshMachinePerformance = async function () {
        try {
            App.ui.showToast('Refreshing performance data...', 'info');

            // Force fetch fresh data
            const machines = await fbGetAll('machines');

            // Update State
            App.state.machines = machines || [];
            if (App.cache && App.cache.machinesById) {
                const map = {};
                App.state.machines.forEach(m => map[m.id] = m);
                App.cache.machinesById = map;
            }

            // Re-calc Daily Totals if needed
            if (window.ensureDailyTotalsReset) ensureDailyTotalsReset();

            // Re-render
            renderDashboardTab();
            if (window.renderMachinesTable) renderMachinesTable();

            App.ui.showToast('Performance data updated', 'success');
        } catch (err) {
            console.error('Error refreshing performance:', err);
            App.ui.showToast('Failed to refresh data', 'error');
        }
    };

})();
