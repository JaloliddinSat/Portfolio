const MAX_FILE_SIZE = 10 * 1024 * 1024;

const loadingView = document.querySelector("#loading-view");
const loginView = document.querySelector("#login-view");
const uploadView = document.querySelector("#upload-view");
const loginForm = document.querySelector("#login-form");
const loginStatus = document.querySelector("#login-status");
const uploadForm = document.querySelector("#upload-form");
const uploadStatus = document.querySelector("#upload-status");
const fileInput = document.querySelector("#resume-file");
const dropZone = document.querySelector("#drop-zone");
const fileRow = document.querySelector("#file-row");
const fileName = document.querySelector("#file-name");
const fileSize = document.querySelector("#file-size");
const previewUploadButton = document.querySelector("#preview-upload-button");
const uploadButton = document.querySelector("#upload-button");
const progress = document.querySelector("#progress");
const progressBar = document.querySelector("#progress-bar");
const currentFile = document.querySelector("#current-file");
const currentFileDate = document.querySelector("#current-file-date");
const currentFileLabel = document.querySelector("#current-file-label");
const currentFileTitle = document.querySelector("#current-file-title");
const viewResumeButton = document.querySelector("#view-resume-button");
let selectedFile = null;
let selectedFilePreviewUrl = null;

const setStatus = (element, message = "", state = "") => {
  element.textContent = message;
  element.dataset.state = state;
};

// A dot on a sidebar tab while that section has unsaved edits.
const markDirty = (tab, dirty) =>
  document.querySelector(`.dashboard-tab[data-tab="${tab}"]`)?.toggleAttribute?.("data-dirty", dirty);

const showView = (view) => {
  [loadingView, loginView, uploadView].forEach((element) => {
    element.hidden = element !== view;
  });
};

const formatDate = (value) => {
  if (!value) return "";
  return `Updated ${new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value))}`;
};

const updatePublishedFile = (resume, justUploaded = false) => {
  currentFile.hidden = false;
  currentFileLabel.textContent = justUploaded ? "Uploaded résumé" : "Current résumé";
  currentFileTitle.textContent = justUploaded
    ? "Your new PDF is published and ready to review."
    : "Review the PDF currently shown on your portfolio.";
  currentFileDate.textContent = resume ? formatDate(resume.uploadedAt) : "";
  viewResumeButton.textContent = justUploaded ? "View uploaded résumé" : "View current résumé";
  viewResumeButton.href = `/resume/resume.pdf?v=${Date.now()}`;
};

const request = async (path, options = {}) => {
  const response = await fetch(`/api/admin/${path}`, {
    credentials: "same-origin",
    ...options,
  });
  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(result.error || "Something went wrong. Please try again.");
    error.status = response.status;
    throw error;
  }

  return result;
};

