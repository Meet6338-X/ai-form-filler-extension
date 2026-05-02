"use strict";

const apiKeyInput = document.getElementById("apiKeyInput");
const btnToggleKey = document.getElementById("btnToggleKey");
const keySavedBadge = document.getElementById("keySavedBadge");
const modelSelect = document.getElementById("modelSelect");
const contextInput = document.getElementById("contextInput");
const charCount = document.getElementById("charCount");
const btnScan = document.getElementById("btnScan");
const btnGenerate = document.getElementById("btnGenerate");
const btnFill = document.getElementById("btnFill");
const btnDarkMode = document.getElementById("btnDarkMode");
const previewSection = document.getElementById("previewSection");
const previewList = document.getElementById("previewList");
const btnRegenAll = document.getElementById("btnRegenAll");
const statusBar = document.getElementById("statusBar");
const statusIcon = document.getElementById("statusIcon");
const statusText = document.getElementById("statusText");
const toast = document.getElementById("toast");
const loaderOverlay = document.getElementById("loaderOverlay");
const loaderText = document.getElementById("loaderText");
const { sendTabMessageWithFallback } = window.AIFormFillerBridge || {};
const { mergeGeneratedAnswers } = window.AIFormFillerDescriptors || {};
const {
  SYSTEM_PROMPT,
  buildGenerationPlan,
  mergePlannedAnswers,
} = window.AIFormFillerGenerationPlanner || {};
const { parseGenerationResponse } = window.AIFormFillerGenerationResponseParser || {};

if (
  typeof sendTabMessageWithFallback !== "function" ||
  typeof mergeGeneratedAnswers !== "function" ||
  typeof buildGenerationPlan !== "function" ||
  typeof mergePlannedAnswers !== "function" ||
  typeof parseGenerationResponse !== "function"
) {
  throw new Error("AI Form Filler helpers failed to load.");
}

let scannedFields = [];
let generatedAnswers = [];
let toastTimer;

chrome.storage.local.get(
  ["groqApiKey", "groqModel", "userContext", "darkMode"],
  (data) => {
    if (data.groqApiKey) {
      apiKeyInput.value = data.groqApiKey;
      keySavedBadge.classList.remove("hidden");
    }
    if (data.groqModel) {
      modelSelect.value = data.groqModel;
    }
    if (data.userContext) {
      contextInput.value = data.userContext;
      charCount.textContent = data.userContext.length;
    }
    if (data.darkMode === false) {
      document.body.classList.add("light");
    }
  }
);

apiKeyInput.addEventListener("input", () => {
  const key = apiKeyInput.value.trim();
  chrome.storage.local.set({ groqApiKey: key });
  keySavedBadge.classList.toggle("hidden", !key);
});

btnToggleKey.addEventListener("click", () => {
  apiKeyInput.type = apiKeyInput.type === "password" ? "text" : "password";
});

modelSelect.addEventListener("change", () => {
  chrome.storage.local.set({ groqModel: modelSelect.value });
});

contextInput.addEventListener("input", () => {
  const value = contextInput.value.slice(0, 2000);
  contextInput.value = value;
  charCount.textContent = value.length;
  chrome.storage.local.set({ userContext: value });
});

btnDarkMode.addEventListener("click", () => {
  const isLight = document.body.classList.toggle("light");
  chrome.storage.local.set({ darkMode: !isLight });
});

btnScan.addEventListener("click", async () => {
  setStatus("SCAN", "Scanning form...");

  try {
    const tab = await getActiveTab();
    const response = await sendTabMessageWithFallback(chrome, tab.id, {
      type: "AFF_SCAN_FORM",
    });
    const fields = response?.fields || [];

    if (fields.length === 0) {
      setStatus("WARN", "No form fields detected on this page.", "error");
      showToast("No form found on this page", "error");
      return;
    }

    scannedFields = fields;
    generatedAnswers = [];
    btnGenerate.disabled = false;
    btnFill.disabled = true;
    previewSection.classList.add("hidden");

    setStatus("OK", `Found ${fields.length} field${fields.length !== 1 ? "s" : ""}`, "success");
    showToast(`Found ${fields.length} form fields`);
  } catch (error) {
    setStatus("ERR", `Scan failed: ${error.message}`, "error");
    showToast(`Scan failed: ${error.message}`, "error");
    console.error(error);
  }
});

btnGenerate.addEventListener("click", () => generateAnswers());
btnRegenAll.addEventListener("click", () => generateAnswers());

btnFill.addEventListener("click", async () => {
  if (!generatedAnswers.length) {
    showToast("Generate answers first", "error");
    return;
  }

  showLoader("Filling form fields...");

  try {
    const tab = await getActiveTab();
    const response = await sendTabMessageWithFallback(chrome, tab.id, {
      type: "AFF_FILL_FORM",
      answers: generatedAnswers,
    });

    hideLoader();

    const filledCount = response?.filledCount ?? 0;
    const failedCount = Array.isArray(response?.results)
      ? response.results.filter((result) => result.status === "failed").length
      : 0;

    if (failedCount > 0) {
      setStatus(
        "WARN",
        `Filled ${filledCount} field${filledCount !== 1 ? "s" : ""}, ${failedCount} failed. Review before submitting.`,
        "error"
      );
      showToast(`${failedCount} field${failedCount !== 1 ? "s" : ""} could not be filled`, "error");
      return;
    }

    setStatus("DONE", `Filled ${filledCount} field${filledCount !== 1 ? "s" : ""}. Review before submitting.`, "success");
    showToast(`Filled ${filledCount} field${filledCount !== 1 ? "s" : ""}`);
  } catch (error) {
    hideLoader();
    setStatus("ERR", `Fill failed: ${error.message}`, "error");
    showToast(`Fill failed: ${error.message}`, "error");
    console.error(error);
  }
});

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error("No active tab found.");
  }
  if (!/^https?:/i.test(tab.url || "")) {
    throw new Error("Open a normal website tab before scanning.");
  }
  return tab;
}

