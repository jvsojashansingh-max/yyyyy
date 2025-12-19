/**
 * AUTHENTICATION MODULE
 * Handles user login, session management, and system bootstrapping.
 * Namespaced under App.auth
 */

(function () {

    // Ensure App namespace exists
    window.App = window.App || {};
    window.App.auth = window.App.auth || {};

    /**
     * Emergency System Bootstrap
     * Creates a default Admin role and 'admin' user.
     * Use this if the database is wiped or you are locked out.
     */
    async function bootstrapSystem() {
        if (!confirm("⚠️ This will overwrite the 'Admin' role and 'admin' user. Continue?")) return;

        console.log("Bootstrapping System...");
        try {
            // 1. Create Admin Role
            await firebase.database().ref('roles/Admin').set({
                id: 'Admin',
                name: 'Administrator',
                permissions: {
                    editInvoices: true,
                    deleteInvoices: true,
                    manageMasters: true,
                    viewReports: true,
                    manageUsers: true
                }
            });

            // 2. Create Admin User
            await firebase.database().ref('users/admin').set({
                id: 'admin',
                username: 'admin',
                password: '123', // Default Password
                displayName: 'System Admin',
                roleId: 'Admin',
                isActive: true
            });

            alert("✅ System Bootstrapped! \nUser: admin\nPass: 123");
            window.location.reload();
        } catch (err) {
            console.error("Bootstrap Failed", err);
            alert("Error: " + err.message);
        }
    }

    // Expose globally for console access or UI button
    window.bootstrapSystem = bootstrapSystem;
    App.auth.bootstrapSystem = bootstrapSystem;


    // ========== AUTH LOGIC ==========
    App.auth.loadAuthData = async function () {
        try {
            // Load Roles
            const roleSnap = await firebase.database().ref('roles').once('value');
            const roles = {};
            roleSnap.forEach(child => {
                const val = child.val();
                if (val) {
                    val.id = val.id || child.key;
                    roles[val.id] = val;
                }
            });
            App.auth.rolesById = roles;

            // Load Users
            const snapshot = await firebase.database().ref('users').once('value');
            const users = {};
            const usersByUsername = {};
            snapshot.forEach(child => {
                const val = child.val();
                if (val) {
                    val.id = val.id || child.key;
                    users[val.id] = val;
                    if (val.username) {
                        usersByUsername[val.username.toLowerCase()] = val;
                    }
                }
            });
            App.auth.usersById = users;
            App.auth.usersByUsername = usersByUsername;
            // console.log('Loaded users:', Object.keys(users).length, 'Roles:', Object.keys(roles).length);
        } catch (err) {
            console.error('Failed to load auth data', err);
        }
    };

    App.auth.login = async function (username, password) {
        if (!username || !password) throw new Error('Username and password required');
        const normUser = username.trim().toLowerCase();
        const user = App.auth.usersByUsername[normUser];

        if (!user) throw new Error('Invalid username');
        if (user.password !== password) throw new Error('Invalid password');
        if (user.isActive === false) throw new Error('User is inactive');

        return user;
    };

    App.auth.setCurrentUser = function (user) {
        App.auth.currentUser = user;

        // Link single role
        const roleId = user.roleId || 'Admin';
        const role = App.auth.rolesById[roleId];

        App.state.currentUser = {
            id: user.id,
            name: user.displayName || user.username,
            username: user.username,
            role: roleId,
            roleName: role ? role.name : roleId,
            isAdmin: (roleId === 'Admin')
        };
        App.state.role = App.state.currentUser.role;

        // Persist session
        localStorage.setItem('factoryUserId', user.id);

        // Update UI Visibility based on Role
        if (typeof applyRoleVisibility === 'function') {
            applyRoleVisibility();
        }

        // Update UI
        document.body.classList.remove('logged-out');
        document.body.classList.add('logged-in');

        // Log
        if (window.recordActionLog) {
            recordActionLog('Login', 'User logged in', {
                userId: user.id,
                username: user.username,
                role: roleId
            });
        }
    };

    App.auth.logout = function () {
        App.auth.currentUser = null;
        App.state.currentUser = null;
        localStorage.removeItem('factoryUserId');
        window.location.reload();
    };

    // Global Helpers
    window.handleLogin = async function () {
        const usernameInput = document.getElementById('loginUsername');
        const passwordInput = document.getElementById('loginPassword');
        const errorDiv = document.getElementById('loginError');

        const username = usernameInput.value.trim();
        const password = passwordInput.value.trim();

        if (errorDiv) {
            errorDiv.textContent = '';
            errorDiv.style.display = 'none';
        }

        if (!username || !password) {
            if (errorDiv) {
                errorDiv.textContent = 'Please enter both username and password';
                errorDiv.style.display = 'block';
            }
            return;
        }

        try {
            const user = await App.auth.login(username, password);
            App.auth.setCurrentUser(user);

            // Initialize App components
            if (typeof window.initApp === 'function') await window.initApp();
            window.appInitialized = true;
            if (typeof window.initializeMachines === 'function') await window.initializeMachines();
            window.machinesInitialized = true;

            // Clear fields
            usernameInput.value = '';
            passwordInput.value = '';

        } catch (err) {
            console.error('Login failed', err);
            if (errorDiv) {
                errorDiv.textContent = err.message;
                errorDiv.style.display = 'block';
            }
        }
    };

    window.restoreSessionIfAny = async function () {
        const userId = localStorage.getItem('factoryUserId');
        if (!userId) return false;

        const user = App.auth.usersById[userId];
        if (user && user.isActive !== false) {
            // console.log('Restoring session for', user.username);
            App.auth.setCurrentUser(user);
            return true;
        } else {
            localStorage.removeItem('factoryUserId');
            return false;
        }
    };

})();
