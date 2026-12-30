/** A tap on a message is not a tap outside the pop-up, so it must not close it. */
export const keepOpenForToasts = (event: { target: EventTarget | null; detail: { originalEvent: Event }; preventDefault: () => void }) => {
  if (event.detail.originalEvent.target instanceof Element && event.detail.originalEvent.target.closest('[data-sileo-viewport]')) event.preventDefault()
}
