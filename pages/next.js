// Moves on without sending the values anywhere, not even to the URL.
document.addEventListener('submit', (event) => {
  if (event.defaultPrevented) return;
  event.preventDefault();
  const { next } = event.target.dataset;
  if (next) location.href = next;
});
