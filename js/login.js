// ========== LOGIN HANDLER ==========
window.handleLogin = async function () {
    const userField = document.getElementById('loginUsername');
    const passField = document.getElementById('loginPassword');
    const errorField = document.getElementById('loginError');
    const btn = document.querySelector('.login-btn');

    errorField.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Verifying...';

    try {
        // Load auth data first (now that we're authenticated)
        await App.auth.loadAuthData();

        const user = await App.auth.login(userField.value, passField.value);
        App.auth.setCurrentUser(user);

        // Initialize app if not done with safety timeout
        if (!window.appInitialized) {
            const initPromise = (typeof initApp === 'function') ? initApp() : Promise.resolve();

            // Timeout after 10 seconds
            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('Initialization timed out. Please try again or check connection.')), 10000)
            );

            await Promise.race([initPromise, timeoutPromise]);
            window.appInitialized = true;
        }

        // Initialize machines with safety timeout
        if (!window.machinesInitialized && typeof initializeMachines === 'function') {
            const machinesPromise = initializeMachines();
            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('Machine loading timed out.')), 10000)
            );
            await Promise.race([machinesPromise, timeoutPromise]);
            window.machinesInitialized = true;
        }

    } catch (err) {
        errorField.textContent = err.message || 'Login failed';
        btn.disabled = false;
        btn.textContent = 'Login System';
    }
};

document.addEventListener('DOMContentLoaded', function () {
    // Login
    const loginBtn = document.querySelector('.login-btn');
    if (loginBtn) loginBtn.addEventListener('click', handleLogin);
});
