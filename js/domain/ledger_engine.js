/**
 * LEDGER ENGINE (Domain Logic)
 * Pure functions for creating accounting entries.
 * No side effects.
 */

(function () {
    const LedgerEngine = {};

    function createEntrySkeleton() {
        return {
            id: '',
            date: '',
            party_type: '',
            party_id: '',
            reference_type: '', // SALE, PURCHASE, PAYMENT, RECEIPT
            reference_id: '',
            debit: 0,
            credit: 0,
            balance: 0, // Running balance (snapshot)
            note: ''
        };
    }

    /**
     * Create Entry for Sales Invoice
     * Sale = Debit the Customer (they owe us money)
     */
    LedgerEngine.createSalesEntry = function (invoice) {
        const entry = createEntrySkeleton();
        entry.date = invoice.date;
        entry.party_type = 'CUSTOMER';
        entry.party_id = invoice.partyId || invoice.customer_id;
        entry.reference_type = 'SALE';
        entry.reference_id = invoice.id;
        entry.debit = Number(invoice.grandTotal || invoice.invoice_grand_total || 0);
        entry.credit = 0;
        entry.note = `Invoice #${invoice.number || invoice.id}`;
        return entry;
    };

    /**
     * Create Entry for Purchase Invoice
     * Purchase = Credit the Supplier (we owe them money)
     */
    LedgerEngine.createPurchaseEntry = function (invoice) {
        const entry = createEntrySkeleton();
        entry.date = invoice.date;
        entry.party_type = 'SUPPLIER';
        entry.party_id = invoice.partyId || invoice.supplier_id;
        entry.reference_type = 'PURCHASE';
        entry.reference_id = invoice.id;
        entry.debit = 0;
        entry.credit = Number(invoice.grandTotal || invoice.invoice_grand_total || 0);
        entry.note = `Bill #${invoice.number || invoice.id}`;
        return entry;
    };

    /**
     * Create Entry for Payment Received (from Customer)
     * Receipt = Credit the Customer (reduces their debt)
     */
    LedgerEngine.createPaymentReceived = function (payment) {
        const entry = createEntrySkeleton();
        entry.date = payment.date;
        entry.party_type = 'CUSTOMER';
        entry.party_id = payment.partyId;
        entry.reference_type = 'RECEIPT';
        entry.reference_id = payment.id;
        entry.debit = 0;
        entry.credit = Number(payment.amount || 0);
        entry.note = payment.note || 'Payment Received';
        return entry;
    };

    /**
     * Create Entry for Payment Made (to Supplier)
     * Payment = Debit the Supplier (reduces our debt)
     */
    LedgerEngine.createPaymentMade = function (payment) {
        const entry = createEntrySkeleton();
        entry.date = payment.date;
        entry.party_type = 'SUPPLIER';
        entry.party_id = payment.partyId;
        entry.reference_type = 'PAYMENT';
        entry.reference_id = payment.id;
        entry.debit = Number(payment.amount || 0);
        entry.credit = 0;
        entry.note = payment.note || 'Payment Made';
        return entry;
    };

    // Expose Global
    window.LedgerEngine = LedgerEngine;

})();
