(function () {
  // The code is checked by the Node server (POST /api/access). When it is correct,
  // the server sets a secure session cookie; the browser itself stores nothing.
  const form = document.getElementById("access-form");
  const codeInput = document.getElementById("access-code");
  const message = document.getElementById("access-message");

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "Checking...";

    try {
      const response = await fetch("/api/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ code: codeInput.value })
      });

      if (!response.ok) {
        const { error } = await response.json().catch(() => ({}));
        message.textContent = error || "Invalid access code.";
        codeInput.select();
        return;
      }

      const returnUrl = new URLSearchParams(window.location.search).get("return");
      if (returnUrl && returnUrl.startsWith("/") && !returnUrl.startsWith("//") && !returnUrl.startsWith("/\\")) {
        window.location.assign(returnUrl);
      } else {
        window.location.assign("/");
      }
    } catch (_) {
      message.textContent = "Access is temporarily unavailable.";
    }
  });
})();
