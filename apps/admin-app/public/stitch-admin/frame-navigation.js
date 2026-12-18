document.documentElement.dataset.adminNavigationBridge = 'ready';

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : event.target?.parentElement;
  const anchor = target?.closest('a');
  if (!anchor) return;

  const destination = new URL(anchor.getAttribute('href') || '', window.location.href);
  if (destination.origin !== window.location.origin || !destination.pathname.startsWith('/admin/')) return;

  document.documentElement.dataset.adminNavigationBridge = 'sending';
  event.preventDefault();
  event.stopImmediatePropagation();
  window.parent.location.assign(`${destination.pathname}${destination.search}${destination.hash}`);
}, true);
