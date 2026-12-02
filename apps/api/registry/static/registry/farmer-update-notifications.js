(() => {
  const notification = document.getElementById("farmer-update-notification");
  const link = notification.querySelector("a");

  async function refreshPendingUpdates() {
    if (document.hidden) return;
    try {
      const response = await fetch(notification.dataset.countUrl, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return;
      const { pending } = await response.json();
      const message = pending === 1
        ? "1 farmer update is waiting for review"
        : `${pending} farmer updates are waiting for review`;
      if (pending > 0 && link.textContent !== message) link.textContent = message;
      notification.hidden = pending === 0;
    } catch {
      // Leave the last known count visible if the connection drops.
    }
  }

  document.addEventListener("visibilitychange", refreshPendingUpdates);
  window.setInterval(refreshPendingUpdates, 15000);
  refreshPendingUpdates();
})();
