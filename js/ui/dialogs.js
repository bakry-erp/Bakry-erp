/* Bakry-branded dialogs: replaces browser-native alerts/confirmations. */
(function installBakryDialogs() {
    const queue = [];
    let active = false;

    function showNext() {
        if (active || !queue.length) return;
        if (!document.body) {
            document.addEventListener('DOMContentLoaded', showNext, { once: true });
            return;
        }
        active = true;
        const request = queue.shift();
        const overlay = document.createElement('div');
        overlay.className = 'bakry-dialog-overlay';
        overlay.setAttribute('dir', 'rtl');
        overlay.innerHTML = `
            <section class="bakry-dialog-panel" role="alertdialog" aria-modal="true" aria-labelledby="bakry-dialog-title" aria-describedby="bakry-dialog-message">
                <header class="bakry-dialog-header">
                    <span class="bakry-dialog-mark" aria-hidden="true"><i class="fa-solid fa-motorcycle"></i></span>
                    <div class="bakry-dialog-brand-wrap">
                        <strong id="bakry-dialog-title">Bakry ERP</strong>
                        <small>تنبيه النظام</small>
                    </div>
                </header>
                <div class="bakry-dialog-message" id="bakry-dialog-message"></div>
                <footer class="bakry-dialog-actions"></footer>
            </section>`;
        const message = overlay.querySelector('.bakry-dialog-message');
        message.textContent = String(request.message ?? '');
        const actions = overlay.querySelector('.bakry-dialog-actions');

        const finish = (value) => {
            document.removeEventListener('keydown', onKeyDown, true);
            overlay.remove();
            active = false;
            request.resolve(value);
            showNext();
        };
        let passwordInput = null;
        let selectInput = null;
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                finish(request.kind === 'confirm' ? false : (request.kind === 'password' || request.kind === 'select' ? null : true));
            } else if (event.key === 'Enter' && request.kind === 'alert') {
                event.preventDefault();
                finish(true);
            } else if (event.key === 'Enter' && request.kind === 'password') {
                event.preventDefault();
                finish(passwordInput?.value ?? '');
            } else if (event.key === 'Enter' && request.kind === 'select') {
                event.preventDefault();
                finish(selectInput?.value ?? null);
            }
        };

        if (request.kind === 'confirm') {
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'bakry-dialog-btn bakry-dialog-btn-secondary';
            cancel.textContent = 'إلغاء';
            cancel.addEventListener('click', () => finish(false));
            const accept = document.createElement('button');
            accept.type = 'button';
            accept.className = 'bakry-dialog-btn bakry-dialog-btn-primary';
            accept.textContent = 'تأكيد';
            accept.addEventListener('click', () => finish(true));
            actions.append(cancel, accept);
            requestAnimationFrame(() => accept.focus());
        } else if (request.kind === 'password') {
            passwordInput = document.createElement('input');
            passwordInput.type = 'password';
            passwordInput.autocomplete = 'current-password';
            passwordInput.className = 'form-control';
            passwordInput.dir = 'ltr';
            passwordInput.style.cssText = 'width:100%;margin-top:12px;padding:12px;border:1px solid var(--border-color,#cbd5e1);border-radius:10px;background:var(--bg-input,#fff);color:var(--text-primary,#111827);';
            passwordInput.setAttribute('aria-label', 'كلمة المرور');
            message.appendChild(passwordInput);
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'bakry-dialog-btn bakry-dialog-btn-secondary';
            cancel.textContent = 'إلغاء';
            cancel.addEventListener('click', () => finish(null));
            const accept = document.createElement('button');
            accept.type = 'button';
            accept.className = 'bakry-dialog-btn bakry-dialog-btn-primary';
            accept.textContent = 'تأكيد';
            accept.addEventListener('click', () => finish(passwordInput.value));
            actions.append(cancel, accept);
            requestAnimationFrame(() => passwordInput.focus());
        } else if (request.kind === 'select') {
            selectInput = document.createElement('select');
            selectInput.className = 'form-control';
            selectInput.style.cssText = 'width:100%;margin-top:12px;padding:12px;border:1px solid var(--border-color,#cbd5e1);border-radius:10px;background:var(--bg-input,#fff);color:var(--text-primary,#111827);';
            selectInput.setAttribute('aria-label', 'اختيار الفاتورة');
            (Array.isArray(request.options) ? request.options : []).forEach(option => {
                const item = document.createElement('option');
                item.value = String(option?.value ?? '');
                item.textContent = String(option?.label ?? option?.value ?? '');
                selectInput.appendChild(item);
            });
            if (request.selected != null) selectInput.value = String(request.selected);
            message.appendChild(selectInput);
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'bakry-dialog-btn bakry-dialog-btn-secondary';
            cancel.textContent = 'إلغاء';
            cancel.addEventListener('click', () => finish(null));
            const accept = document.createElement('button');
            accept.type = 'button';
            accept.className = 'bakry-dialog-btn bakry-dialog-btn-primary';
            accept.textContent = 'متابعة';
            accept.addEventListener('click', () => finish(selectInput.value));
            actions.append(cancel, accept);
            requestAnimationFrame(() => selectInput.focus());
        } else {
            const ok = document.createElement('button');
            ok.type = 'button';
            ok.className = 'bakry-dialog-btn bakry-dialog-btn-primary';
            ok.textContent = 'حسنًا';
            ok.addEventListener('click', () => finish(true));
            actions.append(ok);
            requestAnimationFrame(() => ok.focus());
        }
        document.addEventListener('keydown', onKeyDown, true);
        document.body.appendChild(overlay);
    }

    function enqueue(kind, message) {
        return new Promise(resolve => {
            queue.push({ kind, message, resolve });
            showNext();
        });
    }

    window.BakryDialogs = {
        alert(message) { enqueue('alert', message); },
        confirm(message) { return enqueue('confirm', message).then(Boolean); },
        password(message) { return enqueue('password', message); },
        select(message, options, selected = null) {
            return new Promise(resolve => {
                queue.push({ kind: 'select', message, options: Array.isArray(options) ? options : [], selected, resolve });
                showNext();
            });
        }
    };
    window.alert = function(message) { window.BakryDialogs.alert(message); };
})();
