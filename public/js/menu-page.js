/** Customer menu page: loads the menu, handles search and category filters, and feeds the cart. */
import { createCartDrawer } from './cart-drawer.js';
import { createCartStore, MAX_QUANTITY } from './cart-store.js';
import { api } from './lib/api.js';
import { byId, el } from './lib/dom.js';
import { categoryIcon, formatPeso } from './lib/format.js';
import { showToast } from './lib/toast.js';

const state = {
  categories: [],
  items: [],
  itemsById: new Map(),
  activeCategory: 'all',
  query: '',
};

const sectionsContainer = byId('menu-sections');
const statusMessage = byId('menu-status');
const categoryFilter = byId('category-filter');
const searchInput = byId('menu-search');
const cartCount = byId('cart-count');

const cart = createCartStore();
const drawer = createCartDrawer({
  cart,
  getMenuItem: (id) => state.itemsById.get(id),
  onMenuOutdated: loadMenu,
});

function setStatus(message) {
  statusMessage.textContent = message;
  statusMessage.hidden = !message;
}

// ----- Category filter and search -----

function renderCategoryFilter() {
  const options = [{ slug: 'all', name: 'All' }, ...state.categories];
  categoryFilter.replaceChildren(
    ...options.map((category) =>
      el(
        'button',
        {
          type: 'button',
          class: 'chip',
          'aria-pressed': String(state.activeCategory === category.slug),
          onclick: () => {
            state.activeCategory = category.slug;
            renderCategoryFilter();
            renderMenu();
          },
        },
        category.name,
      ),
    ),
  );
}

searchInput.addEventListener('input', () => {
  state.query = searchInput.value;
  renderMenu();
});

function matchesQuery(item, query) {
  if (!query) return true;
  return `${item.name} ${item.description}`.toLowerCase().includes(query);
}

// ----- Menu -----

function renderMenuCard(item, category) {
  const soldOut = !item.isAvailable;
  return el(
    'article',
    { class: `menu-card${soldOut ? ' menu-card--sold-out' : ''}` },
    el('div', { class: `menu-card__art menu-card__art--${category.slug}`, 'aria-hidden': 'true' }, categoryIcon(category.slug)),
    el(
      'div',
      { class: 'menu-card__body' },
      el('h3', { class: 'menu-card__name' }, item.name),
      el('p', { class: 'menu-card__description' }, item.description),
      el(
        'div',
        { class: 'menu-card__footer' },
        el('span', { class: 'price' }, formatPeso(item.priceCents)),
        soldOut
          ? el('span', { class: 'badge badge--muted' }, 'Sold out')
          : el(
              'button',
              {
                type: 'button',
                class: 'button button--primary button--small',
                'aria-label': `Add ${item.name} to cart`,
                onclick: () => {
                  if (cart.add(item.id)) showToast(`Added ${item.name} to your cart`);
                  else showToast(`You already have the maximum of ${MAX_QUANTITY} ${item.name} in your cart`);
                },
              },
              'Add',
            ),
      ),
    ),
  );
}

function renderMenu() {
  const query = state.query.trim().toLowerCase();
  const sections = [];

  for (const category of state.categories) {
    if (state.activeCategory !== 'all' && state.activeCategory !== category.slug) continue;
    const items = state.items.filter((item) => item.categoryId === category.id && matchesQuery(item, query));
    if (items.length === 0) continue;

    sections.push(
      el(
        'section',
        { class: 'menu-section', 'aria-labelledby': `category-${category.id}` },
        el('h2', { class: 'menu-section__title', id: `category-${category.id}` }, category.name),
        el('div', { class: 'menu-grid' }, items.map((item) => renderMenuCard(item, category))),
      ),
    );
  }

  sectionsContainer.replaceChildren(...sections);
  setStatus(sections.length > 0 ? '' : `Nothing on the menu matches “${state.query.trim()}”.`);
}

async function loadMenu() {
  try {
    const menu = await api.get('/api/menu');
    state.categories = menu.categories;
    state.items = menu.items;
    state.itemsById = new Map(menu.items.map((item) => [item.id, item]));
    cart.keepOnly(new Set(state.itemsById.keys()));
    renderCategoryFilter();
    renderMenu();
    drawer.render();
  } catch {
    setStatus('Sorry, the menu could not be loaded. Please refresh the page.');
  }
}

// ----- Cart button -----

function renderCartCount() {
  cartCount.textContent = String(cart.getCount());
}

byId('cart-button').addEventListener('click', () => drawer.open());
cart.subscribe(renderCartCount);
renderCartCount();
loadMenu();
