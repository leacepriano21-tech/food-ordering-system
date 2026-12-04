/**
 * The cart drawer: cart lines → checkout form → confirmation.
 * Totals shown here are previews; the server recomputes the real total when the order is placed.
 */
import { MAX_QUANTITY } from './cart-store.js';
import { api } from './lib/api.js';
import { byId, el } from './lib/dom.js';
import { clearFieldErrors, isValidPhMobile, setBusy, showFieldErrors } from './lib/forms.js';
import { formatPeso, ORDER_TYPE_LABELS } from './lib/format.js';
import { rememberOrder } from './lib/recent-orders.js';

const DELIVERY_FEE_CENTS = 5000; // display only; the server applies the real fee
const VIEW_TITLES = { cart: 'Your cart', checkout: 'Checkout', confirmation: 'Order placed' };

/** A random key for one checkout. getRandomValues also works on plain-HTTP pages, unlike crypto.randomUUID(). */
function newCheckoutKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * @param {object} options
 * @param {ReturnType<import('./cart-store.js').createCartStore>} options.cart
 * @param {(id: number) => object | undefined} options.getMenuItem lookup into the loaded menu
 * @param {() => void} options.onMenuOutdated called when the server says the menu changed (e.g. item sold out)
 */
export function createCartDrawer({ cart, getMenuItem, onMenuOutdated }) {
  const dialog = byId('cart-drawer');
  const title = byId('drawer-title');
  const views = { cart: byId('cart-view'), checkout: byId('checkout-view'), confirmation: byId('confirmation-view') };

  const linesList = byId('cart-lines');
  const emptyMessage = byId('cart-empty');
  const cartFooter = byId('cart-footer');
  const cartWarning = byId('cart-warning');
  const checkoutButton = byId('checkout-button');

  const form = byId('checkout-form');
  const addressField = byId('address-field');
  const checkoutError = byId('checkout-error');
  const placeOrderButton = byId('place-order-button');

  let currentView = 'cart';
  // Sent with the order so that retrying after a network error cannot place the same order twice.
  // A changed cart is a different order, so it gets a new key.
  let checkoutKey = null;
  cart.subscribe(() => {
    checkoutKey = null;
  });

  // ----- Opening, closing and switching views -----

  function showView(name) {
    currentView = name;
    for (const [key, section] of Object.entries(views)) section.hidden = key !== name;
    title.textContent = VIEW_TITLES[name];
  }

  function open(view = 'cart') {
    showView(view);
    render();
    if (!dialog.open) dialog.showModal();
  }

  dialog.addEventListener('click', (event) => {
    // A click on the dialog element itself (not its panel) is a click on the backdrop.
    if (event.target === dialog || event.target.closest('[data-close-drawer]')) dialog.close();
  });

  byId('back-to-cart').addEventListener('click', () => showView('cart'));
  checkoutButton.addEventListener('click', () => {
    showView('checkout');
    form.elements.namedItem('customerName').focus();
  });

  // ----- Cart -----

  function cartSummary() {
    const rows = [];
    for (const line of cart.getLines()) {
      const item = getMenuItem(line.menuItemId);
      if (item) rows.push({ line, item });
    }
    return {
      rows,
      subtotalCents: rows.reduce((sum, { line, item }) => sum + line.quantity * item.priceCents, 0),
      soldOut: rows.filter(({ item }) => !item.isAvailable).map(({ item }) => item.name),
    };
  }

  function renderLine({ line, item }) {
    const id = item.id;
    return el(
      'li',
      { class: `cart-line${item.isAvailable ? '' : ' cart-line--unavailable'}` },
      el(
        'div',
        { class: 'cart-line__info' },
        el('p', { class: 'cart-line__name' }, item.name),
        el('p', { class: 'cart-line__unit' }, `${formatPeso(item.priceCents)} each`),
        !item.isAvailable && el('span', { class: 'badge badge--danger' }, 'Sold out'),
      ),
      el(
        'div',
        { class: 'quantity', role: 'group', 'aria-label': `Quantity of ${item.name}` },
        el(
          'button',
          {
            type: 'button',
            class: 'quantity__button',
            'aria-label': `Remove one ${item.name}`,
            dataset: { focusKey: `dec-${id}` },
            onclick: () => cart.setQuantity(id, line.quantity - 1),
          },
          '−',
        ),
        el('span', { class: 'quantity__value' }, line.quantity),
        el(
          'button',
          {
            type: 'button',
            class: 'quantity__button',
            'aria-label': `Add one more ${item.name}`,
            disabled: line.quantity >= MAX_QUANTITY,
            dataset: { focusKey: `inc-${id}` },
            onclick: () => cart.setQuantity(id, line.quantity + 1),
          },
          '+',
        ),
      ),
      el('p', { class: 'cart-line__total' }, formatPeso(line.quantity * item.priceCents)),
      el(
        'button',
        { type: 'button', class: 'link-button', 'aria-label': `Remove ${item.name} from cart`, onclick: () => cart.remove(id) },
        'Remove',
      ),
    );
  }

  function renderCart(summary) {
    // Re-rendering replaces the buttons, so remember which one had focus and restore it afterwards.
    const focusKey = linesList.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    linesList.replaceChildren(...summary.rows.map(renderLine));
    if (focusKey) linesList.querySelector(`[data-focus-key="${focusKey}"]`)?.focus();

    const isEmpty = summary.rows.length === 0;
    emptyMessage.hidden = !isEmpty;
    cartFooter.hidden = isEmpty;
    byId('cart-subtotal').textContent = formatPeso(summary.subtotalCents);

    cartWarning.hidden = summary.soldOut.length === 0;
    cartWarning.textContent = summary.soldOut.length
      ? `${summary.soldOut.join(', ')} ${summary.soldOut.length === 1 ? 'is' : 'are'} sold out. Please remove ${summary.soldOut.length === 1 ? 'it' : 'them'} to check out.`
      : '';
    checkoutButton.disabled = isEmpty || summary.soldOut.length > 0;

    // If the cart became empty or invalid while on the checkout step, go back to the cart.
    if (currentView === 'checkout' && checkoutButton.disabled) showView('cart');
  }

  // ----- Checkout -----

  function selectedOrderType() {
    return form.elements.namedItem('orderType').value;
  }

  function deliveryFee() {
    return selectedOrderType() === 'delivery' ? DELIVERY_FEE_CENTS : 0;
  }

  function renderCheckoutTotals(summary) {
    byId('checkout-subtotal').textContent = formatPeso(summary.subtotalCents);
    byId('checkout-delivery-fee').textContent = formatPeso(deliveryFee());
    byId('checkout-total').textContent = formatPeso(summary.subtotalCents + deliveryFee());
  }

  function updateAddressField() {
    const isDelivery = selectedOrderType() === 'delivery';
    addressField.hidden = !isDelivery;
    form.elements.namedItem('deliveryAddress').required = isDelivery;
    renderCheckoutTotals(cartSummary());
  }

  form.addEventListener('change', (event) => {
    if (event.target.name === 'orderType') updateAddressField();
  });

  function readForm() {
    const data = Object.fromEntries(new FormData(form));
    return {
      customerName: data.customerName.trim(),
      contactNumber: data.contactNumber.trim(),
      orderType: data.orderType,
      deliveryAddress: data.orderType === 'delivery' ? data.deliveryAddress.trim() : '',
      notes: data.notes.trim(),
    };
  }

  /** Quick checks for instant feedback. The server repeats every check, so these are a convenience only. */
  function validate(data) {
    const errors = {};
    if (data.customerName.length < 2) errors.customerName = 'Please enter your name.';
    if (!isValidPhMobile(data.contactNumber)) errors.contactNumber = 'Enter a valid PH mobile number, e.g. 0917 123 4567.';
    if (data.orderType === 'delivery' && data.deliveryAddress.length < 10) {
      errors.deliveryAddress = 'Please enter your complete delivery address.';
    }
    return errors;
  }

  function showFormError(message) {
    checkoutError.textContent = message;
    checkoutError.hidden = !message;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    showFormError('');

    const data = readForm();
    const errors = validate(data);
    if (Object.keys(errors).length > 0) {
      showFieldErrors(form, errors);
      return;
    }

    setBusy(placeOrderButton, true, 'Placing order…');
    checkoutKey ??= newCheckoutKey();
    try {
      // Only ids and quantities are sent. Prices are looked up again on the server, which rejects the order (409)
      // if its total differs from the one shown here, e.g. because a price changed after the menu was loaded.
      const { order } = await api.post('/api/orders', {
        ...data,
        items: cart.getLines(),
        expectedTotalCents: cartSummary().subtotalCents + deliveryFee(),
        idempotencyKey: checkoutKey,
      });
      cart.clear();
      form.reset();
      updateAddressField();
      rememberOrder(order);
      showConfirmation(order);
    } catch (error) {
      const unmatched = error.details?.fields ? showFieldErrors(form, error.details.fields) : [error.message];
      showFormError(unmatched.join(' '));
      if (error.status === 409 || error.details?.code === 'ITEM_NOT_FOUND') onMenuOutdated();
    } finally {
      setBusy(placeOrderButton, false);
    }
  });

  // ----- Confirmation -----

  function showConfirmation(order) {
    byId('confirmation-number').textContent = order.orderNumber;
    byId('confirmation-code').textContent = order.trackingCode;
    byId('confirmation-total').textContent = formatPeso(order.totalCents);
    byId('confirmation-type').textContent = ORDER_TYPE_LABELS[order.orderType];
    byId('confirmation-track-link').href = `/track?code=${encodeURIComponent(order.trackingCode)}`;
    showView('confirmation');
  }

  // ----- Rendering -----

  function render() {
    const summary = cartSummary();
    renderCart(summary);
    renderCheckoutTotals(summary);
  }

  cart.subscribe(render);

  return { open, render };
}
