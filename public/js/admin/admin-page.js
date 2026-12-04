/**
 * Staff dashboard shell: login / logout, role-aware tabs, and wiring for the three panels.
 * Hiding tabs is only a convenience; the API enforces every role check on the server.
 */
import { api } from '../lib/api.js';
import { byId } from '../lib/dom.js';
import { clearFieldErrors, setBusy, showFieldErrors } from '../lib/forms.js';
import { showToast } from '../lib/toast.js';
import { createMenuManager } from './menu-manager.js';
import { createOrdersBoard } from './orders-board.js';
import { createSalesSummary } from './sales-summary.js';

const loginView = byId('login-view');
const dashboardView = byId('dashboard-view');
const bootStatus = byId('boot-status');
const userMenu = byId('user-menu');
const loginForm = byId('login-form');
const loginError = byId('login-error');
const tabs = [...document.querySelectorAll('[role="tab"]')];

function handleUnauthorized() {
  showLogin('Your session has ended. Please log in again.');
}

const panels = {
  orders: createOrdersBoard({ onUnauthorized: handleUnauthorized }),
  menu: createMenuManager({ onUnauthorized: handleUnauthorized }),
  sales: createSalesSummary({ onUnauthorized: handleUnauthorized }),
};

// ----- Views -----

function showLogin(message = '') {
  panels.orders.stop();
  bootStatus.hidden = true;
  dashboardView.hidden = true;
  userMenu.hidden = true;
  loginView.hidden = false;
  loginError.textContent = message;
  loginError.hidden = !message;
  loginForm.elements.namedItem('username').focus();
}

function showDashboard(user) {
  bootStatus.hidden = true;
  loginView.hidden = true;
  dashboardView.hidden = false;
  userMenu.hidden = false;
  byId('user-name').textContent = user.username;
  byId('user-role').textContent = user.role === 'admin' ? 'Admin' : 'Cashier';

  for (const tab of tabs) {
    const requiredRole = tab.dataset.requiresRole;
    tab.hidden = Boolean(requiredRole) && requiredRole !== user.role;
  }
  selectTab('orders');
}

// ----- Tabs -----

function selectTab(name) {
  for (const tab of tabs) {
    const selected = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId(tab.getAttribute('aria-controls')).hidden = !selected;
  }

  if (name === 'orders') panels.orders.start();
  else panels.orders.stop();
  if (name === 'menu') panels.menu.load();
  if (name === 'sales') panels.sales.load();
}

for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab.dataset.tab));
  // Arrow keys move between tabs, following the WAI-ARIA tabs pattern.
  tab.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const visible = tabs.filter((candidate) => !candidate.hidden);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = visible[(visible.indexOf(tab) + step + visible.length) % visible.length];
    next.focus();
    selectTab(next.dataset.tab);
  });
}

// ----- Login / logout -----

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(loginForm);
  loginError.hidden = true;

  const username = loginForm.elements.namedItem('username').value.trim();
  const password = loginForm.elements.namedItem('password').value;
  const errors = {};
  if (!username) errors.username = 'Enter your username.';
  if (!password) errors.password = 'Enter your password.';
  if (Object.keys(errors).length > 0) {
    showFieldErrors(loginForm, errors);
    return;
  }

  const button = byId('login-button');
  setBusy(button, true, 'Logging in…');
  try {
    const { user } = await api.post('/api/auth/login', { username, password });
    loginForm.reset();
    showDashboard(user);
  } catch (error) {
    loginError.textContent = error.message;
    loginError.hidden = false;
    loginForm.elements.namedItem('password').select();
  } finally {
    setBusy(button, false);
  }
});

byId('logout-button').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  setBusy(button, true, 'Logging out…');
  try {
    await api.post('/api/auth/logout');
    showLogin();
  } catch (error) {
    // The session cookie may still be set, so stay on the dashboard and say so instead of pretending it worked.
    showToast(`Could not log out: ${error.message}`, { duration: 6000 });
  } finally {
    setBusy(button, false);
  }
});

// ----- Start -----

async function init() {
  try {
    const { user } = await api.get('/api/auth/me');
    showDashboard(user);
  } catch (error) {
    showLogin(error.status === 401 ? '' : error.message);
  }
}

init();
