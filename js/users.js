
// --- USERS LOGIC ---
function renderUsersTab() {
    const tbody = document.querySelector('#usersTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const users = App.auth.usersById || {};
    Object.values(users).forEach(user => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${user.username}</td>
            <td>${user.displayName || ''}</td>
            <td>${user.roleId || 'Admin'}</td>
            <td>${user.isActive !== false ? '✅ Active' : '❌ Inactive'}</td>
            <td>
                <button class="btn btn-sm btn-secondary" onclick="editUser('${user.id}')">✏️ Edit</button>
            </td>
        `;
        tbody.appendChild(tr);
    });

    // Populate Role Select in User Form
    const roleSelect = document.getElementById('editUserRole');
    if (roleSelect) {
        roleSelect.innerHTML = '';
        const roles = App.auth.rolesById || {};
        Object.values(roles).forEach(role => {
            const opt = document.createElement('option');
            opt.value = role.id;
            opt.textContent = role.name || role.id;
            roleSelect.appendChild(opt);
        });
        // Add Admin fallback if not present
        if (!roles['Admin']) {
            const opt = document.createElement('option');
            opt.value = 'Admin';
            opt.textContent = 'Admin';
            roleSelect.appendChild(opt);
        }
        roleSelect.multiple = false;
    }
}

function editUser(userId) {
    const user = App.auth.usersById[userId];
    if (!user) return;

    document.getElementById('editUserId').value = user.id;
    document.getElementById('editUserUsername').value = user.username;
    document.getElementById('editUserDisplayName').value = user.displayName || '';
    document.getElementById('editUserPassword').value = user.password;
    document.getElementById('editUserRole').value = user.roleId || 'Admin';
    document.getElementById('editUserActive').checked = user.isActive !== false;

    // Scroll to form
    document.getElementById('editUserUsername').scrollIntoView({ behavior: 'smooth' });
}

function clearUserForm() {
    document.getElementById('editUserId').value = '';
    document.getElementById('editUserUsername').value = '';
    document.getElementById('editUserDisplayName').value = '';
    document.getElementById('editUserPassword').value = '';
    document.getElementById('editUserRole').value = 'Admin';
    document.getElementById('editUserActive').checked = true;
}

async function saveUser() {
    const idInput = document.getElementById('editUserId');
    const usernameInput = document.getElementById('editUserUsername');
    const nameInput = document.getElementById('editUserDisplayName');
    const passInput = document.getElementById('editUserPassword');
    const roleInput = document.getElementById('editUserRole');
    const activeInput = document.getElementById('editUserActive');

    const username = usernameInput.value.trim();
    const password = passInput.value.trim();

    if (!username || !password) {
        alert('Username and Password are required');
        return;
    }

    let userId = idInput.value;
    if (!userId) {
        // Create new ID
        userId = 'U-' + Date.now();
    }

    const userData = {
        id: userId,
        username: username,
        displayName: nameInput.value.trim(),
        password: password,
        roleId: roleInput.value,
        isActive: activeInput.checked
    };

    try {
        await firebase.database().ref('users/' + userId).set(userData);

        // Update local cache
        App.auth.usersById[userId] = userData;
        App.auth.usersByUsername[username.toLowerCase()] = userData;

        alert('User saved successfully');
        if (window.recordActionLog) {
            recordActionLog('UserSave', `Saved user ${username}`, { userId: userId, roleId: userData.roleId });
        }

        renderUsersTab();
        clearUserForm();

    } catch (err) {
        console.error(err);
        alert('Error saving user: ' + err.message);
    }
}

// ========== ROLES LOGIC ==========
function switchUsersSubtab(subId, btn) {
    document.querySelectorAll('#users .subtab-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('#users .subtab-btn').forEach(el => el.classList.remove('active'));

    document.getElementById(subId).classList.add('active');
    if (btn) btn.classList.add('active');

    if (subId === 'users-roles') renderRolesTab();
    if (subId === 'users-list') renderUsersTab();
}

function renderRolesTab() {
    const select = document.getElementById('roleSelect');
    if (!select) return;

    // Populate Role Select
    select.innerHTML = '<option value="">-- Create New Role --</option>';
    const roles = App.auth.rolesById || {};
    Object.values(roles).forEach(role => {
        const opt = document.createElement('option');
        opt.value = role.id;
        opt.textContent = role.name || role.id;
        select.appendChild(opt);
    });

    // Render Checkboxes
    const container = document.getElementById('roleAllowedTabs');
    if (container) {
        container.innerHTML = '';

        const TAB_LABELS = {
            'dashboard': 'Dashboard',
            'sales': 'Sales',
            'purchase': 'Purchase',
            'inventory': 'Inventory',
            'production-entry': 'Production Entry',
            'production-new': 'Production (New)',
            'packing': 'Packing',
            'reports': 'Reports',
            'ledger': 'Ledger',
            'size-control': 'Machine Size Control',
            'masters': 'Masters',

            'users': 'Users & Roles'
        };

        ALL_TABS.forEach(tabId => {
            if (tabId === 'users') return; // Don't allow disabling users tab easily? Or maybe yes? Let's allow it.

            const labelText = TAB_LABELS[tabId] || (tabId.charAt(0).toUpperCase() + tabId.slice(1));

            const label = document.createElement('label');
            label.innerHTML = `
                <input type="checkbox" value="${tabId}" id="chk_role_${tabId}">
                ${labelText}
            `;
            container.appendChild(label);
        });
    }

    // Render Machine Type Checkboxes
    const machineTypesContainer = document.getElementById('roleAllowedMachineTypes');
    if (machineTypesContainer) {
        machineTypesContainer.innerHTML = '';
        const MACHINE_TYPES = ['Header', 'SDS', 'Rolling', 'Furnace', 'Tampering', 'Plating', 'Other'];

        MACHINE_TYPES.forEach(type => {
            const label = document.createElement('label');
            label.innerHTML = `
                <input type="checkbox" value="${type}" id="chk_role_machine_${type}">
                ${type}
            `;
            machineTypesContainer.appendChild(label);
        });
    }

    // Render Capabilities Checkboxes
    const capabilitiesContainer = document.getElementById('roleCapabilities');
    if (capabilitiesContainer) {
        capabilitiesContainer.innerHTML = '';
        const CAPABILITIES = [
            { id: 'editInvoices', label: 'Edit Invoices' },
            { id: 'deleteInvoices', label: 'Delete Invoices' },
            { id: 'manageMasters', label: 'Manage Masters (Customers, Suppliers, Sizes)' },
            { id: 'viewReports', label: 'View Reports' },
            { id: 'manageUsers', label: 'Manage Users & Roles' }
        ];

        CAPABILITIES.forEach(cap => {
            const label = document.createElement('label');
            label.innerHTML = `
                <input type="checkbox" value="${cap.id}" id="chk_role_cap_${cap.id}">
                ${cap.label}
            `;
            capabilitiesContainer.appendChild(label);
        });
    }
}

function loadRoleForEdit() {
    const roleId = document.getElementById('roleSelect').value;
    const idInput = document.getElementById('roleIdInput');
    const descInput = document.getElementById('roleDescriptionInput');

    if (!roleId) {
        // New Role
        idInput.value = '';
        idInput.disabled = false;
        descInput.value = '';
        // Uncheck all
        document.querySelectorAll('#roleAllowedTabs input').forEach(chk => chk.checked = false);
        document.querySelectorAll('#roleAllowedMachineTypes input').forEach(chk => chk.checked = false);
        document.querySelectorAll('#roleCapabilities input').forEach(chk => chk.checked = false);
        return;
    }

    const role = App.auth.rolesById[roleId];
    if (role) {
        idInput.value = role.id;
        idInput.disabled = true; // Cannot change ID of existing role
        descInput.value = role.description || '';

        // Set checkboxes
        document.querySelectorAll('#roleAllowedTabs input').forEach(chk => {
            chk.checked = !!(role.allowedTabs && role.allowedTabs[chk.value]);
        });

        // Set machine type checkboxes
        document.querySelectorAll('#roleAllowedMachineTypes input').forEach(chk => {
            chk.checked = !!(role.allowedMachineTypes && role.allowedMachineTypes[chk.value]);
        });

        // Set capability checkboxes
        document.querySelectorAll('#roleCapabilities input').forEach(chk => {
            chk.checked = !!(role.permissions && role.permissions[chk.value]);
        });
    }
}

async function saveRole() {
    const idInput = document.getElementById('roleIdInput');
    const descInput = document.getElementById('roleDescriptionInput');
    const roleId = idInput.value.trim();

    if (!roleId) {
        alert('Please enter a Role ID');
        return;
    }

    const allowedTabs = {};
    document.querySelectorAll('#roleAllowedTabs input').forEach(chk => {
        if (chk.checked) allowedTabs[chk.value] = true;
    });

    const allowedMachineTypes = {};
    document.querySelectorAll('#roleAllowedMachineTypes input').forEach(chk => {
        if (chk.checked) allowedMachineTypes[chk.value] = true;
    });

    const permissions = {};
    document.querySelectorAll('#roleCapabilities input').forEach(chk => {
        if (chk.checked) permissions[chk.value] = true;
    });

    const roleData = {
        id: roleId,
        name: roleId,
        description: descInput.value.trim(),
        allowedTabs: allowedTabs,
        allowedMachineTypes: allowedMachineTypes,
        permissions: permissions
    };

    try {
        await firebase.database().ref('roles/' + roleId).set(roleData);

        // Update local cache
        App.auth.rolesById[roleId] = roleData;

        alert('Role saved successfully');
        if (window.recordActionLog) {
            recordActionLog('RoleSave', `Saved role ${roleId}`, { roleId: roleId });
        }

        // Refresh UI
        renderRolesTab();
        document.getElementById('roleSelect').value = roleId;
        loadRoleForEdit();

        // If current user is affected, re-apply visibility
        const currentUser = (window.App && App.auth && App.auth.currentUser) || null;
        if (currentUser && (currentUser.role === roleId || currentUser.roleId === roleId)) {
            if (typeof applyRoleVisibility === 'function') applyRoleVisibility();
        }

    } catch (err) {
        console.error(err);
        alert('Error saving role: ' + err.message);
    }
}

async function deleteRole() {
    const roleId = document.getElementById('roleIdInput').value;
    if (!roleId) return;

    if (roleId === 'Admin') {
        alert('Cannot delete Admin role');
        return;
    }

    if (!confirm(`Are you sure you want to delete role "${roleId}"?`)) return;

    try {
        await firebase.database().ref('roles/' + roleId).remove();
        delete App.auth.rolesById[roleId];

        alert('Role deleted');
        if (window.recordActionLog) {
            recordActionLog('RoleDelete', `Deleted role ${roleId}`, { roleId: roleId });
        }

        renderRolesTab();
        loadRoleForEdit(); // Reset form
    } catch (err) {
        console.error(err);
        alert('Error deleting role');
    }
}

// ========== PERMISSIONS LOGIC ==========
function getCurrentUser() {
    return (window.App && App.auth && App.auth.currentUser) ||
        (window.App && App.state && App.state.currentUser) ||
        null;
}

function getCurrentRole() {
    if (!App.auth.currentUser) return null;
    const roleId = App.auth.currentUser.role || App.auth.currentUser.roleId;
    return App.auth.rolesById[roleId];
}

function getCurrentRoleMachineTypes() {
    const role = getCurrentRole();
    if (!role || !role.allowedMachineTypes) {
        // No restriction defined for this role -> see all machines
        return null;
    }

    const allowed = Object.keys(role.allowedMachineTypes)
        .filter(t => role.allowedMachineTypes[t]);

    // If empty, treat as "no restriction" (backwards compatibility)
    if (allowed.length === 0) return null;

    return allowed;
}

function getCurrentRoleId() {
    const user = getCurrentUser();
    if (user) return user.role || user.roleId || 'Admin';
    return App.state.role || 'Admin';
}

function canAccessTab(tabId) {
    const role = getCurrentRole();
    // If no role defined (or Admin), allow everything by default
    if (!role) return true;
    // If role has no allowedTabs map, allow everything (backward compatibility)
    if (!role.allowedTabs) return true;

    // Otherwise check specific permission
    return !!role.allowedTabs[tabId];
}

function applyRoleVisibility() {
    const role = getCurrentRole();
    // console.log('Applying role visibility for:', role ? role.id : 'Admin (default)');

    const allTabs = window.ALL_TABS || ['dashboard', 'sales', 'purchase', 'inventory', 'production-entry', 'packing', 'reports', 'ledger', 'size-control', 'masters', 'users'];

    allTabs.forEach(tabId => {
        const allowed = canAccessTab(tabId);
        const btn = document.querySelector(`.sidebar .tab-button[data-tab-id="${tabId}"]`);
        if (btn) {
            btn.style.display = allowed ? 'flex' : 'none';
        }
    });

    // Check if current active tab is allowed
    const activeTab = document.querySelector('.tab-content.active');
    if (activeTab) {
        const activeId = activeTab.id;
        if (!canAccessTab(activeId)) {
            // Switch to first allowed tab
            const firstAllowed = allTabs.find(id => canAccessTab(id));
            if (firstAllowed) {
                console.warn(`Current tab ${activeId} not allowed, switching to ${firstAllowed}`);
                // Assuming switchMainTab is available globally or needs to be safe
                if (typeof switchMainTab === 'function') {
                    switchMainTab(firstAllowed, document.querySelector(`.sidebar .tab-button[data-tab-id="${firstAllowed}"]`));
                }
            }
        }
    }
}