const featureToggle = document.querySelector("#ascii-feature-toggle");
const featureDetail = document.querySelector("#ascii-feature-detail");
const settingsStatus = document.querySelector("#settings-status");
let publishedAsciiEnabled = false;
const grainToggle = document.querySelector("#grain-motion-toggle");
const grainDetail = document.querySelector("#grain-motion-detail");
let publishedGrainMotion = false;
const birdseyeToggle = document.querySelector("#birdseye-experience-toggle");
const birdseyeDetail = document.querySelector("#birdseye-experience-detail");
let publishedBirdseye = false;
const tuningForm = document.querySelector("#ascii-settings-form");
const tuningFields = document.querySelector("#ascii-tuning-fields");
const tuningStatus = document.querySelector("#ascii-tuning-status");
const cameraForm = document.querySelector("#camera-settings-form");
const cameraFields = document.querySelector("#camera-settings-fields");
const cameraDuration = document.querySelector("#hero-camera-duration");
const cameraOutput = document.querySelector("#hero-camera-duration-output");
const revealDuration = document.querySelector("#hero-reveal-duration");
const revealOutput = document.querySelector("#hero-reveal-duration-output");
const cameraStatus = document.querySelector("#camera-settings-status");
let cameraDraftDirty = false;
const updateCameraOutput = () => {
  const seconds = Number(cameraDuration.value);
  cameraOutput.textContent = `${seconds.toFixed(1)} seconds`;
  revealOutput.textContent = `${Number(revealDuration.value).toFixed(1)} seconds`;
};
const renderCameraSettings = (settings) => {
  if (!cameraDraftDirty) {
    cameraDuration.value = settings.heroCameraDuration ?? 3.2;
    revealDuration.value = settings.heroRevealDuration ?? 3;
  }
  updateCameraOutput();
};
[cameraDuration, revealDuration].forEach(input => input.addEventListener("input", () => {
  cameraDraftDirty = true;
  markDirty("hero", true);
  updateCameraOutput();
  setStatus(cameraStatus, "Unsaved changes.");
}));
cameraForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!cameraForm.reportValidity()) return;
  cameraFields.disabled = true;
  setStatus(cameraStatus, "Saving…");
  try {
    const saved = await request("settings", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ heroCameraDuration: Number(cameraDuration.value), heroRevealDuration: Number(revealDuration.value) }),
    });
    cameraDraftDirty = false;
    markDirty("hero", false);
    renderCameraSettings(saved);
    document.querySelector("#camera-preview-link").href = `/?cameraPreview=${Date.now()}`;
    setStatus(cameraStatus, "Saved. Open the preview to replay the movement.", "success");
  } catch (error) {
    setStatus(cameraStatus, error.message, "error");
    if (error.status === 401) {
      showView(loginView);
      setStatus(loginStatus, "Your session expired. Please sign in again.", "error");
    }
  } finally { cameraFields.disabled = false; }
});
const tuningInputs = {
  asciiThrowCooldown: document.querySelector("#ascii-throw-cooldown"),
  asciiLightCursorStrength: document.querySelector("#ascii-light-cursor-strength"),
  asciiLightCursorRadius: document.querySelector("#ascii-light-cursor-radius"),
  asciiLightCursorFalloff: document.querySelector("#ascii-light-cursor-falloff"),
  asciiLightMaxVelocity: document.querySelector("#ascii-light-max-velocity"),
  asciiGravityDimmingEnabled: document.querySelector("#ascii-gravity-dimming-enabled"),
  asciiGravityDimmingMultiplier: document.querySelector("#ascii-gravity-dimming-multiplier"),
  gridContentGlowMultiplier: document.querySelector("#grid-content-glow-multiplier"),
  asciiCursorIdleTimeout: document.querySelector("#ascii-cursor-idle-timeout"),
  asciiCursorReleaseDistance: document.querySelector("#ascii-cursor-release-distance"),
  asciiCursorCooldown: document.querySelector("#ascii-cursor-cooldown"),
  asciiCursorEscapeNudge: document.querySelector("#ascii-cursor-escape-nudge"),
  asciiCursorStrength: document.querySelector("#ascii-cursor-strength"),
  asciiCursorRadius: document.querySelector("#ascii-cursor-radius"),
  asciiCursorFalloff: document.querySelector("#ascii-cursor-falloff"),
  asciiMaxVelocity: document.querySelector("#ascii-max-velocity"),
  asciiRotationMultiplier: document.querySelector("#ascii-rotation-multiplier"),
  asciiScaleMultiplier: document.querySelector("#ascii-scale-multiplier"),
  asciiSpawnWidth: document.querySelector("#ascii-spawn-width"),
  asciiParticleLimit: document.querySelector("#ascii-particle-limit"),
};
const updateSpawnPreview = () => {
  const width = tuningInputs.asciiSpawnWidth.value;
  document.querySelector("#ascii-spawn-output").textContent = `${width}%`;
  document.querySelector("#ascii-spawn-preview").style.setProperty("--spawn-width", `${width}%`);
};

