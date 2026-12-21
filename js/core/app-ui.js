/* Bakry ERP modular application component. */
Object.assign(App, {
openDetailsViewer: function(title, contentHtml) {
        document.getElementById('viewer-modal-title').textContent = title;
        document.getElementById('viewer-modal-body').innerHTML = contentHtml;
        document.getElementById('details-viewer-modal').classList.remove('hidden');
    },

closeDetailsViewer: function() {
        document.getElementById('details-viewer-modal').classList.add('hidden');
    },

closeReceipt: function() {
        document.getElementById('receipt-print-modal').classList.add('hidden');
        document.getElementById('receipt-print-modal')?.classList.remove('purchase-print-active', 'hf16-invoice-layout-active');
        const printStyle = document.getElementById('receipt-page-style');
        if (printStyle) printStyle.remove();
    },

printReceiptModal: function() {
        window.print();
    }
});
