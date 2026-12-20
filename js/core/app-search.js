/* Bakry ERP modular application component. */
Object.assign(App, {
handleGlobalSearch: async function(e) {
        if (e.key === 'Enter') {
            const query = e.target.value.trim().toLowerCase();
            if (!query) return;
            
            const cust = allCustomers.find(c => c.name.toLowerCase().includes(query) || c.phone.includes(query) || c.nid.includes(query) || c.code.toLowerCase().includes(query));
            const sup = allSuppliers.find(s => s.name.toLowerCase().includes(query) || s.phone.includes(query) || s.code.toLowerCase().includes(query));
            const unit = allUnits.find(u => u.chassis.toLowerCase().includes(query) || u.motor.toLowerCase().includes(query));
            
            if (cust) {
                this.switchTab('customers');
                document.getElementById('cust-search-term').value = cust.name;
                this.Customers.search();
            } else if (sup) {
                this.switchTab('suppliers');
                document.getElementById('sup-search-term').value = sup.name;
                this.Suppliers.search();
            } else if (unit) {
                this.switchTab('products');
                this.Products.switchSubTab('units');
                document.getElementById('unit-search-term').value = unit.chassis;
                this.Products.searchUnits();
            } else {
                alert("لم يتم العثور على أي نتائج مطابقة في العملاء أو الموردين أو الشاسيهات.");
            }
        }
    }
});
