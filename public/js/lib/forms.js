/**
 * Field error helpers. Each form has <p class="field__error" data-error-for="fieldName"> placeholders;
 * messages come from client-side checks or from the server's 422 `details.fields` object.
 */

export function clearFieldErrors(form) {
  for (const message of form.querySelectorAll('[data-error-for]')) message.textContent = '';
  for (const control of form.querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid');
}

/** Shows messages next to their fields and returns the messages that have no matching field. */
export function showFieldErrors(form, errors = {}) {
  const unmatched = [];
  let firstInvalid = null;

  for (const [field, message] of Object.entries(errors)) {
    const slot = form.querySelector(`[data-error-for="${CSS.escape(field)}"]`);
    if (!slot) {
      unmatched.push(message);
      continue;
    }
    slot.textContent = message;
    const control = form.elements.namedItem(field);
    const target = control instanceof RadioNodeList ? control[0] : control;
    if (target) {
      target.setAttribute('aria-invalid', 'true');
      firstInvalid ??= target;
    }
  }

  firstInvalid?.focus();
  return unmatched;
}

/** Same rule as the server: 09XXXXXXXXX or +639XXXXXXXXX, spaces and dashes allowed. */
export function isValidPhMobile(value) {
  return /^(?:\+?63|0)9\d{9}$/.test(String(value).replace(/[\s().-]/g, ''));
}

export function setBusy(button, busy, busyLabel) {
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = busyLabel;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label ?? button.textContent;
    button.disabled = false;
  }
}
