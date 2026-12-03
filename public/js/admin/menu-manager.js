/** Menu management (admin): list items, toggle availability, and add or edit items in a dialog. */
import { api } from '../lib/api.js';
import { byId, el } from '../lib/dom.js';
import { clearFieldErrors, setBusy, showFieldErrors } from '../lib/forms.js';
import { formatPeso } from '../lib/format.js';
import { showToast } from '../lib/toast.js';

export function createMenuManager({ onUnauthorized }) {
  const tableBody = byId('menu-table-body');
  const errorBox = byId('menu-error');
  const dialog = byId('item-dialog');
  const form = byId('item-form');
  const formError = byId('item-form-error');
  const saveButton = byId('item-save');
  const field = (name) => form.elements.namedItem(name);

  let categories = [];
  let editingId = null;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = !message;
  }

  function handleError(error) {
    if (error.status === 401) onUnauthorized();
    else showError(error.message);
  }

  // ----- Table -----

  async function toggleAvailability(item, checkbox) {
    checkbox.disabled = true;
    try {
      const { item: updated } = await api.patch(`/api/admin/menu-items/${item.id}`, { isAvailable: checkbox.checked });
      showToast(`${updated.name} is now ${updated.isAvailable ? 'available' : 'sold out'}.`);
      await load();
    } catch (error) {
      checkbox.checked = !checkbox.checked;
      checkbox.disabled = false;
      handleError(error);
    }
  }

  function renderRow(item, categoryNames) {
    return el(
      'tr',
      { class: item.isAvailable ? null : 'is-unavailable' },
      el(
        'td',
        {},
        el('span', { class: 'item-name' }, item.name),
        item.description && el('span', { class: 'item-description' }, item.description),
      ),
      el('td', {}, categoryNames.get(item.categoryId) ?? '—'),
      el('td', { class: 'num' }, formatPeso(item.priceCents)),
      el(
        'td',
        {},
        el(
          'label',
          { class: 'switch' },
          el('input', {
            type: 'checkbox',
            role: 'switch',
            checked: item.isAvailable,
            'aria-label': `${item.name} is available`,
            onchange: (event) => toggleAvailability(item, event.currentTarget),
          }),
          el('span', { class: 'switch__label' }, item.isAvailable ? 'Available' : 'Sold out'),
        ),
      ),
      el(
        'td',
        { class: 'actions' },
        el(
          'button',
          { type: 'button', class: 'button button--ghost button--small', 'aria-label': `Edit ${item.name}`, onclick: () => openDialog(item) },
          'Edit',
        ),
      ),
    );
  }

  async function load() {
    try {
      const menu = await api.get('/api/menu');
      categories = menu.categories;
      const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
      tableBody.replaceChildren(...menu.items.map((item) => renderRow(item, categoryNames)));
      showError('');
    } catch (error) {
      handleError(error);
    }
  }

  // ----- Add / edit dialog -----

  function openDialog(item = null) {
    editingId = item ? item.id : null;
    form.reset();
    clearFieldErrors(form);
    formError.hidden = true;
    byId('item-dialog-title').textContent = item ? `Edit ${item.name}` : 'Add menu item';

    field('categoryId').replaceChildren(
      el('option', { value: '' }, 'Choose a category…'),
      ...categories.map((category) => el('option', { value: category.id }, category.name)),
    );

    if (item) {
      field('name').value = item.name;
      field('categoryId').value = String(item.categoryId);
      field('description').value = item.description;
      field('price').value = (item.priceCents / 100).toFixed(2);
      field('isAvailable').checked = item.isAvailable;
    }
    dialog.showModal();
  }

  function readForm() {
    const priceText = field('price').value.trim();
    return {
      name: field('name').value.trim(),
      categoryId: Number(field('categoryId').value),
      description: field('description').value.trim(),
      price: priceText === '' ? Number.NaN : Number(priceText),
      isAvailable: field('isAvailable').checked,
    };
  }

  function validate(data) {
    const errors = {};
    if (data.name.length < 2) errors.name = 'Enter a name of at least 2 characters.';
    if (!data.categoryId) errors.categoryId = 'Choose a category.';
    if (!(data.price >= 1 && data.price <= 10_000)) errors.price = 'Enter a price from ₱1.00 to ₱10,000.00.';
    return errors;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    formError.hidden = true;

    const data = readForm();
    const errors = validate(data);
    if (Object.keys(errors).length > 0) {
      showFieldErrors(form, errors);
      return;
    }

    const body = {
      name: data.name,
      categoryId: data.categoryId,
      description: data.description,
      priceCents: Math.round(data.price * 100), // the API works in whole centavos
      isAvailable: data.isAvailable,
    };

    setBusy(saveButton, true, 'Saving…');
    try {
      const { item } = editingId
        ? await api.patch(`/api/admin/menu-items/${editingId}`, body)
        : await api.post('/api/admin/menu-items', body);
      dialog.close();
      showToast(editingId ? `Saved changes to ${item.name}.` : `Added ${item.name} to the menu.`);
      await load();
    } catch (error) {
      if (error.status === 401) {
        dialog.close();
        onUnauthorized();
        return;
      }
      // The API names the price field `priceCents`; the form calls it `price`.
      const { priceCents, ...fields } = error.details?.fields ?? {};
      if (priceCents) fields.price = priceCents;
      const unmatched = error.details?.fields ? showFieldErrors(form, fields) : [error.message];
      if (unmatched.length > 0) {
        formError.textContent = unmatched.join(' ');
        formError.hidden = false;
      }
    } finally {
      setBusy(saveButton, false);
    }
  });

  byId('item-cancel').addEventListener('click', () => dialog.close());
  byId('add-item-button').addEventListener('click', () => openDialog());

  return { load };
}
