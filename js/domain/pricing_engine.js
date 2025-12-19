/**
 * PRICING ENGINE (Domain Logic)
 * Pure functions for calculating totals, taxes, and amounts.
 * No side effects. No database calls.
 */

(function () {
    const PricingEngine = {};

    // Standard rounding to 2 decimal places
    function round2(num) {
        return Math.round((num + Number.EPSILON) * 100) / 100;
    }

    PricingEngine.round2 = round2;

    /**
     * Calculate single line totals
     * @param {number} qty 
     * @param {number} rate 
     * @param {number} discountPct (0-100)
     * @param {number} taxPct (0-100)
     */
    PricingEngine.calculateLine = function (qty, rate, discountPct = 0, taxPct = 0, taxAmountOverride = null) {
        const q = Number(qty) || 0;
        const r = Number(rate) || 0;
        const dPct = Number(discountPct) || 0;
        const tPct = Number(taxPct) || 0;

        // Base Amount
        const baseAmount = round2(q * r);

        // Discount
        const discountAmount = round2(baseAmount * (dPct / 100));

        // Taxable Value (Net)
        const taxableAmount = round2(baseAmount - discountAmount);

        // Tax Amount
        // If override is provided (e.g. calculated from per-unit tax), use it.
        // Otherwise calculate from percent.
        let taxAmount;
        if (taxAmountOverride !== null && taxAmountOverride !== undefined) {
            taxAmount = Number(taxAmountOverride);
        } else {
            taxAmount = round2(taxableAmount * (tPct / 100));
        }

        // Line Grand Total
        const total = round2(taxableAmount + taxAmount);

        return {
            amount: baseAmount,       // Gross before discount
            discountAmount: discountAmount,
            taxableAmount: taxableAmount, // Net after discount
            taxAmount: taxAmount,
            totalWithTax: total
        };
    };

    /**
     * Calculate complete invoice totals
     * @param {Array} lines - Array of objects with {qty, rate, discount, taxPercent}
     * @param {number} additionalTax - Extra tax amount at invoice level
     * @param {number} roundOffOverride - Optional manual roundoff
     */
    PricingEngine.calculateInvoice = function (lines, additionalTax = 0, roundOffOverride = null) {
        const result = {
            subtotal: 0,        // Sum of taxable amounts (Net)
            lineTaxTotal: 0,    // Sum of line taxes
            invoiceTax: 0,      // Additional fixed tax
            grandTotal: 0,      // Final to pay
            roundOff: 0,
            lines: []           // Store processed line details
        };

        if (!Array.isArray(lines)) return result;

        result.lines = lines.map(line => {
            // Resolution of Fields (Support both Domain Standard and Legacy UI names)
            const qty = Number(line.qty || line.quantity) || 0;
            const rate = Number(line.rate || line.rate_per_unit) || 0;
            const discount = Number(line.discount || line.discount_pct) || 0;
            const taxPct = Number(line.taxPercent || line.tax_percent) || 0;

            // Tax Resolution
            // If the UI passes 'tax_per_unit', calculate total tax override
            let taxOverride = null;
            if (line.tax_per_unit !== undefined && line.tax_per_unit !== null) {
                taxOverride = round2((Number(line.tax_per_unit) || 0) * qty); // Tax per unit * qty
            }

            // Recalculate line
            const lineResult = PricingEngine.calculateLine(
                qty,
                rate,
                discount,
                taxPct,
                taxOverride
            );

            result.subtotal += lineResult.taxableAmount;
            result.lineTaxTotal += lineResult.taxAmount;

            return {
                ...lineResult,
                // Keep original references if needed, but normalized
                qty: qty,
                rate: rate,
                discount: discount,
                taxPercent: taxPct, // normalized
                // Also pass back legacy fields for UI compatibility if needed
                rate_per_unit: rate,
                tax_per_unit: (qty > 0) ? (lineResult.taxAmount / qty) : 0
            };
        });

        // Round intermediate sums
        result.subtotal = round2(result.subtotal);
        result.lineTaxTotal = round2(result.lineTaxTotal);
        result.invoiceTax = round2(Number(additionalTax) || 0);

        // Calculate Grand Total
        const rawTotal = result.subtotal + result.lineTaxTotal + result.invoiceTax;

        // Auto Rounding
        const roundedTotal = Math.round(rawTotal);

        if (roundOffOverride !== null && roundOffOverride !== undefined) {
            result.roundOff = Number(roundOffOverride);
            result.grandTotal = rawTotal + result.roundOff;
        } else {
            result.roundOff = round2(roundedTotal - rawTotal);
            result.grandTotal = roundedTotal;
        }

        return result;
    };

    // Expose Global
    window.PricingEngine = PricingEngine;

})();
