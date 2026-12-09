const REPO = "Rohampilpayeh/seekplay";

function initNav() {
  const toggle = document.querySelector("[data-nav-toggle]");
  const nav = document.querySelector("[data-nav]");
  if (!toggle || !nav) return;

  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("is-open");
    toggle.setAttribute("aria-expanded", String(open));
  });

  nav.addEventListener("click", (event) => {
    if (event.target instanceof HTMLAnchorElement) {
      nav.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !nav.classList.contains("is-open")) return;
    nav.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.focus();
  });
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return null;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

async function loadLatestRelease() {
  const version = document.querySelector("[data-release-version]");
  const meta = document.querySelector("[data-release-meta]");
  const download = document.querySelector("[data-release-download]");
  const notes = document.querySelector("[data-release-notes]");

  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) return;

    const release = await response.json();
    const installer = (release.assets || []).find((asset) =>
      /x64-setup\.exe$/i.test(asset.name || ""),
    );

    if (version && release.tag_name) {
      version.textContent = `SeekPlay ${String(release.tag_name).replace(/^v/, "")}`;
    }
    if (notes && release.html_url) notes.href = release.html_url;

    if (download) {
      download.href = installer?.browser_download_url || release.html_url;
      download.title = installer?.name || "Latest Windows installer";
    }

    if (meta) {
      const parts = ["Windows 10/11 x64"];
      const size = installer ? formatBytes(installer.size) : null;
      const date = release.published_at ? formatDate(release.published_at) : null;
      if (size) parts.push(size);
      if (date) parts.push(`Released ${date}`);
      meta.textContent = parts.join(", ");
    }
  } catch {
    // The static links still work when GitHub's API is unavailable or rate-limited.
  }
}

function init() {
  initNav();
  loadLatestRelease();

  const year = document.querySelector("[data-year]");
  if (year) year.textContent = String(new Date().getFullYear());
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
