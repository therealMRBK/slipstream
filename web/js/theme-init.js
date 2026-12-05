// Runs before first paint so the page never flashes the wrong theme. Must stay a classic script (CSP: no inline scripts).
try { var th = localStorage.getItem('slipstream.theme'); if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th; } catch (e) { /* storage blocked */ }
