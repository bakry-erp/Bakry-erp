(function () {
            const validRoutes = ['dashboard','customers','guarantors','suppliers','products','sales','installments','traffic','calculator','accounting','reports','defaults','settings','audit','outgoing-register','six-month-audit'];
            let route = '';
            try {
                const hashRoute = decodeURIComponent((location.hash || '').replace(/^#/, ''));
                const savedRoute = localStorage.getItem('bakry_last_route') || '';
                route = validRoutes.includes(hashRoute) ? hashRoute : (validRoutes.includes(savedRoute) ? savedRoute : 'dashboard');
            } catch (_) { route = 'dashboard'; }
            document.documentElement.setAttribute('data-initial-route', route);
            const style = document.createElement('style');
            style.id = 'bakry-initial-route-style';
            style.textContent = validRoutes.map(name =>
                `html[data-initial-route="${route}"] #${name}-page{display:${name === route ? 'block' : 'none'} !important;}`
            ).join('\n');
            document.head.appendChild(style);
        })();