const renderSiteSettings = (settings, preserveDraft = false) => {
  renderCameraSettings(settings);
  publishedAsciiEnabled = settings.asciiEnabled === true;
  featureToggle.checked = publishedAsciiEnabled;
  publishedGrainMotion = settings.grainMotionEnabled === true;
  grainToggle.checked = publishedGrainMotion;
  grainDetail.textContent = publishedGrainMotion
    ? "The grain shimmers. It still holds still for reduced motion and data saver."
    : "The grain stays still. Same colour and strength, no shimmer.";
  publishedBirdseye = settings.birdseyeExperienceEnabled === true;
  birdseyeToggle.checked = publishedBirdseye;
  birdseyeDetail.textContent = publishedBirdseye
    ? "Computer Vision Engineer, Jan to Apr 2027, is listed under Experience."
    : "Hidden. The role is left out of the page until the contract is signed.";
  if (!preserveDraft) {
    for (const [key, input] of Object.entries(tuningInputs)) {
      if (key === 'asciiGravityDimmingEnabled') input.checked = settings[key];
      else input.value = settings[key];
    }
    updateSpawnPreview();
  }
  featureDetail.textContent = publishedAsciiEnabled
    ? "Available on desktop. Controlled here in admin; no public ASCII switch."
    : "Hidden site-wide. Visitors receive no effect, control, or effect assets.";
};

const loadSiteSettings = async () => {
  featureToggle.disabled = true;
  grainToggle.disabled = true;
  birdseyeToggle.disabled = true;
  tuningFields.disabled = true;
  cameraFields.disabled = true;
  setStatus(settingsStatus);
  try {
    renderSiteSettings(await request("settings"));
    featureToggle.disabled = false;
    grainToggle.disabled = false;
    birdseyeToggle.disabled = false;
    tuningFields.disabled = false;
    cameraFields.disabled = false;
  } catch (error) {
    featureDetail.textContent = "Setting unavailable.";
    grainDetail.textContent = "Setting unavailable.";
    birdseyeDetail.textContent = "Setting unavailable.";
    setStatus(settingsStatus, error.message, "error");
    setStatus(cameraStatus, error.message, "error");
  }
};

featureToggle.addEventListener("change", async () => {
  const desired = featureToggle.checked;
  featureToggle.disabled = true;
  tuningFields.disabled = true;
  setStatus(settingsStatus, "Saving…");
  try {
    renderSiteSettings(await request("settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ asciiEnabled: desired }),
    }), true);
    setStatus(settingsStatus, desired ? "Enabled for new page loads." : "Disabled for new page loads.", "success");
  } catch (error) {
    featureToggle.checked = publishedAsciiEnabled;
    setStatus(settingsStatus, error.message, "error");
    if (error.status === 401) {
      showView(loginView);
      setStatus(loginStatus, "Your session expired. Please sign in again.", "error");
    }
  } finally {
    featureToggle.disabled = false;
    tuningFields.disabled = false;
  }
});

grainToggle.addEventListener("change", async () => {
  const desired = grainToggle.checked;
  grainToggle.disabled = true;
  setStatus(settingsStatus, "Saving…");
  try {
    renderSiteSettings(await request("settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grainMotionEnabled: desired }),
    }), true);
    setStatus(settingsStatus, desired ? "Grain moves on new page loads." : "Grain holds still on new page loads.", "success");
  } catch (error) {
    grainToggle.checked = publishedGrainMotion;
    setStatus(settingsStatus, error.message, "error");
    if (error.status === 401) {
      showView(loginView);
      setStatus(loginStatus, "Your session expired. Please sign in again.", "error");
    }
  } finally {
    grainToggle.disabled = false;
  }
});

birdseyeToggle.addEventListener("change", async () => {
  const desired = birdseyeToggle.checked;
  birdseyeToggle.disabled = true;
  setStatus(settingsStatus, "Saving…");
  try {
    renderSiteSettings(await request("settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ birdseyeExperienceEnabled: desired }),
    }), true);
    setStatus(settingsStatus, desired ? "Birdseye is shown on new page loads." : "Birdseye is hidden on new page loads.", "success");
  } catch (error) {
    birdseyeToggle.checked = publishedBirdseye;
    setStatus(settingsStatus, error.message, "error");
    if (error.status === 401) {
      showView(loginView);
      setStatus(loginStatus, "Your session expired. Please sign in again.", "error");
    }
  } finally {
    birdseyeToggle.disabled = false;
  }
});

