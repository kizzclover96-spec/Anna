// extension/popup.js
//
// Anna's "browser hands" for this page, plus the review step for
// anything consequential. Three kinds of functions live here:
//
//   - Page-injected functions (scanFormFieldsInPage,
//     applyAutoActionsInPage, applyConfirmedActionsInPage) — run
//     INSIDE the active tab via chrome.scripting.executeScript, on
//     demand, never as a persistent content script. Each one is
//     fully self-contained: no imports, no closures over anything
//     outside its own body, since it's serialized into the page.
//
//   - The popup's own click handlers, which scan the page, ask
//     background.js to plan a set of BrowserActions against the
//     scanned fields, then split those actions in two:
//       auto-applied:  fill, select        (plain text — no real
//                                            consequence to get wrong,
//                                            easy to just retype)
//       needs review:  check, choose, upload (changes something the
//                                              user would have to
//                                              notice and possibly
//                                              undo — always shown
//                                              for an explicit yes)

const fillButton = document.getElementById("fill-btn");
const statusEl = document.getElementById("status");
const optionsLink = document.getElementById("options-link");
const confirmSection = document.getElementById("confirm-section");
const confirmList = document.getElementById("confirm-list");
const applyConfirmedBtn = document.getElementById("apply-confirmed-btn");
const skipConfirmedBtn = document.getElementById("skip-confirmed-btn");
const incomingStatusEl = document.getElementById("incoming-status");
const checkFilesBtn = document.getElementById("check-files-btn");

// Set once per "Fill this page" click, used again if the user applies
// the reviewed items afterward.
let activeTabId = null;
let fieldsByMarkerId = new Map();
let pendingConfirmActions = [];
let authorizedFilesById = new Map();

optionsLink.addEventListener("click", (event) => {
  event.preventDefault();
  chrome.runtime.openOptionsPage();
});

fillButton.addEventListener("click", handleFillClick);
applyConfirmedBtn.addEventListener("click", handleApplyConfirmed);
skipConfirmedBtn.addEventListener("click", hideConfirmSection);
checkFilesBtn.addEventListener("click", handleCheckFiles);

renderIncomingStatus();

async function renderIncomingStatus() {
  const { annaLastCheck } = await chrome.storage.local.get("annaLastCheck");
  incomingStatusEl.textContent = describeLastCheck(annaLastCheck);
}

function describeLastCheck(status) {
  if (!status) return "Not checked yet.";

  const when = new Date(status.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  if (!status.ok) {
    if (status.reason === "not-configured") {
      return "Open the Anna web app and sign in to Connect Device — this fills in automatically once it's open.";
    }
    if (status.reason === "unauthorized") {
      return `Your session's gone stale (as of ${when}) — reopen the Anna web app to refresh it.`;
    }
    return `Couldn't check for files (as of ${when}).`;
  }

  if (status.downloaded > 0) {
    return `Landed ${status.downloaded} file${status.downloaded === 1 ? "" : "s"} as of ${when} — check your Downloads/Anna folder.`;
  }

  return `Checked at ${when} — nothing waiting.`;
}

async function handleCheckFiles() {
  checkFilesBtn.disabled = true;
  incomingStatusEl.textContent = "Checking…";

  const result = await chrome.runtime.sendMessage({ type: "ANNA_CHECK_FILES" });
  incomingStatusEl.textContent = describeLastCheck(result?.at ? result : { ...result, at: Date.now() });

  checkFilesBtn.disabled = false;
}

async function handleFillClick() {
  fillButton.disabled = true;
  hideConfirmSection();
  setStatus("Scanning the page…");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("No active tab.");
    activeTabId = tab.id;

    const [scanResult] = await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      func: scanFormFieldsInPage,
    });

    const fields = scanResult?.result ?? [];
    fieldsByMarkerId = new Map(fields.map((field) => [field.markerId, field]));

    if (fields.length === 0) {
      setStatus("I didn't find any form fields on this page.");
      return;
    }

    setStatus(`Found ${fields.length} field${fields.length === 1 ? "" : "s"} — asking Anna…`);

    const { annaAuthorizedFiles } = await chrome.storage.local.get("annaAuthorizedFiles");
    authorizedFilesById = new Map((annaAuthorizedFiles || []).map((file) => [file.id, file]));

    const response = await chrome.runtime.sendMessage({ type: "ANNA_PLAN_ACTIONS", fields });

    if (!response?.ok) {
      throw new Error(response?.error || "Something went wrong.");
    }

    const actions = response.actions || [];

    const autoActions = actions.filter((action) => action.type === "fill" || action.type === "select");
    const confirmActions = actions.filter((action) => action.type !== "fill" && action.type !== "select");

    let appliedCount = 0;

    if (autoActions.length > 0) {
      const [applyResult] = await chrome.scripting.executeScript({
        target: { tabId: activeTabId },
        func: applyAutoActionsInPage,
        args: [autoActions],
      });
      appliedCount = (applyResult?.result || []).filter((r) => r.applied).length;
    }

    pendingConfirmActions = confirmActions;

    if (confirmActions.length > 0) {
      renderConfirmSection(confirmActions);
    }

    if (appliedCount === 0 && confirmActions.length === 0) {
      setStatus("Anna couldn't match anything on this page to what you've told her — check Set up your info.");
      return;
    }

    setStatus(
      (appliedCount > 0 ? `Filled in ${appliedCount} field${appliedCount === 1 ? "" : "s"} automatically.` : "") +
        (confirmActions.length > 0
          ? `${appliedCount > 0 ? " " : ""}${confirmActions.length} item${confirmActions.length === 1 ? "" : "s"} below need your OK.`
          : "")
    );
  } catch (error) {
    setStatus(error?.message || "Something went wrong.");
  } finally {
    fillButton.disabled = false;
  }
}

