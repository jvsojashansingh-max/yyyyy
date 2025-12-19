/**
 * SCHEMA VALIDATION MODULE
 * Enforces data integrity before writing to Firebase.
 * Namespaced under App.schema
 */

(function () {
    window.App = window.App || {};

    const SchemaValidator = {

        // Validation Rules for each store
        rules: {
            customers: (data) => {
                if (!data.name) return "Customer Name is required";
                return null;
            },
            suppliers: (data) => {
                if (!data.name) return "Supplier Name is required";
                return null;
            },
            sizes: (data) => {
                if (!data.size_name && !data.sizeName) return "Size Name is required";
                // Standardize check
                return null;
            },
            salesInvoices: (data) => {
                if (!data.date) return "Invoice Date is required";
                if (!data.partyId) return "Customer is required";
                if (!data.lines || data.lines.length === 0) return "At least one line item is required";
                return null;
            },
            purchaseInvoices: (data) => {
                if (!data.date) return "Invoice Date is required";
                if (!data.partyId) return "Supplier is required";
                if (!data.lines || data.lines.length === 0) return "At least one line item is required";
                return null;
            },
            productionEntries: (data) => {
                if (!data.machineId) return "Machine ID is required";
                if (!data.bags || data.bags <= 0) return "Valid bag count is required";
                return null;
            }
        },

        /**
         * Validates data against the defined rules.
         * @param {string} storeName - The Firebase path/store name (e.g., 'customers')
         * @param {object} data - The data object to validate
         * @returns {object} { valid: boolean, error: string|null }
         */
        validate(storeName, data) {
            // Extract root store name if path is deep (e.g., 'customers/123' -> 'customers')
            const rootStore = storeName.split('/')[0];

            const validator = this.rules[rootStore];
            if (!validator) {
                // strict validation: warn if unknown store? 
                // For now, allow unknown stores (like 'appState', 'logs')
                return { valid: true };
            }

            // If deleting (data is null), skip validation
            if (data === null) return { valid: true };

            const error = validator(data);
            if (error) {
                console.error(`[Schema Violation] ${storeName}:`, error, data);
                return { valid: false, error: error };
            }

            return { valid: true };
        }
    };

    window.App.schema = SchemaValidator;

})();
