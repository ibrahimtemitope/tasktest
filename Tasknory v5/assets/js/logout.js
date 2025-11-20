// Universal Logout System
class LogoutManager {
    constructor() {
        this.currentRole = null;
        this.redirectUrls = {
            'freelancer': '/freelancer/login.html',
            'client': '/client/login.html', 
            'admin': '/admin/login.html',
            'default': '/auth/login.html'
        };
    }

    async init() {
        await this.determineCurrentRole();
        this.setupLogoutListeners();
    }

    async determineCurrentRole() {
        try {
            // Try to get role from multiple sources in order of priority
            const { supabase } = await import('../../supabase/config.js');
            const { data: { user } } = await supabase.auth.getUser();
            
            if (!user) {
                this.currentRole = this.getRoleFromStorage() || 'default';
                return;
            }

            // 1. First try users table
            const { data: userData, error } = await supabase
                .from('users')
                .select('role')
                .eq('id', user.id)
                .single();

            if (!error && userData) {
                this.currentRole = userData.role;
                this.saveRoleToStorage(userData.role);
                return;
            }

            // 2. Fallback to user metadata
            if (user.user_metadata?.role) {
                this.currentRole = user.user_metadata.role;
                this.saveRoleToStorage(user.user_metadata.role);
                return;
            }

            // 3. Fallback to app metadata
            if (user.app_metadata?.role) {
                this.currentRole = user.app_metadata.role;
                this.saveRoleToStorage(user.app_metadata.role);
                return;
            }

            // 4. Final fallback
            this.currentRole = this.getRoleFromStorage() || 'default';

        } catch (error) {
            console.error('Error determining role:', error);
            this.currentRole = this.getRoleFromStorage() || 'default';
        }
    }

    getRoleFromStorage() {
        return localStorage.getItem('user_role');
    }

    saveRoleToStorage(role) {
        localStorage.setItem('user_role', role);
    }

    clearRoleFromStorage() {
        localStorage.removeItem('user_role');
    }

    setupLogoutListeners() {
        // Listen for all logout links/buttons
        document.addEventListener('click', (e) => {
            const logoutElement = e.target.closest('.logout, [data-logout]');
            if (logoutElement) {
                e.preventDefault();
                this.handleLogout();
            }
        });

        // Also support programmatic logout
        window.performLogout = () => this.handleLogout();
    }

    async handleLogout() {
        try {
            // Store current role before logging out
            const roleToRedirect = this.currentRole || this.getRoleFromStorage() || 'default';
            
            console.log('Logging out user with role:', roleToRedirect);

            // Perform logout
            const { supabase } = await import('../../supabase/config.js');
            const { error } = await supabase.auth.signOut();

            if (error) {
                console.error('Logout error:', error);
                // Still redirect even if logout fails
            }

            // Clear local storage except for theme preference
            const theme = localStorage.getItem('theme');
            const chatTheme = localStorage.getItem('chat-theme');
            localStorage.clear();
            
            // Restore theme preferences
            if (theme) localStorage.setItem('theme', theme);
            if (chatTheme) localStorage.setItem('chat-theme', chatTheme);

            // Clear session storage
            sessionStorage.clear();

            // Redirect to role-specific login page
            const redirectUrl = this.redirectUrls[roleToRedirect] || this.redirectUrls.default;
            console.log('Redirecting to:', redirectUrl);
            
            // Add logout success parameter
            const separator = redirectUrl.includes('?') ? '&' : '?';
            window.location.href = `${redirectUrl}${separator}logout_success=true`;

        } catch (error) {
            console.error('Logout process error:', error);
            // Fallback redirect
            window.location.href = '/auth/login.html?logout_success=true';
        }
    }

    // Method to manually set role (useful for role switching)
    setCurrentRole(role) {
        if (['freelancer', 'client', 'admin'].includes(role)) {
            this.currentRole = role;
            this.saveRoleToStorage(role);
        }
    }

    // Method to get current redirect URL
    getRedirectUrl() {
        const role = this.currentRole || this.getRoleFromStorage() || 'default';
        return this.redirectUrls[role];
    }
}

// Create global instance
const logoutManager = new LogoutManager();

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', async () => {
    await logoutManager.init();
});

// Export for module use
if (typeof module !== 'undefined' && module.exports) {
    module.exports = logoutManager;
}