function renderConfirmSection(confirmActions) {
  confirmList.innerHTML = "";

  confirmActions.forEach((action, index) => {
    const row = document.createElement("label");
    row.className = "confirm-row";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.actionIndex = String(index);
    // Consequential actions are opt-in — nothing here is pre-selected.

    const labelText = document.createElement("span");
    labelText.className = "confirm-label";
    labelText.innerHTML = describeActionForReview(action);

    row.appendChild(checkbox);
    row.appendChild(labelText);
    confirmList.appendChild(row);
  });

  confirmSection.hidden = false;
}

function hideConfirmSection() {
  confirmSection.hidden = true;
  confirmList.innerHTML = "";
}

function describeActionForReview(action) {
  const field = fieldsByMarkerId.get(action.field);
  const fieldLabel = field?.label || "this field";

  if (action.type === "check") {
    return `<strong>${action.checked ? "Check" : "Uncheck"}</strong> "${escapeHtml(fieldLabel)}"`;
  }

  if (action.type === "choose") {
    const option = field?.options?.find((opt) => opt.id === action.optionId);
    return `<strong>Choose "${escapeHtml(option?.label || action.optionId)}"</strong> for "${escapeHtml(fieldLabel)}"`;
  }

  if (action.type === "upload") {
    const file = authorizedFilesById.get(action.fileId);
    return `<strong>Upload "${escapeHtml(file?.name || "a file")}"</strong> to "${escapeHtml(fieldLabel)}"`;
  }

  return escapeHtml(JSON.stringify(action));
}

async function handleApplyConfirmed() {
  const checkedIndexes = Array.from(confirmList.querySelectorAll('input[type="checkbox"]:checked')).map((el) =>
    Number(el.dataset.actionIndex)
  );

  if (checkedIndexes.length === 0) {
    setStatus("Nothing selected to apply.");
    return;
  }

  applyConfirmedBtn.disabled = true;

  try {
    const selected = checkedIndexes.map((index) => pendingConfirmActions[index]);

    // Upload actions need their file's actual content resolved here —
    // chrome.storage isn't reachable from inside the page — before
    // being handed to the in-page apply function.
    const resolved = selected.map((action) => {
      if (action.type !== "upload") return action;

      const file = authorizedFilesById.get(action.fileId);
      if (!file?.content) return action;

      return { ...action, fileName: file.name, mimeType: file.mimeType, content: file.content };
    });

    await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      func: applyConfirmedActionsInPage,
      args: [resolved],
    });

    setStatus(`Applied ${resolved.length} reviewed item${resolved.length === 1 ? "" : "s"}.`);
    hideConfirmSection();
  } catch (error) {
    setStatus(error?.message || "Something went wrong applying those.");
  } finally {
    applyConfirmedBtn.disabled = false;
  }
}

function setStatus(text) {
  statusEl.textContent = text;
}

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = String(value ?? "");
  return div.innerHTML;
}

// ─────────────────────────────────────────────────────────────────
// Injected into the page — see the note at the top of this file.
// ─────────────────────────────────────────────────────────────────

