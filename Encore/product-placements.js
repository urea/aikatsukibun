const refreshInterval = 5 * 60_000;

function productCard(product, onMissingImage) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.className = 'product-card';
  link.dataset.asin = product.asin;
  link.href = product.href;
  link.title = product.title;
  link.setAttribute('aria-label', `${product.title}をAmazonで見る（新しいタブで開く）`);
  link.target = '_blank';
  link.rel = 'sponsored noopener noreferrer';

  const image = document.createElement('img');
  image.alt = '';
  image.width = image.height = 72;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => {
    item.remove();
    onMissingImage();
  });
  image.src = product.imageUrl;
  item.append(link);
  link.append(image);

  return item;
}

function renderProducts(placement, products) {
  const cards = placement.querySelector('.product-cards');
  const fallback = placement.querySelector('.product-fallback');
  const label = placement.querySelector('.product-placement-label');
  const focused = placement.contains(document.activeElement) ? document.activeElement : null;
  function updateVisibility() {
    cards.hidden = !cards.childElementCount;
    fallback.hidden = !cards.hidden;
    label.hidden = cards.hidden;
  }
  cards.replaceChildren(...products.map(product => productCard(product, updateVisibility)));
  updateVisibility();
  if (focused) {
    const links = [...cards.querySelectorAll('a')].filter(link => link.getClientRects().length);
    const next = links.find(link => link.dataset.asin === focused.dataset.asin) ?? links[0] ?? fallback;
    next.focus({ preventScroll: true });
  }
}

export function createProductPlacements({ play, library }) {
  let expiresAt = 0;
  let lastCheck = 0;
  let products = [];
  let playAsin;
  let active = false;
  let pending = false;
  let expiryTimer;
  let refreshTimer;

  function displayPlayProducts(featured) {
    playAsin = featured?.asin;
    const others = products.filter(product => product.asin !== playAsin);
    renderProducts(play, featured ? [featured, ...others.slice(0, 3)] : []);
  }

  function rotatePlayProduct() {
    const candidates = products.length > 1 ? products.filter(product => product.asin !== playAsin) : products;
    displayPlayProducts(candidates[Math.floor(Math.random() * candidates.length)]);
  }

  function display(nextProducts) {
    if (JSON.stringify(nextProducts) === JSON.stringify(products)) return;
    products = nextProducts;
    const current = products.find(product => product.asin === playAsin);
    if (current) displayPlayProducts(current);
    else rotatePlayProduct();
    renderProducts(library, products);
  }

  function expire() {
    if (expiresAt > Date.now()) return;
    expiresAt = 0;
    display([]);
  }

  async function refresh(force = false) {
    expire();
    if (!active || document.hidden || pending || (!force && Date.now() - lastCheck < refreshInterval)) return;
    pending = true;
    lastCheck = Date.now();
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 20_000);
    try {
      const response = await fetch('/api/amazon-products', { credentials: 'omit', signal: request.signal });
      if (!response.ok) return;
      const catalog = await response.json();
      const remaining = catalog.expiresAt - Date.now();
      const items = new Map();
      if (Number.isFinite(remaining) && remaining > 0) {
        for (const group of catalog.groups) {
          for (const { asin, href, title, imageUrl } of group.items) {
            if (!items.has(asin)) items.set(asin, { asin, href, title, imageUrl });
          }
        }
      }
      clearTimeout(expiryTimer);
      expiresAt = items.size ? catalog.expiresAt : 0;
      display([...items.values()].slice(0, 6));
      if (expiresAt) expiryTimer = setTimeout(() => refresh(true), remaining);
    } catch {
      // Keep a valid response until its original expiry; the song list is independent.
      expire();
    } finally {
      clearTimeout(timeout);
      pending = false;
    }
  }

  function countClick(event) {
    if (event.button !== (event.type === 'auxclick' ? 1 : 0) || !event.target.closest('a')) return;
    fetch('/api/amazon-product-click', { method: 'POST', credentials: 'omit', keepalive: true }).catch(() => {});
  }
  for (const placement of [play, library]) {
    placement.addEventListener('click', countClick);
    placement.addEventListener('auxclick', countClick);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });
  window.addEventListener('pageshow', () => refresh());

  return {
    rotatePlayProduct() {
      if (expiresAt > Date.now()) rotatePlayProduct();
      else expire();
    },
    setActive(value) {
      if (active === value) return;
      active = value;
      clearInterval(refreshTimer);
      if (active) {
        refresh();
        refreshTimer = setInterval(() => refresh(), refreshInterval);
      }
    },
  };
}
