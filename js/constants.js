/**
 * APPLICATION CONSTANTS
 * Single source of truth for configuration, types, and labels.
 */

(function () {
    window.App = window.App || {};
    window.App.constants = {};

    // ===========================
    // MACHINE TYPES
    // ===========================
    const MACHINE_TYPES = {
        HEADER: 'Header',
        SDS: 'SDS',
        ROLLING: 'Rolling',
        FURNACE: 'Furnace',
        TAMPERING: 'Tampering',
        PLATING: 'Plating',
        OTHER: 'Other'
    };

    // ===========================
    // INVENTORY STAGES
    // ===========================
    const INVENTORY_STAGES = {
        WIRE: 'Wire',
        HEADER: 'Header',
        SDS: 'SDS',
        ROLLING: 'Rolling',
        FURNACE: 'Furnace',
        TAMPERING: 'Tampering',
        PLATING: 'Plating',
        FINISHED_GOODS: 'Finished Goods',
        PACKING_ONLY: 'Packing Only Finished Goods'
    };

    const INVENTORY_STAGE_LABELS = {
        [INVENTORY_STAGES.WIRE]: 'Raw Wire',
        [INVENTORY_STAGES.HEADER]: 'Header Output',
        [INVENTORY_STAGES.SDS]: 'SDS Output',
        [INVENTORY_STAGES.ROLLING]: 'Rolling Output',
        [INVENTORY_STAGES.FURNACE]: 'Hardening Output',
        [INVENTORY_STAGES.TAMPERING]: 'Tampering Output',
        [INVENTORY_STAGES.PLATING]: 'Plating Output',
        [INVENTORY_STAGES.FINISHED_GOODS]: 'Finished Goods',
        [INVENTORY_STAGES.PACKING_ONLY]: 'Packing Output (No Sales Impact)'
    };

    // ===========================
    // PRODUCTION FLOW (Waterfall)
    // ===========================
    // Defines the flow of material for deduction logic
    const PRODUCTION_FLOW = {
        [MACHINE_TYPES.HEADER]: { input: INVENTORY_STAGES.WIRE, output: INVENTORY_STAGES.HEADER },
        [MACHINE_TYPES.SDS]: { input: INVENTORY_STAGES.HEADER, output: INVENTORY_STAGES.SDS },
        [MACHINE_TYPES.ROLLING]: { input: INVENTORY_STAGES.SDS, output: INVENTORY_STAGES.ROLLING },
        [MACHINE_TYPES.FURNACE]: { input: INVENTORY_STAGES.ROLLING, output: INVENTORY_STAGES.FURNACE },
        [MACHINE_TYPES.TAMPERING]: { input: INVENTORY_STAGES.FURNACE, output: INVENTORY_STAGES.TAMPERING },
        [MACHINE_TYPES.PLATING]: { input: INVENTORY_STAGES.TAMPERING, output: INVENTORY_STAGES.PLATING }
    };

    // For machines that don't fit the flow or have multiple inputs (rare), logic handles them manually.
    // But this covers 90% of the cases.

    // ===========================
    // TAX CONFIG
    // ===========================
    const TAX_CONFIG = {
        DEFAULT_GST_PCT: 18,
        DEFAULT_ROUND_OFF: true
    };

    // Expose
    App.constants = {
        MACHINE_TYPES,
        INVENTORY_STAGES,
        INVENTORY_STAGE_LABELS,
        PRODUCTION_FLOW,
        TAX_CONFIG
    };

    // Legacy Global Expose (for backward compatibility during refactor)
    window.MACHINE_TYPES = MACHINE_TYPES;
    window.INVENTORY_STAGES = INVENTORY_STAGES;
    window.INVENTORY_STAGE_LABELS = INVENTORY_STAGE_LABELS;
    window.PRODUCTION_FLOW = PRODUCTION_FLOW;

})();
