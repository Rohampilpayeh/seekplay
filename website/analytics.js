(function () {
  "use strict";

  var config = window.SEEKPLAY_ANALYTICS || {};
  var cloudflareToken = String(config.cloudflare || "").trim();
  var ga4Id = String(config.ga4 || "").trim();
  var CONSENT_KEY = "seekplay-analytics-consent";

  function readConsent() {
    try {
      return window.localStorage.getItem(CONSENT_KEY);
    } catch (error) {
      return null;
    }
  }

  function writeConsent(value) {
    try {
      window.localStorage.setItem(CONSENT_KEY, value);
    } catch (error) {
      /* Storage can be unavailable in private modes; the choice still applies to this page. */
    }
  }

  function trackingAllowed() {
    return !(
      navigator.doNotTrack === "1" ||
      window.doNotTrack === "1" ||
      navigator.globalPrivacyControl === true ||
      navigator.globalPrivacyControl === "1"
    );
  }

  function sendPageView() {
    if (!trackingAllowed()) return;
    var body = JSON.stringify({
      p: window.location.pathname,
      r: document.referrer ? document.referrer : "",
    });
    try {
      if (navigator.sendBeacon) {
        var blob = new Blob([body], { type: "application/json" });
        if (navigator.sendBeacon("/api/hit", blob)) return;
      }
      fetch("/api/hit", {
        method: "POST",
        body: body,
        headers: { "content-type": "application/json" },
        keepalive: true,
        credentials: "omit",
      }).catch(function () {});
    } catch (error) {
      /* Counting is best effort and must never break the page. */
    }
  }

  function loadCloudflare() {
    if (!cloudflareToken) return;
    var script = document.createElement("script");
    script.defer = true;
    script.src = "https://static.cloudflareinsights.com/beacon.min.js";
    script.setAttribute("data-cf-beacon", JSON.stringify({ token: cloudflareToken }));
    document.head.appendChild(script);
  }

  function loadGa4() {
    if (!ga4Id || window.__seekplayGa4Loaded) return;
    window.__seekplayGa4Loaded = true;

    window.dataLayer = window.dataLayer || [];
    window.gtag = function () {
      window.dataLayer.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("consent", "default", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "granted",
    });
    window.gtag("config", ga4Id, {
      anonymize_ip: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });

    var script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(ga4Id);
    document.head.appendChild(script);
  }

  function dismiss(banner) {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
  }

  function showConsent() {
    var banner = document.createElement("div");
    banner.className = "consent-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Analytics consent");

    var copy = document.createElement("p");
    copy.className = "consent-copy";
    copy.textContent =
      "SeekPlay uses cookie-free page counts. With your permission, Google Analytics helps us see which pages are useful. No ads, no profiles.";
    var link = document.createElement("a");
    link.href = "/privacy";
    link.textContent = "Privacy";
    copy.appendChild(document.createTextNode(" "));
    copy.appendChild(link);

    var actions = document.createElement("div");
    actions.className = "consent-actions";

    var allow = document.createElement("button");
    allow.type = "button";
    allow.className = "button button-small";
    allow.textContent = "Allow analytics";
    allow.addEventListener("click", function () {
      writeConsent("granted");
      loadGa4();
      dismiss(banner);
    });

    var decline = document.createElement("button");
    decline.type = "button";
    decline.className = "button button-small button-secondary";
    decline.textContent = "Essential only";
    decline.addEventListener("click", function () {
      writeConsent("denied");
      dismiss(banner);
    });

    actions.appendChild(allow);
    actions.appendChild(decline);
    banner.appendChild(copy);
    banner.appendChild(actions);
    document.body.appendChild(banner);
  }

  sendPageView();
  loadCloudflare();

  if (!ga4Id) return;
  if (!trackingAllowed()) return;

  var consent = readConsent();
  if (consent === "granted") {
    loadGa4();
  } else if (consent !== "denied") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", showConsent, { once: true });
    } else {
      showConsent();
    }
  }

  window.seekplayAnalytics = {
    allow: function () {
      writeConsent("granted");
      loadGa4();
    },
    deny: function () {
      writeConsent("denied");
    },
  };
})();
