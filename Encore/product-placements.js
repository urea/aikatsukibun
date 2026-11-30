const refreshInterval = 5 * 60_000;

function productCard(product) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.className = 'product-card';
  link.dataset.asin = product.asin;
  link.href = product.href;
  link.title = product.title;
  link.target = '_blank';
  link.rel = 'sponsored noopener noreferrer';

  const image = document.createElement('img');
  image.alt = '';
  image.width = image.height = 72;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.src = product.imageUrl;

  const copy = document.createElement('span');
  copy.className = 'product-copy';
  const name = document.createElement('span');
  name.className = 'product-name';
  name.textContent = product.title;
  const source = document.createElement('span');
  source.className = 'product-source';
  const pr = document.createElement('span');
  pr.className = 'affiliate-product-label';
  pr.textContent = 'PR';
  source.append(pr, product.availability === 'preorder' ? ' 予約受付中 · Amazon' : ' Amazonで見る');
  copy.append(name, source);
  link.append(image, copy);
  item.append(link);
  return item;
}

export function createProductPlacements({ play, library }) {
  const cards = library.querySelector('.product-cards');
  const fallback = library.querySelector('.product-fallback');
  const playImage = play.querySelector('img');
  const playTitle = play.querySelector('.affiliate-product-title');
  const playReservation = play.querySelector('.affiliate-product-reservation');
  const playFallback = { href: play.href, title: playTitle.textContent };
  let expiresAt = 0;
  let lastCheck = 0;
  let products = [];
  let playAsin;
  let active = false;
  let pending = false;
  let expiryTimer;
  let refreshTimer;

  playImage.addEventListener('error', () => { playImage.hidden = true; });

  function displayPlayProduct(product) {
    playAsin = product?.asin;
    play.href = product?.href ?? playFallback.href;
    const title = product?.title ?? playFallback.title;
    playTitle.textContent = title;
    play.title = `${title}をAmazonで見る`;
    playReservation.hidden = product?.availability !== 'preorder';
    if (!product) {
      playImage.hidden = true;
      playImage.removeAttribute('src');
    } else if (playImage.src !== product.imageUrl) {
      playImage.hidden = false;
      playImage.src = product.imageUrl;
    }
  }

  function rotatePlayProduct() {
    const candidates = products.length > 1 ? products.filter(product => product.asin !== playAsin) : products;
    displayPlayProduct(candidates[Math.floor(Math.random() * candidates.length)]);
  }

  function display(nextProducts) {
    if (JSON.stringify(nextProducts) === JSON.stringify(products)) return;
    products = nextProducts;
    const current = products.find(product => product.asin === playAsin);
    if (current) displayPlayProduct(current);
    else rotatePlayProduct();

    const focused = library.contains(document.activeElement) ? document.activeElement : null;
    cards.replaceChildren(...products.map(productCard));
    fallback.hidden = products.length > 0;
    cards.hidden = !fallback.hidden;
    if (focused) {
      const links = [...cards.querySelectorAll('a')].filter(link => link.getClientRects().length);
      const next = links.find(link => link.dataset.asin === focused.dataset.asin) ?? links[0] ?? fallback;
      next.focus({ preventScroll: true });
    }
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
          for (const product of group.items) {
            if (!items.has(product.asin)) items.set(product.asin, product);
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
