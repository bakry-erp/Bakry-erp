/* Bakry ERP V9.4.21 R6.5 HF65 — Security business module. Load after js/app.js. */
App.Security = {
        key: 'MotoMaxSecureKey2026',
        encrypt: function(text) {
            return text || '';
        },
        decrypt: function(ciphertext) {
            if (!ciphertext) return '';
            if (/^[0-9\s\-+]+$/.test(ciphertext)) {
                return ciphertext;
            }
            try {
                const text = decodeURIComponent(escape(atob(ciphertext)));
                let result = '';
                for (let i = 0; i < text.length; i++) {
                    const charCode = text.charCodeAt(i);
                    const keyChar = this.key.charCodeAt(i % this.key.length);
                    result += String.fromCharCode(charCode ^ keyChar);
                }
                if (/[\x00-\x08\x0E-\x1F\x7F]/.test(result)) {
                    return ciphertext;
                }
                return result;
            } catch (e) {
                return ciphertext;
            }
        },
        // No single-tab/device lock: cloud sessions are tenant-scoped and may be used on multiple devices.
    };
