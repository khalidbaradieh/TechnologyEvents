// Light or dark, as chosen in the panel. A classic script at the top of <body>,
// so login.html and password.html never flash the other one.
try { if (localStorage.getItem('atq_admin_theme') !== 'dark') document.body.classList.add('light'); } catch (_) { document.body.classList.add('light'); }
