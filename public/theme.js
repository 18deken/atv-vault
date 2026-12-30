// Se aplica antes de pintar para que no haya destello de otro tema.
try {
  var t = localStorage.getItem('vault-theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch (e) {}