function scanFormFieldsInPage() {
  let counter = 0;
  const nextMarkerId = () => `anna-field-${counter++}`;

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function labelFor(el) {
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label?.innerText?.trim()) return label.innerText.trim();
    }
    const wrappingLabel = el.closest("label");
    if (wrappingLabel?.innerText?.trim()) return wrappingLabel.innerText.trim();
    if (el.getAttribute("aria-label")) return el.getAttribute("aria-label");
    if (el.placeholder) return el.placeholder;
    if (el.name) return el.name;
    return "";
  }

  const fields = [];

  // Text-like inputs, textareas, and selects.
  const textLike = Array.from(document.querySelectorAll("input, textarea, select")).filter((el) => {
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (el.tagName !== "SELECT" && el.tagName !== "TEXTAREA" && ["hidden", "submit", "button", "reset", "checkbox", "radio", "file", "image"].includes(type)) {
      return false;
    }
    return isVisible(el);
  });

  for (const el of textLike) {
    const markerId = nextMarkerId();
    el.setAttribute("data-anna-field-id", markerId);

    fields.push({
      markerId,
      kind: el.tagName === "SELECT" ? "select" : "text",
      label: labelFor(el) || "Untitled field",
      options: el.tagName === "SELECT" ? Array.from(el.options).map((opt) => opt.textContent?.trim() || "") : undefined,
    });
  }

  // Checkboxes — each is its own field.
  const checkboxes = Array.from(document.querySelectorAll('input[type="checkbox"]')).filter(isVisible);
  for (const el of checkboxes) {
    const markerId = nextMarkerId();
    el.setAttribute("data-anna-field-id", markerId);

    fields.push({
      markerId,
      kind: "checkbox",
      label: labelFor(el) || "Checkbox",
      checked: el.checked,
    });
  }

  // Radios — grouped by `name` into one field with several options.
  const radios = Array.from(document.querySelectorAll('input[type="radio"]')).filter(isVisible);
  const groups = new Map();
  for (const el of radios) {
    const key = el.name || `ungrouped-${Math.random()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(el);
  }

  for (const group of groups.values()) {
    const markerId = nextMarkerId();
    const groupLabel =
      group[0].closest("fieldset")?.querySelector("legend")?.innerText?.trim() || "Choose one";

    const options = group.map((el, i) => {
      const optionId = `${markerId}-opt${i}`;
      el.setAttribute("data-anna-field-id", optionId);
      return { id: optionId, label: labelFor(el) || el.value || `Option ${i + 1}` };
    });

    fields.push({ markerId, kind: "radio", label: groupLabel, options });
  }

  // File inputs.
  const fileInputs = Array.from(document.querySelectorAll('input[type="file"]')).filter(isVisible);
  for (const el of fileInputs) {
    const markerId = nextMarkerId();
    el.setAttribute("data-anna-field-id", markerId);

    fields.push({
      markerId,
      kind: "file",
      label: labelFor(el) || "Upload file",
      accept: el.getAttribute("accept") || "",
    });
  }

  return fields;
}

function applyAutoActionsInPage(actions) {
  const results = [];

  for (const action of actions) {
    const el = document.querySelector(`[data-anna-field-id="${action.field}"]`);
    if (!el) {
      results.push({ field: action.field, applied: false });
      continue;
    }

    if (action.type === "fill" && typeof action.value === "string") {
      el.value = action.value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      results.push({ field: action.field, applied: true });
      continue;
    }

    if (action.type === "select" && typeof action.value === "string") {
      const option = Array.from(el.options || []).find(
        (opt) => opt.textContent?.trim().toLowerCase() === action.value.trim().toLowerCase()
      );

      if (option) {
        el.value = option.value;
        el.dispatchEvent(new Event("change", { bubbles: true }));
        results.push({ field: action.field, applied: true });
      } else {
        results.push({ field: action.field, applied: false });
      }
      continue;
    }

    results.push({ field: action.field, applied: false });
  }

  return results;
}

function applyConfirmedActionsInPage(actions) {
  for (const action of actions) {
    if (action.type === "check") {
      const el = document.querySelector(`[data-anna-field-id="${action.field}"]`);
      if (el) {
        el.checked = Boolean(action.checked);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      continue;
    }

    if (action.type === "choose") {
      const el = document.querySelector(`[data-anna-field-id="${action.optionId}"]`);
      if (el) {
        el.checked = true;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      continue;
    }

    if (action.type === "upload") {
      const el = document.querySelector(`[data-anna-field-id="${action.field}"]`);
      if (el && action.fileName && typeof action.content === "string") {
        const file = new File([action.content], action.fileName, {
          type: action.mimeType || "text/plain",
        });

        // File inputs are read-only, but the DataTransfer API is the
        // one legitimate, browser-sanctioned way script can still
        // populate one — this isn't a workaround or an exploit.
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);
        el.files = dataTransfer.files;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  }
}
