// jsdom has no modal dialogs: here one that is shown is open, and no more than that.
function showModal(this: HTMLDialogElement) {
  this.open = true
}

function close(this: HTMLDialogElement) {
  this.open = false
}

export const allowModalDialogs = () => {
  Object.assign(HTMLDialogElement.prototype, { showModal, close })
}
