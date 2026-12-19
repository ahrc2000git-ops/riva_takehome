// Reusable jsdom native-dialog shim for component tests; production code still calls native dialog APIs.

/**
 * Installs minimal showModal/close behavior only when jsdom does not provide it.
 * Inputs: none. Output: native dialog methods and open-attribute synchronization for tests.
 */
function installDialogShim(): void {
  if (typeof HTMLDialogElement === 'undefined') {
    return;
  }

  // Force the explicit pointer fallback path even if a future jsdom exposes a closedBy property.
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'closedBy');

  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal(): void {
      this.setAttribute('open', '');
    };
  }

  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close(): void {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
}

installDialogShim();
