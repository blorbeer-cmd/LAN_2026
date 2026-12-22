// The marker behind the active bottom-navigation icon is one element that
// glides between equally wide slots (see .bottom-nav-inner::before), so it only
// needs the number of visible entries and the active position.
export function syncNavPill(inner) {
  if (!inner) return;
  const visible = [...inner.querySelectorAll('.nav-btn')].filter((button) => !button.hidden);
  const index = visible.findIndex((button) => button.classList.contains('active'));
  inner.toggleAttribute('data-has-active', index !== -1);
  // Without an active entry the marker fades out where it last was.
  if (index === -1) return;
  inner.style.setProperty('--nav-slot-count', String(visible.length));
  inner.style.setProperty('--nav-slot-active', String(index));
}
