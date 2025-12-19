/**
 * INVENTORY ENGINE (Domain Logic)
 * Pure functions for calculating stock movements and rebuilding state.
 * No side effects. No database calls.
 */

(function () {
    const InventoryEngine = {};

    /**
     * Standard Inventory Item Structure
     * @typedef {Object} StockItem
     * @property {string} size_id
     * @property {number} raw_wire_qty (KG)
     * @property {number} finished_goods_qty (PKT)
     * @property {Object} stages - { "FURNACE": 100, "PLATING": 50 }
     */

    function createEmptyStock(sizeId) {
        return {
            size_id: sizeId,
            raw_wire_qty: 0,
            finished_goods_qty: 0,
            stages: {}
        };
    }

    /**
     * Calculate delta for a Sales Invoice
     * Sales reduce Finished Goods (PKT)
     */
    InventoryEngine.applySales = function (currentStock, lines, isReversal = false) {
        const stock = currentStock ? JSON.parse(JSON.stringify(currentStock)) : createEmptyStock('');
        const multiplier = isReversal ? 1 : -1;

        lines.forEach(line => {
            // Only affect stock if line has a valid size
            if (!line.sizeId) return;
            if (stock.size_id && stock.size_id !== line.sizeId) return; // Mismatched stock object

            const qty = Number(line.qty || line.quantity) || 0;

            // Sales are usually in PKT (packets) or KG (if raw wire sale?)
            // Assuming Sales = Finished Goods reduction
            const unit = line.unit || line.unit_type || 'PKT'; // Default to PKT if undefined? Or safer to require it?

            if (unit === 'PKT') {
                stock.finished_goods_qty = (stock.finished_goods_qty || 0) + (qty * multiplier);
            } else if (unit === 'KG') {
                // Rare: selling raw wire? Or Selling loose screws by KG?
                // If selling raw wire:
                stock.raw_wire_qty = (stock.raw_wire_qty || 0) + (qty * multiplier);
            }
        });

        // Prevent -0
        if (stock.finished_goods_qty === -0) stock.finished_goods_qty = 0;
        if (stock.raw_wire_qty === -0) stock.raw_wire_qty = 0;

        return stock;
    };

    /**
     * Calculate delta for a Purchase Invoice
     * Purchase increases Raw Wire (KG) or Ready Goods (PKT)
     */
    InventoryEngine.applyPurchase = function (currentStock, lines, isReversal = false) {
        const stock = currentStock ? JSON.parse(JSON.stringify(currentStock)) : createEmptyStock('');
        const multiplier = isReversal ? -1 : 1;

        lines.forEach(line => {
            if (!line.sizeId && !line.wireSizeId) return;
            // Note: Purchase might be for Wire (Raw) or Ready Screws (Finished or Stage)

            const qty = Number(line.qty || line.quantity) || 0;
            const category = (line.category || '').toLowerCase(); // 'wire' or 'ready screws' or others

            if (category.includes('wire') || line.unit === 'KG') {
                stock.raw_wire_qty = (stock.raw_wire_qty || 0) + (qty * multiplier);
            } else if (category.includes('ready') || line.unit === 'PKT') {
                // If specific stage is defined (e.g. buying semi-finished), add to Stage Inventory
                if (line.stage && line.stage !== 'Finished Goods') {
                    if (!stock.stages) stock.stages = {};
                    const stageKey = line.stage;
                    // Legacy used 'bags' for stage inventory. 
                    const bags = Number(line.bags_received || line.receivedBags) || Math.max(1, Math.ceil(qty));
                    stock.stages[stageKey] = (stock.stages[stageKey] || 0) + (bags * multiplier);
                } else {
                    // Default to Finished Goods (PKT)
                    stock.finished_goods_qty = (stock.finished_goods_qty || 0) + (qty * multiplier);
                }
            }
        });

        return stock;
    };

    /**
     * Calculate delta for Production (Bag Produced)
     * Production MOVES stock from Raw Wire -> First Stage (Header)??
     * OR simply ADDS to Stage Inventory (and Raw Wire is consumed separately?)
     * 
     * Convention: 
     * Production Entry = Bags produced at a specific machine/stage.
     * This usually implies consumption of previous stage or raw material?
     * For now, typically "Production" adds to Stage Inventory (WIP).
     * Consumption is often implicit or verified via "Wire Issue".
     * 
     * Let's assume: Production ADDS to the specific Stage Inventory.
     */
    InventoryEngine.applyProduction = function (currentStock, entry, isReversal = false) {
        const stock = currentStock ? JSON.parse(JSON.stringify(currentStock)) : createEmptyStock(entry.sizeId);
        const multiplier = isReversal ? -1 : 1;

        const stage = entry.stage || 'HEADER';
        const qty = Number(entry.bags || 0); // Bags are just count? Or Weight?
        // Usually stage inventory is tracked in BAGS or KG?
        // If entry has 'weight', use that. If 'bags', keep bag count.
        // Let's assume we track WIP in BAGS for now, or normalize to KG if weight provided.

        if (!stock.stages) stock.stages = {};

        // Let's track simply "Quantity" in stage (could be bags or kg depending on convention)
        // Taking simplistic approach: Production increases WIP at that stage.
        const currentStageQty = stock.stages[stage] || 0;
        stock.stages[stage] = currentStageQty + (qty * multiplier);

        return stock;
    };

    /**
     * Packing Entry
     * Moves stock from Stage (WIP) -> Finished Goods (PKT)
     */
    /**
     * Calculate Atomic Updates for Packing
     * Returns a payload of atomic updates (increments) for Firebase.
     * Does NOT perform the update.
     */
    InventoryEngine.calculatePackingImpact = function (params) {
        const {
            entryId,
            sizeId,
            sourceStage,
            sourceKey, // optional: legacy inventory key used for deduction
            bagsUsed,
            packetsProduced,
            timestamp,
            remarks
        } = params;

        if (!entryId || !sizeId || !sourceStage) throw new Error('Missing required packing parameters');

        const updates = {};
        const sizeKey = sizeId; // Canonical key for outputs
        const deductKey = sourceKey || sizeId; // Allow legacy key deduction without creating new ghosts

        // 1. Create Packing Entry
        updates[`packingEntries/${entryId}`] = {
            id: entryId,
            sizeId: sizeId, // Store ID
            size: sizeId,   // Legacy support?
            stage: sourceStage,
            bagsUsed: Number(bagsUsed),
            packetsProduced: Number(packetsProduced),
            timestamp: timestamp || new Date().toISOString(),
            remarks: remarks || null
        };

        // 2. Deduct from Source Stage (WIP)
        // inventory/<SourceStage>/<SizeID> -= bagsUsed
        updates[`inventory/${sourceStage}/${deductKey}`] = firebase.database.ServerValue.increment(-Number(bagsUsed));

        // 3. Add to Finished Goods (Stock Available for Sale)
        // inventory/Finished Goods/<SizeID> += packetsProduced
        // Note: Use Constants if available, else hardcode 'Finished Goods'
        const FINISHED_GOODS = (window.App && window.App.constants && window.App.constants.INVENTORY_STAGES.FINISHED_GOODS) || 'Finished Goods';
        updates[`inventory/${FINISHED_GOODS}/${sizeKey}`] = firebase.database.ServerValue.increment(Number(packetsProduced));

        return updates;
    };

    /**
     * Calculate Atomic Updates for Production
     * Returns a payload of atomic updates.
     */
    InventoryEngine.calculateProductionImpact = function (params) {
        // This mirrors the logic we standardized in production.js, but now centralized.
        const {
            entryId,
            machineId,
            machineName,
            sizeId,
            bags, // Bags produced
            stage,
            deductFromStage, // Optional: if we are deducting from a previous stage
            deductKey,       // Key to deduct from (might differ from sizeId if legacy name match)
            wireSizeId,      // Optional: if deducting raw wire
            timestamp,
            remarks
        } = params;

        const updates = {};
        const sizeKey = sizeId;

        // 1. Production Entry
        updates[`productionEntries/${entryId}`] = {
            id: entryId,
            machineId,
            machineName,
            size: sizeId,
            bags: Number(bags),
            timestamp: timestamp || new Date().toISOString(),
            stage,
            remarks: remarks || null
        };

        // 2. Machine Stats
        updates[`machines/${machineId}/dailyProduction`] = firebase.database.ServerValue.increment(Number(bags));
        updates[`machines/${machineId}/clickerCount`] = firebase.database.ServerValue.increment(Number(bags));

        // 3. Inventory Addition (Current Stage)
        // Check for breakdown requirement (Plating)
        const PLATING_STAGE = (window.App && window.App.constants && window.App.constants.INVENTORY_STAGES.PLATING) || 'Plating';
        const isPlating = stage === PLATING_STAGE;

        if (isPlating) {
            // Complex Object Update for Plating (Read-Modify-Write)
            // Logic: Determine Type based on Source
            let typeKey = 'Mixed';
            if (deductFromStage === 'Tampering') typeKey = 'Tampered';
            else if (deductFromStage === 'Furnace') typeKey = 'Hardened';
            else if (deductFromStage === 'Rolling' || deductFromStage === 'SDS' || deductFromStage === 'Header') typeKey = 'Soft';

            // Get current state
            const currentItem = params.currentInventoryItem || {};
            const currentQty = (typeof currentItem === 'object' ? currentItem.qty : parseFloat(currentItem)) || 0;

            // Prepare new state
            const newQty = currentQty + Number(bags);
            let newBreakdown = (typeof currentItem === 'object' && currentItem.breakdown) ? { ...currentItem.breakdown } : { Mixed: currentQty };

            // Initialize breakdown key if missing (handle number case migration)
            if (typeof currentItem !== 'object' && currentQty > 0) {
                newBreakdown = { Mixed: currentQty };
            }

            newBreakdown[typeKey] = (newBreakdown[typeKey] || 0) + Number(bags);

            // Set entire object
            updates[`inventory/${stage}/${sizeKey}`] = {
                qty: newQty,
                breakdown: newBreakdown,
                lastUpdatedAt: timestamp || new Date().toISOString()
            };

        } else {
            // Standard Increment
            updates[`inventory/${stage}/${sizeKey}`] = firebase.database.ServerValue.increment(Number(bags));
        }

        // 4. Inventory Deduction (Previous Stage or Wire)
        if (wireSizeId) {
            // Header specific: Deduct Wire
            const WIRE_STAGE = (window.App && window.App.constants && window.App.constants.INVENTORY_STAGES.WIRE) || 'Wire';
            if (params.newWireQty !== undefined) {
                // Safe Set (handles converting Object -> Number or just updating Number)
                updates[`inventory/${WIRE_STAGE}/${wireSizeId}`] = Number(params.newWireQty);
            } else {
                // Fallback Increment (only safe if data is already numeric)
                updates[`inventory/${WIRE_STAGE}/${wireSizeId}`] = firebase.database.ServerValue.increment(-Number(bags));
            }
        } else if (deductFromStage && deductKey) {
            // Helper deduction (e.g. Rolling -> SDS)
            updates[`inventory/${deductFromStage}/${deductKey}`] = firebase.database.ServerValue.increment(-Number(bags));
        }

        return updates;
    };

    // Production Flow Configuration
    InventoryEngine.STAGE_ORDER = {
        'Wire Input': { prev: null, next: 'Header' },
        'Header': { prev: 'Wire Input', next: 'SDS' },
        'SDS': { prev: 'Header', next: 'Rolling' },
        'Rolling': { prev: 'SDS', next: 'Furnace' },
        'Furnace': { prev: 'Rolling', next: 'Tampering' },
        'Tampering': { prev: 'Furnace', next: 'Plating' },
        'Plating': { prev: 'Tampering', next: 'Finished Goods' },
        'Packing': { prev: 'Plating', next: 'Finished Goods' },
        'Production': { prev: 'Rolling', next: 'Finished Goods' },
        'Finished Goods': { prev: 'Plating', next: null }
    };

    // Expose Global
    window.InventoryEngine = InventoryEngine;

    // Waterfall Priority for "Add +1" smart deduction
    // Defines "If primary input is empty, try these earlier stages"
    InventoryEngine.SOURCE_PRIORITY_WATERFALL = {
        'Plating': ['Tampering', 'Furnace', 'Rolling'],
        'Tampering': ['Furnace', 'Rolling'],
        'Furnace': ['Rolling'],
        'Rolling': ['SDS', 'Header'],
        'SDS': ['Header'],
        'Header': ['Wire']
    };

    /**
     * Helper: Find available stock by checking stage priorities (Waterfall).
     * Returns: { sourceStage, sourceKey, availableQty, isWaterfall } or null
     */
    InventoryEngine.findAvailableStock = function (targetStage, sizeId, requiredQty, inventoryState) {
        if (!inventoryState) return null;

        // 1. Determine Input Flow
        // If target is Header, input is Wire (special case usually, but we can treat it here)
        // Note: Production tab usually passes 'Header' as the machine stage, so we deduct from 'Wire'.
        if (targetStage === 'Header') {
            // Header specific logic is often handled via Wire Size mapping on machine, which Engine doesn't know about without params.
            // So caller usually handles Header->Wire mapping.
            // But if caller asks "Where do I get stock for Header?", we say "Wire".
            return { sourceStage: 'Wire', isWire: true }; // Special signal
        }

        // 2. Normal Stages
        const priorities = InventoryEngine.SOURCE_PRIORITY_WATERFALL[targetStage] || [];
        // Implicit input: if not in waterfall, maybe simple input?
        // Let's assume Waterfall is authoritative for "Smart Deduction".

        for (const candidateStage of priorities) {
            const stageInv = inventoryState[candidateStage] || {};

            // Find matching key (Case-insensitive / Trimmed lookup)
            const matchKey = Object.keys(stageInv).find(k => {
                // strict match
                if (k === sizeId) return true;
                // resolved name match
                // (Engine doesn't have App.utils access? It should be pure. 
                //  Accessing global window.App might be necessary or we duplicate normalization logic)
                // Let's assume keys are clean or we do simple normalization.
                const kNorm = k.trim().toLowerCase();
                const sNorm = sizeId.trim().toLowerCase();
                return kNorm === sNorm;
            });

            if (matchKey) {
                const item = stageInv[matchKey];
                const qty = (typeof item === 'object' ? item.qty : parseFloat(item)) || 0;

                if (qty >= requiredQty) {
                    return {
                        sourceStage: candidateStage,
                        sourceKey: matchKey,
                        availableQty: qty,
                        isWaterfall: candidateStage !== priorities[0] // true if fallback
                    };
                }
            }
        }

        return null; // No sufficient stock found
    };

    /**
     * Helper: Calculate new inventory state after deduction (for Quotes/Sales).
     * Handles both Number and Object based inventory.
     * Respects subtype breakdown if provided (e.g. for Plating).
     */
    InventoryEngine.calculateDeduction = function (currentItem, deductQty, subtype) {
        // 1. Handle missing/empty item
        const currentQty = (typeof currentItem === 'object' ? currentItem.qty : parseFloat(currentItem)) || 0;

        // 2. Calculate new total
        const newTotal = currentQty - deductQty;
        // (Caller decides if negative is allowed, typically we throw or return result)

        // 3. Handle Object Structure (Plating/Wire/etc)
        if (typeof currentItem === 'object') {
            const newItem = { ...currentItem, qty: newTotal, lastUpdatedAt: new Date().toISOString() };

            // Handle Breakdown Deduction
            if (subtype && newItem.breakdown) {
                // Clone breakdown to avoid mutation
                newItem.breakdown = { ...newItem.breakdown };
                const currentSubVal = newItem.breakdown[subtype] || 0;
                newItem.breakdown[subtype] = currentSubVal - deductQty;

                // If subtype goes negative? We allow it for now or clamp?
                // Ideally, we shouldn't reserve more than available in subtype, 
                // but quote saving traditionally validates TOTAL availability.
                // We will trust caller validation or allow negative in breakdown (indicates mismatch).
            } else if (subtype && !newItem.breakdown) {
                // If asking to deduct 'Soft' but no breakdown exists, create it?
                // No, that implies we are deducting from non-existent bucket.
                // Fallback: Just deduct from mixed implicitly (no-op on breakdown).
                // Or initialize negative? Let's leave breakdown undefined if it wasn't there.
            }

            return newItem;
        } else {
            // 4. Handle Simple Number
            // If subtype is requested but item is number, promote to object?
            // Only if we want to START tracking breakdown.
            // For now, return simple number.
            return newTotal;
        }
    };

    // Expose Global
    window.InventoryEngine = InventoryEngine;

})();