async function generateAnswers(singleIndex = null) {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    showToast("Paste your Groq API key first", "error");
    return;
  }
  if (!scannedFields.length) {
    showToast("Scan a form first", "error");
    return;
  }

  const fieldsToGenerate = singleIndex !== null
    ? [scannedFields[singleIndex]]
    : scannedFields;

  showLoader("Generating answers with Groq AI...");

  try {
    const plan = buildGenerationPlan({
      fields: fieldsToGenerate,
      context: contextInput.value.trim(),
    });
    const batchResults = [];

    for (let index = 0; index < plan.batches.length; index += 1) {
      const batch = plan.batches[index];
      showLoader(
        plan.batches.length > 1
          ? `Generating answers with Groq AI... (${index + 1}/${plan.batches.length})`
          : "Generating answers with Groq AI..."
      );

      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelSelect.value,
          max_tokens: batch.maxTokens,
          temperature: 0.3,
          messages: [
            {
              role: "system",
              content: SYSTEM_PROMPT,
            },
            {
              role: "user",
              content: batch.userPrompt,
            },
          ],
        }),
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({}));
        throw new Error(errorBody?.error?.message || `HTTP ${response.status}`);
      }

      const data = await response.json();
      const rawContent = data.choices?.[0]?.message?.content || "[]";
      const parsed = parseGenerationResponse(rawContent, batch.items);
      batchResults.push({ batch, answers: parsed });
    }
    const mergedBatchAnswers = mergePlannedAnswers(fieldsToGenerate, batchResults);

    if (singleIndex !== null) {
      generatedAnswers = mergeGeneratedAnswers(
        scannedFields,
        scannedFields.map((field, index) => {
          if (index !== singleIndex) {
            return generatedAnswers[index];
          }
          return {
            question: field.question,
            type: field.type,
            answer: mergedBatchAnswers[0]?.answer,
          };
        })
      );
    } else {
      generatedAnswers = mergeGeneratedAnswers(scannedFields, mergedBatchAnswers);
    }

    renderPreview();
    btnFill.disabled = generatedAnswers.length === 0;
    hideLoader();
    setStatus("AI", "Answers ready. Review and edit below.", "success");
    showToast("Answers generated");
  } catch (error) {
    hideLoader();
    setStatus("ERR", `API error: ${error.message}`, "error");
    showToast(`Error: ${error.message}`, "error");
    console.error(error);
  }
}

function renderPreview() {
  previewList.innerHTML = "";

  generatedAnswers.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = "preview-card";
    card.style.animationDelay = `${index * 40}ms`;

    const answerText = Array.isArray(item.answer)
      ? item.answer.join(", ")
      : (item.answer || "");

    card.innerHTML = `
      <div class="preview-q">
        <span>${truncate(item.question, 55)}</span>
        <span class="type-pill">${item.type || "text"}</span>
      </div>
      <input class="preview-a" type="text" value="${escHtml(answerText)}" data-idx="${index}" />
      <div class="preview-card-footer">
        <button class="regen-one-btn" data-idx="${index}">Regen</button>
      </div>
    `;

    card.querySelector(".preview-a").addEventListener("input", (event) => {
      const itemIndex = Number.parseInt(event.target.dataset.idx, 10);
      if (generatedAnswers[itemIndex].type === "checkbox") {
        generatedAnswers[itemIndex].answer = event.target.value
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean);
      } else {
        generatedAnswers[itemIndex].answer = event.target.value;
      }
    });

    card.querySelector(".regen-one-btn").addEventListener("click", async (event) => {
      const itemIndex = Number.parseInt(event.target.dataset.idx, 10);
      await generateAnswers(itemIndex);
    });

    previewList.appendChild(card);
  });

  previewSection.classList.remove("hidden");
}

function setStatus(icon, text, type = "") {
  statusBar.className = `status-bar ${type}`;
  statusIcon.textContent = icon;
  statusText.textContent = text;
  statusBar.classList.remove("hidden");
}

function showToast(message, type = "") {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.className = `toast ${type}`;
  toastTimer = window.setTimeout(() => {
    toast.className = "toast hidden";
  }, 3200);
}

function showLoader(message = "Processing...") {
  loaderText.textContent = message;
  loaderOverlay.classList.remove("hidden");
}

function hideLoader() {
  loaderOverlay.classList.add("hidden");
}

function truncate(value, maxLength) {
  return value && value.length > maxLength
    ? `${value.slice(0, maxLength)}...`
    : (value || "");
}

function escHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
