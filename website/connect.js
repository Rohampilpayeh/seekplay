const PEER_PATTERN = /^peer_[a-z0-9]{8,64}$/;

function readPeer() {
  const params = new URLSearchParams(window.location.search);
  let value = params.get("peer") || "";
  if (!value && window.location.hash.length > 1) {
    const hash = window.location.hash.slice(1);
    const hashParams = new URLSearchParams(hash);
    value = hashParams.get("peer") || hash;
  }
  return value.trim().toLowerCase();
}

function setStatus(message) {
  const status = document.getElementById("connect-status");
  if (status) status.textContent = message;
}

function flash(button, label) {
  const original = button.textContent;
  button.textContent = label;
  window.setTimeout(() => {
    button.textContent = original;
  }, 1800);
}

async function copyText(text, button, label) {
  try {
    await navigator.clipboard.writeText(text);
    flash(button, "Copied");
    setStatus(label);
  } catch {
    setStatus("Copy failed. Select the ID and copy it manually.");
  }
}

function init() {
  const peer = readPeer();
  const box = document.getElementById("peer-box");
  const value = document.getElementById("peer-value");
  const copyId = document.getElementById("copy-id");
  const copyLink = document.getElementById("copy-link");
  const title = document.getElementById("connect-title");
  const lede = document.getElementById("connect-lede");
  if (!box || !value || !copyId || !copyLink) return;

  if (!PEER_PATTERN.test(peer)) {
    if (peer) {
      title.textContent = "This friend link is incomplete";
      lede.textContent =
        "No friend ID was found in the link. Ask your friend to copy their friend link again from SeekPlay → Friends.";
    }
    return;
  }

  box.hidden = false;
  value.textContent = peer;
  copyId.addEventListener("click", () => {
    void copyText(peer, copyId, "Copied the friend ID. Paste it into SeekPlay → Friends → Add friend.");
  });
  copyLink.addEventListener("click", () => {
    void copyText(window.location.href, copyLink, "Copied the friend link.");
  });
}

init();
