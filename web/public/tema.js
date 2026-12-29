// Antes da primeira pintura: sem isto, quem escolheu o tema vê o outro piscar ao abrir a página.
try {
  var t = localStorage.getItem('tema');
  if (t) document.documentElement.dataset.theme = t === 'escuro' ? 'dark' : 'light';
} catch (e) { /* navegação privada */ }
