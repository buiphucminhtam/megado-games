/* Megado Studio Smart OS Catalog, UTM Passthrough & Desktop QR Controller */
(function () {
  "use strict";

  function detectOS() {
    const ua = navigator.userAgent || "";
    const isIPadOS =
      navigator.platform === "MacIntel" &&
      typeof navigator.maxTouchPoints === "number" &&
      navigator.maxTouchPoints > 1;
    if (/iPhone|iPad|iPod/i.test(ua) || isIPadOS) return "ios";
    if (/Android/i.test(ua)) return "android";
    return "desktop";
  }

  function sanitizeToken(val) {
    return String(val || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^[_-]+|[_-]+$/g, "");
  }

  function readUtmParams() {
    const sp = new URLSearchParams(window.location.search || "");
    const source = sanitizeToken(sp.get("utm_source") || sp.get("src") || "") || "megado_hub";
    const medium = sanitizeToken(sp.get("utm_medium") || "") || "web";
    const campaign = sanitizeToken(sp.get("utm_campaign") || "");
    return { source: source, medium: medium, campaign: campaign, hasCustom: sp.has("utm_source") || sp.has("src") };
  }

  function buildAppleCt(source, slug, angle) {
    const raw = [sanitizeToken(source) || "web", sanitizeToken(slug) || "game", sanitizeToken(angle) || "hub"]
      .filter(Boolean)
      .join("_");
    if (raw.length <= 30) return raw;
    return raw.slice(0, 30).replace(/[_-]+$/, "");
  }

  function patchStoreLink(anchor, utm) {
    const platform = anchor.getAttribute("data-store-platform");
    const baseHref = anchor.getAttribute("data-base-url") || anchor.getAttribute("href");
    const slug = anchor.getAttribute("data-game-slug") || "megado";
    if (!baseHref || !platform) return;

    try {
      const u = new URL(baseHref);
      if (platform === "ios") {
        u.searchParams.delete("l");
        u.searchParams.set("ct", buildAppleCt(utm.source, slug, utm.campaign || "hub"));
        u.searchParams.set("mt", "8");
      } else if (platform === "android") {
        const camp = utm.campaign || slug + "_hub";
        const ref = "utm_source=" + utm.source + "&utm_medium=" + utm.medium + "&utm_campaign=" + camp;
        u.searchParams.set("referrer", ref);
      } else if (platform === "play") {
        if (utm.hasCustom) {
          u.searchParams.set("utm_source", utm.source);
          u.searchParams.set("utm_medium", utm.medium);
          if (utm.campaign) u.searchParams.set("utm_campaign", utm.campaign);
        }
      }
      anchor.setAttribute("href", u.toString());
    } catch (_) {
      /* keep static clean fallback href */
    }
  }

  function appendUtmToUrl(rawUrl, utm) {
    try {
      const u = new URL(rawUrl, window.location.href);
      u.searchParams.set("utm_source", utm.hasCustom ? utm.source : "desktop_qr");
      u.searchParams.set("utm_medium", "qr");
      if (utm.campaign) u.searchParams.set("utm_campaign", utm.campaign);
      return u.toString();
    } catch (_) {
      return rawUrl;
    }
  }

  function init() {
    const os = detectOS();
    const utm = readUtmParams();
    document.documentElement.setAttribute("data-os", os);

    // Patch all tracked store & smart-play links with live UTM params (clean US locale).
    document.querySelectorAll("a[data-store-platform]").forEach(function (a) {
      patchStoreLink(a, utm);
    });

    // OS status pill on index page
    const osBanner = document.getElementById("os-detect-pill");
    if (osBanner) {
      if (os === "ios") {
        osBanner.textContent = "iPhone / iPad detected — iOS + Android cross-platform hits prioritized first";
      } else if (os === "android") {
        osBanner.textContent = "Android detected — all 14 Megado Studio games ready on Google Play";
      } else {
        osBanner.textContent = "Desktop mode — play 2 instant HTML5 demos now or scan any QR to install on mobile";
      }
    }

    // Reorder catalog cards on iOS so iOS+Android games always surface first
    const grid = document.getElementById("catalog-grid");
    if (grid && os === "ios") {
      const cards = Array.from(grid.querySelectorAll(".game-card"));
      cards.sort(function (a, b) {
        const aIos = a.getAttribute("data-has-ios") === "1" ? 0 : 1;
        const bIos = b.getAttribute("data-has-ios") === "1" ? 0 : 1;
        if (aIos !== bIos) return aIos - bIos;
        return Number(a.getAttribute("data-priority") || 99) - Number(b.getAttribute("data-priority") || 99);
      });
      cards.forEach(function (c) {
        grid.appendChild(c);
      });
    }

    // Highlight primary CTA per OS
    document.querySelectorAll(".game-card").forEach(function (card) {
      const iosBtn = card.querySelector('a[data-store-platform="ios"]');
      const gpBtn = card.querySelector('a[data-store-platform="android"]');
      if (os === "ios" && iosBtn) {
        iosBtn.classList.add("btn-primary");
        iosBtn.classList.remove("btn-secondary");
        if (gpBtn) {
          gpBtn.classList.remove("btn-primary");
          gpBtn.classList.add("btn-secondary");
        }
      } else if (os === "android" && gpBtn) {
        gpBtn.classList.add("btn-primary");
        gpBtn.classList.remove("btn-secondary");
        if (iosBtn) {
          iosBtn.classList.remove("btn-primary");
          iosBtn.classList.add("btn-secondary");
        }
      }
    });

    // Render any inline QR containers on desktop/detail pages
    if (window.MegadoQR) {
      document.querySelectorAll("[data-auto-qr]").forEach(function (el) {
        const target = el.getAttribute("data-auto-qr");
        const px = parseInt(el.getAttribute("data-qr-size") || "156", 10);
        if (target) {
          el.innerHTML = window.MegadoQR.toSVG(appendUtmToUrl(target, utm), px);
        }
      });
    }

    // Interactive filter pills + search on index
    const filterButtons = Array.from(document.querySelectorAll("[data-filter-type]"));
    const searchInput = document.getElementById("catalog-search");
    let activePlatform = "all";
    let activeGenre = "all";

    function applyFilters() {
      if (!grid) return;
      const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
      let visible = 0;
      grid.querySelectorAll(".game-card").forEach(function (card) {
        const hasIos = card.getAttribute("data-has-ios") === "1";
        const isPlayable = card.getAttribute("data-playable") === "1";
        const genre = card.getAttribute("data-genre") || "";
        const hay = (card.getAttribute("data-search") || "").toLowerCase();

        const platOk =
          activePlatform === "all" ||
          (activePlatform === "ios" && hasIos) ||
          (activePlatform === "playable" && isPlayable);
        const genreOk = activeGenre === "all" || genre === activeGenre;
        const qOk = !query || hay.indexOf(query) !== -1;

        const show = platOk && genreOk && qOk;
        card.style.display = show ? "" : "none";
        if (show) visible++;
      });
      const countEl = document.getElementById("catalog-count");
      if (countEl) {
        countEl.textContent = "Showing " + visible + " of " + grid.querySelectorAll(".game-card").length + " games";
      }
    }

    filterButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        const kind = btn.getAttribute("data-filter-type");
        const val = btn.getAttribute("data-filter-value") || "all";
        if (kind === "platform") activePlatform = val;
        if (kind === "genre") activeGenre = val;
        filterButtons
          .filter(function (b) {
            return b.getAttribute("data-filter-type") === kind;
          })
          .forEach(function (b) {
            const on = b === btn;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
          });
        applyFilters();
      });
    });

    if (searchInput) {
      searchInput.addEventListener("input", applyFilters);
    }

    // Desktop QR modal
    const modal = document.getElementById("qr-modal");
    const modalTitle = document.getElementById("qr-modal-title");
    const modalSub = document.getElementById("qr-modal-sub");
    const modalSvg = document.getElementById("qr-modal-svg");
    const modalLink = document.getElementById("qr-modal-link");
    const closeBtn = document.getElementById("qr-modal-close");

    function closeModal() {
      if (!modal) return;
      modal.hidden = true;
      document.body.style.overflow = "";
    }

    if (modal && window.MegadoQR) {
      document.querySelectorAll("[data-open-qr]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const title = btn.getAttribute("data-qr-title") || "Megado Studio";
          const targetUrl = appendUtmToUrl(btn.getAttribute("data-open-qr") || window.location.href, utm);
          if (modalTitle) modalTitle.textContent = title;
          if (modalSub) modalSub.textContent = "Scan with your iPhone or Android camera to jump straight to the store.";
          if (modalSvg) modalSvg.innerHTML = window.MegadoQR.toSVG(targetUrl, 210);
          if (modalLink) modalLink.setAttribute("href", targetUrl);
          modal.hidden = false;
          document.body.style.overflow = "hidden";
        });
      });
      if (closeBtn) closeBtn.addEventListener("click", closeModal);
      modal.addEventListener("click", function (ev) {
        if (ev.target === modal) closeModal();
      });
      document.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape" && !modal.hidden) closeModal();
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
