/**
 * Accesso dinamico in the browser. On the secret address it keeps the pass
 * and opens the admin; on the admin's sign-in form it puts the pass in the
 * form's hidden field. The pass stays in this browser only (localStorage),
 * until it expires.
 */
const KEY = 'accesso-dinamico';
const FIELD = 'accesso_dinamico';

(() => {
  const script = document.currentScript as HTMLScriptElement | null;
  const given = script?.dataset.pass;
  const to = script?.dataset.to;
  try {
    if (given && to) {
      localStorage.setItem(KEY, given);
      location.replace(to);
      return;
    }
    const pass = localStorage.getItem(KEY);
    if (!pass) return;
    const expiry = Number(pass.split('.')[0]);
    if (!(expiry * 1000 > Date.now())) {
      localStorage.removeItem(KEY);
      return;
    }
    document
      .querySelectorAll<HTMLInputElement>(`input[name="${FIELD}"]`)
      .forEach((field) => (field.value = pass));
  } catch {
    // No storage (private window with storage blocked): the sign-in is refused with a message.
    if (to) location.replace(to);
  }
})();
