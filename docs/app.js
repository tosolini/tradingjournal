(function () {
  "use strict";

  const content = window.SITE_CONTENT;
  if (!content) return;

  // ── SVG Icon Library (matches app icons.tsx stroke style) ──────────────
  const ICONS = {
    trending:
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>',
    pie:
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>',
    activity:
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
    calendar:
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>',
    book:
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
    command:
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z"/></svg>',
  };

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    if (Array.isArray(children)) {
      children.forEach((c) => c && node.appendChild(c));
    }
    return node;
  }

  // ── Theme Toggle (synced with <meta name="color-scheme"> + data-theme) ──
  const metaScheme = document.querySelector('meta[name="color-scheme"]');
  const THEME_KEY = "tj-website-theme";

  function applyTheme(theme) {
    const t = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", t);
    if (metaScheme) metaScheme.setAttribute("content", t);
    const btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.setAttribute("aria-label", t === "dark" ? "Switch to light theme" : "Switch to dark theme");
      btn.setAttribute("title", t === "dark" ? "Switch to light theme" : "Switch to dark theme");
    }
  }

  const savedTheme = (() => {
    try {
      return localStorage.getItem(THEME_KEY);
    } catch {
      return null;
    }
  })();
  applyTheme(savedTheme || "dark");

  document.getElementById("theme-toggle")?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore storage errors */
    }
    applyTheme(next);
  });

  window.addEventListener("storage", (e) => {
    if (e.key === THEME_KEY && e.newValue) applyTheme(e.newValue);
  });

  // ── Populate data-driven sections ──────────────────────────────────────
  const versionEls = document.querySelectorAll("[data-version]");
  versionEls.forEach((n) => (n.textContent = `v${content.meta.version}`));

  const yearEl = document.getElementById("footer-year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // Proof strip
  const proofGrid = document.getElementById("proof-grid");
  if (proofGrid) {
    content.proofItems.forEach((item) => {
      proofGrid.appendChild(
        el("div", { class: "proof-item reveal" }, [
          el("div", { class: "proof-label", text: item.label }),
          el("div", { class: "proof-detail", text: item.detail }),
        ])
      );
    });
  }

  // Feature bento cards
  const featuresGrid = document.getElementById("features-grid");
  if (featuresGrid) {
    content.features.forEach((f) => {
      const iconCls = f.accent === "blue" ? "feature-icon blue" : "feature-icon";
      const cardCls =
        f.accent === "blue"
          ? "card card-hairline card-hairline-blue feature-card reveal"
          : "card card-hairline feature-card reveal";
      featuresGrid.appendChild(
        el("article", { class: cardCls }, [
          el("div", { class: "feature-top" }, [
            el("span", { class: iconCls, "aria-hidden": "true", html: ICONS[f.icon] || ICONS.activity }),
            el("span", { class: "feature-tag", text: f.tag }),
          ]),
          el("h3", { text: f.title }),
          el("p", { text: f.summary }),
          el(
            "div",
            { class: "chip-row" },
            f.highlights.map((h) => el("span", { class: "chip", text: h }))
          ),
        ])
      );
    });
  }

  // LLM providers
  const providersGrid = document.getElementById("providers-grid");
  if (providersGrid) {
    content.providers.forEach((p) => {
      providersGrid.appendChild(
        el("span", { class: "provider-pill" }, [
          document.createTextNode(p.name + " "),
          el("small", { text: p.mode }),
        ])
      );
    });
  }

  // ── Interactive Showcase + sliding tab indicator ───────────────────────
  const tablist = document.getElementById("showcase-tablist");
  const tabIndicator = document.getElementById("showcase-tab-indicator");
  const showcaseBtn = document.getElementById("showcase-zoom-btn");
  const showcaseVisual = document.getElementById("showcase-visual");
  const showcaseTitle = document.getElementById("showcase-title");
  const showcaseRoute = document.getElementById("showcase-route");
  const showcaseCaption = document.getElementById("showcase-caption");
  const vpDesktop = document.getElementById("vp-desktop");
  const vpMobile = document.getElementById("vp-mobile");

  let activeIndex = 0;
  let activeViewport = "desktop";

  function moveIndicator(button) {
    if (!tabIndicator || !button || !tablist) return;
    tabIndicator.style.width = `${button.offsetWidth}px`;
    tabIndicator.style.transform = `translateX(${button.offsetLeft}px)`;
  }

  function renderShowcase(idx, animate = true) {
    const item = content.showcase[idx];
    if (!item) return;
    activeIndex = idx;

    // Reset to desktop if selected screen has no mobile capture
    if (activeViewport === "mobile" && !item.mobile) {
      activeViewport = "desktop";
    }

    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    tabs.forEach((t, i) => {
      const selected = i === idx;
      t.setAttribute("aria-selected", selected ? "true" : "false");
      t.setAttribute("tabindex", selected ? "0" : "-1");
      if (selected) moveIndicator(t);
    });

    if (vpDesktop && vpMobile) {
      vpDesktop.setAttribute("aria-pressed", activeViewport === "desktop" ? "true" : "false");
      vpMobile.setAttribute("aria-pressed", activeViewport === "mobile" ? "true" : "false");
      vpMobile.disabled = !item.mobile;
      vpMobile.title = item.mobile ? "Preview mobile screenshot" : "Desktop capture only for this view";
    }

    const swap = () => {
      const isMobile = activeViewport === "mobile" && Boolean(item.mobile);
      const src = isMobile ? item.mobile : item.desktop;
      const alt = isMobile ? item.mobileAlt : item.desktopAlt;
      showcaseBtn.classList.toggle("is-mobile-view", isMobile);
      showcaseVisual.innerHTML = "";

      if (isMobile) {
        const frame = el("div", { class: "phone-frame" }, [
          el("img", { src, alt, width: "780", height: "1688", loading: "lazy" }),
        ]);
        showcaseVisual.appendChild(frame);
      } else {
        const frame = el("div", { class: "browser-frame" }, [
          el("div", { class: "browser-chrome", "aria-hidden": "true" }, [
            el("div", { class: "browser-dots" }, [el("span"), el("span"), el("span")]),
            el("div", { class: "browser-url", text: `localhost:15173${item.route}` }),
          ]),
          el("img", { src, alt, width: "1440", height: "900", loading: "lazy" }),
        ]);
        showcaseVisual.appendChild(frame);
      }

      showcaseTitle.textContent = item.title;
      showcaseRoute.textContent = item.route;
      showcaseCaption.textContent = item.caption;
      showcaseBtn.classList.remove("is-swapping");
    };

    if (animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      showcaseBtn.classList.add("is-swapping");
      setTimeout(swap, 120);
    } else {
      swap();
    }
  }

  if (tablist && content.showcase.length > 0) {
    content.showcase.forEach((s, idx) => {
      const btn = el("button", {
        type: "button",
        role: "tab",
        id: `tab-${s.id}`,
        class: "tab-btn",
        "aria-selected": idx === 0 ? "true" : "false",
        "aria-controls": "showcase-panel",
        tabindex: idx === 0 ? "0" : "-1",
        text: s.label,
      });
      btn.addEventListener("click", () => renderShowcase(idx));
      btn.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight") {
          const next = (idx + 1) % content.showcase.length;
          renderShowcase(next);
          tablist.querySelectorAll('[role="tab"]')[next].focus();
        } else if (e.key === "ArrowLeft") {
          const prev = (idx - 1 + content.showcase.length) % content.showcase.length;
          renderShowcase(prev);
          tablist.querySelectorAll('[role="tab"]')[prev].focus();
        }
      });
      tablist.appendChild(btn);
    });

    vpDesktop?.addEventListener("click", () => {
      activeViewport = "desktop";
      renderShowcase(activeIndex);
    });
    vpMobile?.addEventListener("click", () => {
      if (!vpMobile.disabled) {
        activeViewport = "mobile";
        renderShowcase(activeIndex);
      }
    });

    requestAnimationFrame(() => renderShowcase(0, false));
    window.addEventListener("resize", () => {
      const activeTab = tablist.querySelector('[aria-selected="true"]');
      if (activeTab) moveIndicator(activeTab);
    });
  }

  // ── Lightbox <dialog> (with Safari light-dismiss fallback) ─────────────
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxTitle = document.getElementById("lightbox-title");
  const lightboxCaption = document.getElementById("lightbox-caption");
  const lightboxPrev = document.getElementById("lightbox-prev");
  const lightboxNext = document.getElementById("lightbox-next");
  let lightboxIndex = 0;

  function updateLightbox(idx) {
    lightboxIndex = (idx + content.showcase.length) % content.showcase.length;
    const item = content.showcase[lightboxIndex];
    const useMobile = activeViewport === "mobile" && Boolean(item.mobile);
    lightboxImg.src = useMobile ? item.mobile : item.desktop;
    lightboxImg.alt = useMobile ? item.mobileAlt : item.desktopAlt;
    lightboxTitle.textContent = `${item.title} (${useMobile ? "Mobile" : "Desktop"})`;
    lightboxCaption.textContent = item.caption;
  }

  showcaseBtn?.addEventListener("click", () => {
    updateLightbox(activeIndex);
    lightbox.showModal();
  });

  document.getElementById("hero-zoom-btn")?.addEventListener("click", () => {
    activeViewport = "desktop";
    updateLightbox(0);
    lightbox.showModal();
  });

  document.getElementById("lightbox-close")?.addEventListener("click", () => lightbox.close());
  lightboxPrev?.addEventListener("click", () => updateLightbox(lightboxIndex - 1));
  lightboxNext?.addEventListener("click", () => updateLightbox(lightboxIndex + 1));

  lightbox?.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") updateLightbox(lightboxIndex + 1);
    else if (e.key === "ArrowLeft") updateLightbox(lightboxIndex - 1);
  });

  // Fallback for browsers without <dialog closedby="any"> (e.g., Safari)
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && isOutside(e, dialog)) dialog.close();
      });
    });
  }

  // ── Mobile Drawer <dialog> ─────────────────────────────────────────────
  const drawer = document.getElementById("mobile-drawer");
  document.getElementById("menu-open")?.addEventListener("click", () => drawer?.showModal());
  document.getElementById("menu-close")?.addEventListener("click", () => drawer?.close());
  drawer?.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => drawer.close()));

  // ── Copy to Clipboard buttons ──────────────────────────────────────────
  document.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.getAttribute("data-copy-target");
      const target = document.getElementById(targetId);
      if (!target) return;
      const text = target.textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
        const orig = btn.textContent;
        btn.textContent = "Copied";
        btn.classList.add("copied");
        setTimeout(() => {
          btn.textContent = orig;
          btn.classList.remove("copied");
        }, 1600);
      } catch {
        btn.textContent = "Error";
        setTimeout(() => (btn.textContent = "Copy"), 1400);
      }
    });
  });

  // ── Fallback IntersectionObserver for scroll-driven reveals ────────────
  if (
    !CSS.supports("(animation-timeline: view()) and (animation-range: entry)") &&
    window.matchMedia("(prefers-reduced-motion: no-preference)").matches
  ) {
    const reveals = document.querySelectorAll(".reveal");
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    reveals.forEach((n) => {
      n.style.opacity = "0";
      n.style.transform = "translateY(14px)";
      obs.observe(n);
    });
  }
})();