tuningForm.addEventListener("input", () => {
  updateSpawnPreview();
  markDirty("animation", true);
  setStatus(tuningStatus, "Unsaved changes.");
});
tuningForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!tuningForm.reportValidity()) return;
  const settings = Object.fromEntries(Object.entries(tuningInputs).map(([key, input]) => [key, key === 'asciiGravityDimmingEnabled' ? input.checked : Number(input.value)]));
  tuningFields.disabled = featureToggle.disabled = true;
  setStatus(tuningStatus, "Saving…");
  try {
    renderSiteSettings(await request("settings", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
    }));
    markDirty("animation", false);
    setStatus(tuningStatus, "Saved. Reload the portfolio or debug preview to see the changes.", "success");
  } catch (error) {
    setStatus(tuningStatus, error.message, "error");
    if (error.status === 401) {
      showView(loginView);
      setStatus(loginStatus, "Your session expired. Please sign in again.", "error");
    }
  } finally {
    tuningFields.disabled = featureToggle.disabled = false;
  }
});

const clearSelectedFile = ({ clearStatus = true } = {}) => {
  if (selectedFilePreviewUrl) URL.revokeObjectURL(selectedFilePreviewUrl);
  selectedFilePreviewUrl = null;
  selectedFile = null;
  fileInput.value = "";
  fileRow.hidden = true;
  uploadButton.disabled = true;
  previewUploadButton.removeAttribute("href");
  if (clearStatus) setStatus(uploadStatus);
};

const selectFile = (file) => {
  if (!file) return;

  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    clearSelectedFile();
    setStatus(uploadStatus, "Please choose a PDF file.", "error");
    return;
  }

  if (file.size > MAX_FILE_SIZE) {
    clearSelectedFile();
    setStatus(uploadStatus, "The PDF must be 10 MB or smaller.", "error");
    return;
  }

  if (selectedFilePreviewUrl) URL.revokeObjectURL(selectedFilePreviewUrl);
  selectedFile = file;
  selectedFilePreviewUrl = URL.createObjectURL(file);
  previewUploadButton.href = selectedFilePreviewUrl;
  fileName.textContent = file.name;
  fileSize.textContent = `${(file.size / 1024 / 1024).toFixed(2)} MB`;
  fileRow.hidden = false;
  uploadButton.disabled = false;
  setStatus(uploadStatus);
};

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = loginForm.querySelector("button[type='submit']");
  submitButton.disabled = true;
  setStatus(loginStatus, "Signing in…");

  try {
    const formData = new FormData(loginForm);
    const result = await request("login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: formData.get("email"),
        password: formData.get("password"),
      }),
    });
    updatePublishedFile(result.resume);
    loginForm.reset();
    showView(uploadView);
    loadSiteSettings();
  } catch (error) {
    setStatus(loginStatus, error.message, "error");
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await request("logout", { method: "POST" });
  } finally {
    clearSelectedFile();
    showView(loginView);
    document.querySelector("#password").focus();
  }
});

fileInput.addEventListener("change", () => selectFile(fileInput.files[0]));
document.querySelector("#clear-file").addEventListener("click", clearSelectedFile);

["dragenter", "dragover"].forEach((eventName) => {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("is-dragging");
  });
});

["dragleave", "drop"].forEach((eventName) => {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("is-dragging");
  });
});

dropZone.addEventListener("drop", (event) => selectFile(event.dataTransfer.files[0]));

uploadForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!selectedFile) return;

  uploadButton.disabled = true;
  progress.hidden = false;
  progressBar.style.width = "0%";
  setStatus(uploadStatus, "Uploading…");

  const xhr = new XMLHttpRequest();
  xhr.open("POST", "/api/admin/resume");
  xhr.setRequestHeader("Content-Type", "application/pdf");
  xhr.setRequestHeader("X-File-Name", encodeURIComponent(selectedFile.name));
  xhr.upload.addEventListener("progress", (progressEvent) => {
    if (progressEvent.lengthComputable) {
      progressBar.style.width = `${Math.round((progressEvent.loaded / progressEvent.total) * 100)}%`;
    }
  });
  xhr.addEventListener("load", () => {
    const result = (() => {
      try { return JSON.parse(xhr.responseText); } catch (_) { return {}; }
    })();

    progressBar.style.width = xhr.status >= 200 && xhr.status < 300 ? "100%" : "0%";
    if (xhr.status >= 200 && xhr.status < 300) {
      setStatus(uploadStatus, "Your résumé is now live.", "success");
      updatePublishedFile(result.resume, true);
      clearSelectedFile({ clearStatus: false });
    } else if (xhr.status === 401) {
      showView(loginView);
      setStatus(loginStatus, "Your session expired. Please sign in again.", "error");
    } else {
      setStatus(uploadStatus, result.error || "The upload failed. Please try again.", "error");
    }
    uploadButton.disabled = !selectedFile;
    window.setTimeout(() => { progress.hidden = true; }, 500);
  });
  xhr.addEventListener("error", () => {
    setStatus(uploadStatus, "The upload failed. Check your connection and try again.", "error");
    uploadButton.disabled = false;
    progress.hidden = true;
  });
  xhr.send(selectedFile);
});

request("session")
  .then((result) => {
    updatePublishedFile(result.resume);
    showView(uploadView);
    loadSiteSettings();
  })
  .catch(() => showView(loginView));

// Sidebar tabs: one section on screen at a time, remembered in the URL hash.
const dashboardTabs = [...(document.querySelectorAll?.(".dashboard-tab") ?? [])];
if (dashboardTabs.length) {
  // On phones the tabs and jump chips are sideways-scrolling strips: keep the active one visible.
  const revealInStrip = (item) => {
    const strip = item.parentElement;
    if (strip.scrollWidth <= strip.clientWidth) return;
    if (item.offsetLeft < strip.scrollLeft || item.offsetLeft + item.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: item.offsetLeft - 8 });
    }
  };
  const showTab = (name, { focus = false, remember = false } = {}) => {
    const active = dashboardTabs.find((tab) => tab.dataset.tab === name) ?? dashboardTabs[0];
    for (const tab of dashboardTabs) {
      const selected = tab === active;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
    }
    revealInStrip(active);
    if (focus) active.focus();
    if (remember) history.replaceState(null, "", `#${active.dataset.tab}`);
  };

  dashboardTabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      showTab(tab.dataset.tab, { remember: true });
      if (uploadView.getBoundingClientRect().top < 0) window.scrollTo({ top: 0 });
    });
    tab.addEventListener("keydown", (event) => {
      const last = dashboardTabs.length - 1;
      const next = {
        ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: last,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      showTab(dashboardTabs[(next + last + 1) % (last + 1)].dataset.tab, { focus: true, remember: true });
    });
  });

  document.querySelectorAll("[data-goto-tab]").forEach((link) => {
    link.addEventListener("click", () => showTab(link.dataset.gotoTab, { focus: true, remember: true }));
  });

  const jumpButtons = [...document.querySelectorAll("[data-jump]")];
  jumpButtons.forEach((button) => {
    button.addEventListener("click", () => {
      document.getElementById(button.dataset.jump)?.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
    });
  });
  // Highlight the group currently under the pinned jump bar.
  const highlightGroup = () => {
    const bar = document.querySelector(".panel-jump");
    if (!bar || bar.closest("[hidden]")) return;
    const line = bar.getBoundingClientRect().bottom + 24;
    let current = jumpButtons[0];
    for (const button of jumpButtons) {
      if (document.getElementById(button.dataset.jump)?.getBoundingClientRect().top <= line) current = button;
    }
    // The last group can't scroll up to the line; at the bottom of the page it is the one in view.
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (atBottom) current = jumpButtons[jumpButtons.length - 1];
    if (current?.getAttribute("aria-current") === "true") return;
    jumpButtons.forEach((button) => button.setAttribute("aria-current", String(button === current)));
    if (current) revealInStrip(current);
  };
  window.addEventListener("scroll", highlightGroup, { passive: true });
  dashboardTabs.forEach((tab) => tab.addEventListener("click", highlightGroup));

  window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
  showTab(location.hash.slice(1));
}

// Unsaved slider or animation edits survive a tab switch, but not a reload.
window.addEventListener?.("beforeunload", (event) => {
  if (document.querySelector?.(".dashboard-tab[data-dirty]")) event.preventDefault();
});
