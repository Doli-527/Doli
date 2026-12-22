(() => {
  /* =========================================================
     1. Smooth Scroll-Driven 96-Frame Background Animation
     ========================================================= */
  const FRAME_COUNT = 96;
  const FRAME_DIR = "./frames";
  const FRAME_EXT = ".png";
  const CONCURRENCY = 6;
  const SMOOTHING_SPEED = 10;

  const canvas = document.getElementById("sequence-canvas");
  const ctx = canvas ? canvas.getContext("2d", { alpha: false }) : null;
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let prefersReducedMotion = reducedMotionQuery.matches;

  const frames = new Array(FRAME_COUNT).fill(null);
  const loaded = new Array(FRAME_COUNT).fill(false);

  let currentFrame = 0;
  let targetFrame = 0;
  let lastRenderedIndex = -1;
  let rafId = null;
  let lastTimestamp = 0;
  let viewWidth = 0;
  let viewHeight = 0;
  let dpr = 1;

  const supportsScrollTimeline =
    window.CSS &&
    typeof window.CSS.supports === "function" &&
    CSS.supports("animation-timeline: scroll()");

  function frameUrl(index) {
    return `${FRAME_DIR}/frame_${String(index + 1).padStart(4, "0")}${FRAME_EXT}`;
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewWidth = window.innerWidth;
    viewHeight = window.innerHeight;

    canvas.width = Math.max(1, Math.round(viewWidth * dpr));
    canvas.height = Math.max(1, Math.round(viewHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    lastRenderedIndex = -1;
    renderFrame(Math.round(currentFrame));
  }

  function drawCover(img) {
    const imgW = img.naturalWidth;
    const imgH = img.naturalHeight;
    if (!imgW || !imgH || !ctx) return;

    const imgRatio = imgW / imgH;
    const viewRatio = viewWidth / viewHeight;

    let drawW;
    let drawH;
    let offsetX;
    let offsetY;

    if (viewRatio > imgRatio) {
      drawW = viewWidth;
      drawH = viewWidth / imgRatio;
      offsetX = 0;
      offsetY = (viewHeight - drawH) * 0.22;
    } else {
      drawH = viewHeight;
      drawW = viewHeight * imgRatio;
      const focusX = viewWidth >= 900 ? 0.48 : 0.5;
      offsetX = (viewWidth - drawW) * focusX;
      offsetY = 0;
    }

    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  }

  function findNearestLoaded(index) {
    const clamped = Math.max(0, Math.min(FRAME_COUNT - 1, index));
    if (loaded[clamped]) return clamped;

    for (let offset = 1; offset < FRAME_COUNT; offset += 1) {
      const forward = clamped + offset;
      if (forward < FRAME_COUNT && loaded[forward]) return forward;
      const backward = clamped - offset;
      if (backward >= 0 && loaded[backward]) return backward;
    }
    return -1;
  }

  function renderFrame(index) {
    if (!ctx) return;
    const resolved = findNearestLoaded(index);
    if (resolved === -1 || resolved === lastRenderedIndex) return;
    drawCover(frames[resolved]);
    lastRenderedIndex = resolved;
  }

  function getScrollProgress() {
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    if (maxScroll <= 0) return 0;
    return Math.max(0, Math.min(1, window.scrollY / maxScroll));
  }

  function updateProgressBarFallback(progress) {
    if (!supportsScrollTimeline) {
      document.documentElement.style.setProperty("--scroll-progress", progress.toFixed(4));
    }
  }

  function updateTargetFromScroll() {
    const progress = getScrollProgress();
    updateProgressBarFallback(progress);

    if (prefersReducedMotion) {
      targetFrame = 0;
      currentFrame = 0;
      renderFrame(0);
      return;
    }
    targetFrame = progress * (FRAME_COUNT - 1);
    startLoop();
  }

  function tick(timestamp) {
    if (prefersReducedMotion) {
      rafId = null;
      lastTimestamp = 0;
      return;
    }

    const dt = lastTimestamp ? Math.min(0.05, (timestamp - lastTimestamp) / 1000) : 1 / 60;
    lastTimestamp = timestamp;

    const alpha = 1 - Math.exp(-SMOOTHING_SPEED * dt);
    currentFrame += (targetFrame - currentFrame) * alpha;

    if (Math.abs(targetFrame - currentFrame) < 0.01) {
      currentFrame = targetFrame;
      renderFrame(Math.round(currentFrame));
      rafId = null;
      lastTimestamp = 0;
      return;
    }

    renderFrame(Math.round(currentFrame));
    rafId = window.requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId !== null || prefersReducedMotion) return;
    rafId = window.requestAnimationFrame(tick);
  }

  function buildLoadOrder() {
    const order = [];
    const seen = new Set();
    const add = (idx) => {
      if (idx >= 0 && idx < FRAME_COUNT && !seen.has(idx)) {
        seen.add(idx);
        order.push(idx);
      }
    };

    add(0);
    add(FRAME_COUNT - 1);
    for (const step of [16, 8, 4, 2, 1]) {
      for (let i = 0; i < FRAME_COUNT; i += step) {
        add(i);
      }
    }
    return order;
  }

  function loadFrame(index) {
    if (loaded[index]) return Promise.resolve();

    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.src = frameUrl(index);

      const finish = () => {
        if (img.naturalWidth > 0) {
          frames[index] = img;
          loaded[index] = true;

          const desired = Math.round(currentFrame);
          const currentDist =
            lastRenderedIndex === -1 ? Infinity : Math.abs(lastRenderedIndex - desired);
          const nextDist = Math.abs(index - desired);

          if (nextDist < currentDist || (nextDist === 0 && lastRenderedIndex !== index)) {
            lastRenderedIndex = -1;
            renderFrame(desired);
          }
        }
        resolve();
      };

      if (typeof img.decode === "function") {
        img.decode().then(finish).catch(() => {
          if (img.complete && img.naturalWidth > 0) {
            finish();
          } else {
            img.addEventListener("load", finish, { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          }
        });
      } else {
        img.addEventListener("load", finish, { once: true });
        img.addEventListener("error", () => resolve(), { once: true });
      }
    });
  }

  async function preloadFrames() {
    if (!canvas || !ctx) return;
    const order = buildLoadOrder();
    const first = order.shift();
    if (first !== undefined) {
      await loadFrame(first);
    }
    if (prefersReducedMotion) return;

    let cursor = 0;
    const worker = async () => {
      while (cursor < order.length) {
        const idx = order[cursor];
        cursor += 1;
        await loadFrame(idx);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, order.length) }, worker));
  }

  if (canvas && ctx) {
    resizeCanvas();
    const initialProgress = getScrollProgress();
    updateProgressBarFallback(initialProgress);
    currentFrame = prefersReducedMotion ? 0 : initialProgress * (FRAME_COUNT - 1);
    targetFrame = currentFrame;

    window.addEventListener("scroll", updateTargetFromScroll, { passive: true });
    window.addEventListener(
      "resize",
      () => {
        resizeCanvas();
        updateTargetFromScroll();
      },
      { passive: true }
    );

    if (typeof reducedMotionQuery.addEventListener === "function") {
      reducedMotionQuery.addEventListener("change", (event) => {
        prefersReducedMotion = event.matches;
        if (prefersReducedMotion) {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
            lastTimestamp = 0;
          }
          currentFrame = 0;
          targetFrame = 0;
          lastRenderedIndex = -1;
          renderFrame(0);
        } else {
          preloadFrames();
          updateTargetFromScroll();
        }
      });
    }

    preloadFrames();
  }

  /* =========================================================
     2. Scroll Reveal Fallback (only when view() is unsupported)
     ========================================================= */
  const hasViewTimeline =
    window.CSS &&
    typeof window.CSS.supports === "function" &&
    CSS.supports("(animation-timeline: view()) and (animation-range: entry)");

  if (!hasViewTimeline && !prefersReducedMotion) {
    const revealItems = document.querySelectorAll(".reveal");
    revealItems.forEach((el) => el.classList.add("io-hidden"));

    const revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("io-visible");
            revealObserver.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    revealItems.forEach((el) => revealObserver.observe(el));
  }

  /* =========================================================
     3. Project Details Modal (light-dismiss + smooth exit)
     ========================================================= */
  const PROJECT_DATA = {
    yatralok: {
      cat: "Major Full-Stack Project",
      title: "YatraLok",
      subtitle: "Smart Tourist Safety Monitoring & Incident Response System",
      summary:
        "A smart tourist safety platform designed to improve tourist security through digital tourist identification, GPS-based location tracking, emergency SOS alerts, police response management and AI/ML-based risk assessment.",
      listHeading: "Key Features",
      highlights: [
        "Digital Tourist ID",
        "Emergency SOS Alert System",
        "GPS Location Tracking",
        "Police and Admin Dashboard",
        "AI/ML-Based Risk Assessment",
        "Incident Lifecycle Monitoring",
        "Emergency Response Management",
      ],
      tech: ["React", "React Native", "Python", "AI/ML", "Backend"],
      repo: "",
    },
    iris: {
      cat: "Machine Learning · Classification",
      title: "Iris Flower Classification",
      subtitle: "CodeAlpha Data Science Internship Project",
      summary:
        "A machine learning classification project that predicts Iris flower species using the Decision Tree algorithm based on sepal and petal measurements.",
      listHeading: "Implementation Details",
      highlights: [
        "Implemented Decision Tree Classification using Scikit-learn",
        "Dataset split: 120 training samples and 30 testing samples",
        "Recorded accuracy: 1.0 (100%) on this particular test split",
      ],
      tech: ["Python", "Scikit-learn", "Pandas", "NumPy"],
      repo: "https://github.com/Doli-527/CodeAlpha_Iris_Classification",
    },
    unemployment: {
      cat: "Data Analysis · Visualization",
      title: "Unemployment Analysis",
      subtitle: "CodeAlpha Data Science Internship Project",
      summary:
        "A data analysis project focused on exploring unemployment trends and visualizing patterns using Python.",
      listHeading: "What It Covers",
      highlights: [
        "Data loading, inspection, and preprocessing with Pandas and NumPy",
        "Exploratory analysis of unemployment trends and patterns",
        "Visualizations built with Matplotlib",
      ],
      tech: ["Python", "Pandas", "NumPy", "Matplotlib"],
      repo: "https://github.com/Doli-527/CodeAlpha_Unemployment_Analysis",
    },
    carprice: {
      cat: "Machine Learning · Regression",
      title: "Car Price Prediction",
      subtitle: "CodeAlpha Data Science Internship Project",
      summary:
        "A machine learning project that predicts car prices using relevant vehicle features and regression techniques.",
      listHeading: "What It Covers",
      highlights: [
        "Feature preparation and data handling with Pandas and NumPy",
        "Regression modeling implemented with Scikit-learn",
        "Predicting car prices from relevant vehicle attributes",
      ],
      tech: ["Python", "Pandas", "NumPy", "Scikit-learn"],
      repo: "https://github.com/Doli-527/CodeAlpha_Car_Price_Prediction",
    },
  };

  const dialog = document.getElementById("project-dialog");
  const dialogCloseBtn = document.getElementById("project-dialog-close");
  const dialogCat = document.getElementById("project-dialog-cat");
  const dialogTitle = document.getElementById("project-dialog-title");
  const dialogSubtitle = document.getElementById("project-dialog-subtitle");
  const dialogSummary = document.getElementById("project-dialog-summary");
  const dialogListHeading = document.getElementById("project-dialog-list-heading");
  const dialogHighlights = document.getElementById("project-dialog-highlights");
  const dialogTech = document.getElementById("project-dialog-tech");
  const dialogRepo = document.getElementById("project-dialog-repo");

  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition = getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay();
  }

  async function closeDialogSmoothly(el) {
    if (!el || !el.open) return;
    if (!supportsTopLayerExit()) {
      el.setAttribute("data-closing", "");
      const anims = el.getAnimations({ subtree: true });
      if (anims.length > 0) {
        await Promise.race([
          Promise.allSettled(anims.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (!el.hasAttribute("data-closing")) return;
      el.removeAttribute("data-closing");
    }
    el.close();
  }

  if (dialog) {
    document.querySelectorAll("[data-project-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const data = PROJECT_DATA[btn.dataset.projectId];
        if (!data) return;

        dialogCat.textContent = data.cat;
        dialogTitle.textContent = data.title;
        dialogSubtitle.textContent = data.subtitle;
        dialogSummary.textContent = data.summary;
        dialogListHeading.textContent = data.listHeading;

        dialogHighlights.innerHTML = "";
        data.highlights.forEach((item) => {
          const li = document.createElement("li");
          li.textContent = item;
          dialogHighlights.appendChild(li);
        });

        dialogTech.innerHTML = "";
        data.tech.forEach((item) => {
          const li = document.createElement("li");
          li.textContent = item;
          dialogTech.appendChild(li);
        });

        if (data.repo) {
          dialogRepo.href = data.repo;
          dialogRepo.hidden = false;
        } else {
          dialogRepo.hidden = true;
        }

        dialog.removeAttribute("data-closing");
        dialog.showModal();
      });
    });

    dialogCloseBtn?.addEventListener("click", () => closeDialogSmoothly(dialog));

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeDialogSmoothly(dialog);
    });

    // Fallback for browsers without native closedby="any"
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) {
          closeDialogSmoothly(dialog);
        }
      });
    }
  }

  /* =========================================================
     4. Copy Email Feedback & Dynamic Copyright Year
     ========================================================= */
  const copyBtn = document.querySelector(".copy-email-btn");
  const copyStatus = document.getElementById("copy-status");
  if (copyBtn && copyStatus) {
    let statusTimer = null;
    copyBtn.addEventListener("click", async () => {
      const email = copyBtn.dataset.email || "choudharydoli4@gmail.com";
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(email);
        } else {
          const temp = document.createElement("textarea");
          temp.value = email;
          temp.style.position = "fixed";
          temp.style.opacity = "0";
          document.body.appendChild(temp);
          temp.select();
          document.execCommand("copy");
          temp.remove();
        }
        copyStatus.textContent = "Email copied!";
      } catch {
        copyStatus.textContent = email;
      }
      window.clearTimeout(statusTimer);
      statusTimer = window.setTimeout(() => {
        copyStatus.textContent = "";
      }, 2400);
    });
  }

  const yearEl = document.getElementById("year");
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }
})();
