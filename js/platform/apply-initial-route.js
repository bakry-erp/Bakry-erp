(function () {
            const route = document.documentElement.getAttribute('data-initial-route') || 'dashboard';
            document.querySelectorAll('.page.active').forEach(el => el.classList.remove('active'));
            const page = document.getElementById(route + '-page');
            if (page) page.classList.add('active');
            document.querySelectorAll('.menu-item').forEach(el => el.classList.toggle('active', el.dataset.tab === route));
            // The head-only display guard prevents the installments flash during HTML parsing.
            // Remove it now so later navigation is controlled only by App.switchTab().
            const guard = document.getElementById('bakry-initial-route-style');
            if (guard) guard.remove();
            document.documentElement.removeAttribute('data-initial-route');
        })();
