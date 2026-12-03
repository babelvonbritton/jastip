// jsdom has no <dialog> showModal/close, but the Modal component
// (and ModalPicker, built on it) drives dialogs through them. Polyfill
// the pair for tests only — real browsers implement both. `open`
// reflects the attribute in jsdom, so setting/removing it keeps
// Modal's `dialog.open` checks working.
if (typeof HTMLDialogElement !== "undefined") {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal?: () => void;
  };
  if (typeof proto.showModal !== "function") {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }
  if (typeof proto.close !== "function") {
    proto.close = function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    };
  }
}
