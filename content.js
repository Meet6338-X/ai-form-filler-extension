"use strict";

(function initAIFormFillerContentScript() {
  if (window.__aff_contentScriptReady) {
    return;
  }
  window.__aff_contentScriptReady = true;

  const { applyTextEntry, isTextEditableElement } = window.AIFormFillerDom || {};
  const {
    clean,
    normalize,
    resolveChoiceAnswer,
  } = window.AIFormFillerDescriptors || {};

  if (
    typeof applyTextEntry !== "function" ||
    typeof isTextEditableElement !== "function" ||
    typeof clean !== "function" ||
    typeof normalize !== "function" ||
    typeof resolveChoiceAnswer !== "function"
  ) {
    throw new Error("AI Form Filler content helpers failed to load.");
  }

  const runtime = {
    registry: new Map(),
    descriptors: [],
    scanToken: 0,
    counter: 0,
  };

  function resetRuntime() {
    runtime.registry.clear();
    runtime.descriptors = [];
    runtime.counter = 0;
    runtime.scanToken += 1;
  }

  function nextFieldId(adapter) {
    runtime.counter += 1;
    return `${adapter}-field-${runtime.scanToken}-${runtime.counter}`;
  }

  function nextOptionId(fieldId, index) {
    return `${fieldId}-option-${index + 1}`;
  }

  function getInnerText(node) {
    return clean(node?.innerText || node?.textContent || "");
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;

    const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (style && (style.display === "none" || style.visibility === "hidden")) {
      return false;
    }

    const rect = typeof el.getBoundingClientRect === "function"
      ? el.getBoundingClientRect()
      : { width: 1, height: 1 };

    return rect.width > 0 && rect.height > 0;
  }

  function escapeSelector(value) {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      return CSS.escape(value);
    }
    return value;
  }

  function getAriaLabelledText(el) {
    const labelledBy = clean(el?.getAttribute?.("aria-labelledby"));
    if (!labelledBy) return "";
    return labelledBy
      .split(/\s+/)
      .map((id) => getInnerText(document.getElementById(id)))
      .filter(Boolean)
      .join(" ");
  }

  function findExplicitLabel(el) {
    if (!el?.id) return null;
    return document.querySelector(`label[for="${escapeSelector(el.id)}"]`);
  }

  function getLabel(el) {
    if (!el) return "";

    const explicitLabel = findExplicitLabel(el);
    if (explicitLabel) return getInnerText(explicitLabel);

    const wrappingLabel = el.closest("label");
    if (wrappingLabel) {
      const clone = wrappingLabel.cloneNode(true);
      clone.querySelectorAll("input, textarea, select").forEach((node) => node.remove());
      const labelText = getInnerText(clone);
      if (labelText) return labelText;
    }

    let sibling = el.previousElementSibling;
    while (sibling) {
      if (sibling.tagName === "LABEL") {
        return getInnerText(sibling);
      }
      sibling = sibling.previousElementSibling;
    }

    const ariaLabel = clean(el.getAttribute?.("aria-label"));
    if (ariaLabel) return ariaLabel;

    const labelledText = getAriaLabelledText(el);
    if (labelledText) return labelledText;

    return clean(el.placeholder || el.name || el.id || "");
  }

  function getQuestion(el) {
    if (!el) return "";

    const directLabel = getLabel(el);
    if (directLabel) return directLabel;

    let parent = el.parentElement;
    for (let depth = 0; depth < 6 && parent; depth += 1) {
      const heading = parent.querySelector("legend, h1, h2, h3, h4, strong, b, p");
      const headingText = getInnerText(heading);
      if (headingText.length > 2) {
        return headingText;
      }
      parent = parent.parentElement;
    }

    return clean(el.name || el.id || "Unknown field");
  }

  function similarity(left, right) {
    if (!left || !right) return 0;

    const a = normalize(left);
    const b = normalize(right);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.includes(b) || b.includes(a)) return 0.85;

    const wordsA = new Set(clean(left).toLowerCase().split(/\s+/).filter(Boolean));
    const wordsB = new Set(clean(right).toLowerCase().split(/\s+/).filter(Boolean));
    const overlap = [...wordsA].filter((word) => wordsB.has(word)).length;
    return (2 * overlap) / (wordsA.size + wordsB.size || 1);
  }

  function highlight(el) {
    if (!el) return;
    el.style.transition = "background 0.3s ease, box-shadow 0.3s ease";
    el.style.background = "rgba(124, 106, 255, 0.12)";
    el.style.boxShadow = "0 0 0 2px rgba(124, 106, 255, 0.35)";
    window.setTimeout(() => {
      el.style.background = "";
      el.style.boxShadow = "";
    }, 1800);
  }

  function findClickTarget(el) {
    return (
      el.closest("label") ||
      findExplicitLabel(el) ||
      el
    );
  }

  function fillTextControl(el, value) {
    const applied = applyTextEntry(el, value || "", window);
    if (applied) {
      highlight(el);
    }
    return applied;
  }

  function activateChoice(target, inputEl) {
    const clickable = target || inputEl;
    if (!clickable) return false;

    if (inputEl && "checked" in inputEl && !inputEl.checked) {
      inputEl.checked = true;
    }

    clickable.click();
    if (inputEl) {
      inputEl.dispatchEvent(new Event("input", { bubbles: true }));
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
      highlight(findClickTarget(inputEl));
    } else {
      clickable.dispatchEvent(new Event("input", { bubbles: true }));
      clickable.dispatchEvent(new Event("change", { bubbles: true }));
      highlight(clickable);
    }
    return true;
  }

  function createDescriptor(adapter, question, type, extra = {}) {
    return {
      id: nextFieldId(adapter),
      adapter,
      question: clean(question) || "Unknown field",
      type,
      ...extra,
    };
  }

  function registerTextField(adapter, question, type, element) {
    const descriptor = createDescriptor(adapter, question, type);
    runtime.registry.set(descriptor.id, {
      kind: "text",
      adapter,
      element,
    });
    runtime.descriptors.push(descriptor);
    return descriptor;
  }

  function registerSelectField(adapter, question, element) {
    const descriptor = createDescriptor(adapter, question, "select");
    const optionValueById = new Map();
    descriptor.options = [...element.options]
      .map((option, index) => {
        const optionDescriptor = {
          id: nextOptionId(descriptor.id, index),
          label: clean(option.text || option.label || option.value),
          value: clean(option.value || option.text || option.label),
        };
        optionValueById.set(optionDescriptor.id, option.value);
        return optionDescriptor;
      })
      .filter((option) => option.label || option.value);

    runtime.registry.set(descriptor.id, {
      kind: "select",
      adapter,
      element,
      optionValueById,
    });
    runtime.descriptors.push(descriptor);
    return descriptor;
  }

  function registerChoiceField(adapter, question, type, optionsWithTargets, kind = type) {
    const descriptor = createDescriptor(adapter, question, type);
    const optionTargets = new Map();
    descriptor.options = optionsWithTargets.map((option, index) => {
      const optionDescriptor = {
        id: nextOptionId(descriptor.id, index),
        label: clean(option.label || option.value || `Option ${index + 1}`),
        value: clean(option.value || option.label || `Option ${index + 1}`),
      };
      optionTargets.set(optionDescriptor.id, option);
      return optionDescriptor;
    });

    runtime.registry.set(descriptor.id, {
      kind,
      adapter,
      optionTargets,
    });
    runtime.descriptors.push(descriptor);
    return descriptor;
  }

  function registerSingleCheckboxField(adapter, question, inputEl) {
    const descriptor = createDescriptor(adapter, question, "checkbox");
    descriptor.options = [
      {
        id: nextOptionId(descriptor.id, 0),
        label: clean(getLabel(inputEl) || inputEl.value || "Checked"),
        value: clean(inputEl.value || getLabel(inputEl) || "Checked"),
      },
    ];

    runtime.registry.set(descriptor.id, {
      kind: "checkbox-single",
      adapter,
      element: inputEl,
      target: findClickTarget(inputEl),
    });
    runtime.descriptors.push(descriptor);
    return descriptor;
  }

  function registerGoogleDropdownField(question, triggerEl) {
    const descriptor = createDescriptor("google-forms", question, "select", {
      options: [],
    });

    runtime.registry.set(descriptor.id, {
      kind: "google-dropdown",
      adapter: "google-forms",
      triggerEl,
    });
    runtime.descriptors.push(descriptor);
    return descriptor;
  }

  function isGoogleForms() {
    return location.hostname === "docs.google.com" && location.pathname.includes("/forms/");
  }

  function scanGoogleForms() {
    const items = document.querySelectorAll(".freebirdFormviewerViewItemsItemItem, [role='listitem']");

    items.forEach((item) => {
      const question = getInnerText(
        item.querySelector(".freebirdFormviewerViewItemsItemItemTitle, [role='heading']")
      );
      if (!question) return;

      const textControl = item.querySelector("textarea, input[type='text'], [role='textbox'], [contenteditable='true']");
      if (textControl && isVisible(textControl)) {
        const type = normalize(textControl.getAttribute("aria-multiline")) === "true" || textControl.tagName === "TEXTAREA"
          ? "textarea"
          : "text";
        registerTextField("google-forms", question, type, textControl);
        return;
      }

      const radioEls = [...item.querySelectorAll("[role='radio']")];
      if (radioEls.length > 0) {
        registerChoiceField(
          "google-forms",
          question,
          "radio",
          radioEls.map((el) => ({
            label: clean(el.getAttribute("aria-label") || getInnerText(el)),
            value: clean(el.getAttribute("data-value") || el.getAttribute("aria-label") || getInnerText(el)),
            target: el,
          }))
        );
        return;
      }

      const checkboxEls = [...item.querySelectorAll("[role='checkbox']")];
      if (checkboxEls.length > 0) {
        registerChoiceField(
          "google-forms",
          question,
          "checkbox",
          checkboxEls.map((el) => ({
            label: clean(el.getAttribute("aria-label") || getInnerText(el)),
            value: clean(el.getAttribute("aria-label") || getInnerText(el)),
            target: el,
          })),
          "checkbox-group"
        );
        return;
      }

      const dropdownTrigger = item.querySelector("[role='listbox'], [role='combobox']");
      if (dropdownTrigger && isVisible(dropdownTrigger)) {
        registerGoogleDropdownField(question, dropdownTrigger);
      }
    });
  }

  function getGenericChoiceGroup(type, el) {
    const name = clean(el.name);
    if (name) {
      return [...document.querySelectorAll(`input[type='${type}'][name='${escapeSelector(name)}']`)];
    }

    const fieldset = el.closest("fieldset");
    if (fieldset) {
      return [...fieldset.querySelectorAll(`input[type='${type}']`)];
    }

    return [el];
  }

  function scanGenericForms() {
    const processedChoiceKeys = new Set();
    const inputs = document.querySelectorAll(
      "input:not([type='submit']):not([type='button']):not([type='reset']):not([type='hidden']):not([type='image']):not([type='file']), textarea, select, [contenteditable='true'], [role='textbox']"
    );

    inputs.forEach((el) => {
      const tagName = String(el.tagName || "").toUpperCase();

      if (tagName === "INPUT") {
        const inputType = String(el.type || "text").toLowerCase();

        if (inputType === "radio") {
          const group = getGenericChoiceGroup("radio", el);
          const groupKey = `radio:${group.map((item) => item.name || item.id).join("|") || getQuestion(el)}`;
          if (processedChoiceKeys.has(groupKey)) return;
          processedChoiceKeys.add(groupKey);

          registerChoiceField(
            "generic",
            getQuestion(el.closest("fieldset") || el),
            "radio",
            group.map((radio) => ({
              label: clean(getLabel(radio) || radio.value),
              value: clean(radio.value || getLabel(radio)),
              target: findClickTarget(radio),
              inputEl: radio,
            }))
          );
          return;
        }

        if (inputType === "checkbox") {
          const group = getGenericChoiceGroup("checkbox", el);
          const groupKey = `checkbox:${group.map((item) => item.name || item.id).join("|") || getQuestion(el)}`;
          if (processedChoiceKeys.has(groupKey)) return;
          processedChoiceKeys.add(groupKey);

          if (group.length > 1) {
            registerChoiceField(
              "generic",
              getQuestion(el.closest("fieldset") || el),
              "checkbox",
              group.map((checkbox) => ({
                label: clean(getLabel(checkbox) || checkbox.value),
                value: clean(checkbox.value || getLabel(checkbox)),
                target: findClickTarget(checkbox),
                inputEl: checkbox,
              })),
              "checkbox-group"
            );
            return;
          }

          registerSingleCheckboxField("generic", getQuestion(el), el);
          return;
        }

        if (!isVisible(el)) return;

        const textTypes = new Set([
          "text",
          "email",
          "tel",
          "number",
          "url",
          "date",
          "time",
          "password",
          "search",
        ]);

        if (textTypes.has(inputType)) {
          registerTextField("generic", getQuestion(el), inputType, el);
        }
        return;
      }

      if (!isVisible(el)) return;

      if (tagName === "TEXTAREA") {
        registerTextField("generic", getQuestion(el), "textarea", el);
        return;
      }

      if (tagName === "SELECT") {
        registerSelectField("generic", getQuestion(el), el);
        return;
      }

      if (isTextEditableElement(el)) {
        const type = normalize(el.getAttribute("aria-multiline")) === "true" ? "textarea" : "text";
        registerTextField("generic", getQuestion(el), type, el);
      }
    });
  }

  function scanFields() {
    resetRuntime();

    if (isGoogleForms()) {
      scanGoogleForms();
    } else {
      scanGenericForms();
    }

    return runtime.descriptors.slice();
  }

  function recoverDescriptor(originalField) {
    const rescannedFields = scanFields();
    return rescannedFields.find((field) => {
      if (field.adapter !== originalField.adapter) return false;
      if (field.type !== originalField.type) return false;
      if (normalize(field.question) !== normalize(originalField.question)) return false;

      const originalOptions = (originalField.options || []).map((option) => normalize(option.label || option.value));
      const rescannedOptions = (field.options || []).map((option) => normalize(option.label || option.value));
      return originalOptions.join("|") === rescannedOptions.join("|");
    }) || rescannedFields.find((field) => {
      return field.adapter === originalField.adapter &&
        field.type === originalField.type &&
        similarity(field.question, originalField.question) > 0.8;
    }) || null;
  }

  function resolveRegistryEntry(field) {
    const existing = runtime.registry.get(field.id);
    if (existing) {
      const hasLiveChoiceTarget = existing.optionTargets
        ? [...existing.optionTargets.values()].some((targetInfo) => targetInfo.target?.isConnected || targetInfo.inputEl?.isConnected)
        : false;
      if (existing.element?.isConnected || existing.triggerEl?.isConnected || hasLiveChoiceTarget) {
        return { entry: existing, recovered: false };
      }
    }

    const recoveredField = recoverDescriptor(field);
    if (!recoveredField) {
      return { entry: null, recovered: false };
    }

    return {
      entry: runtime.registry.get(recoveredField.id) || null,
      recovered: true,
    };
  }

  function fillSelectField(field, entry) {
    const resolved = resolveChoiceAnswer(field, field.answer);
    if (resolved.matched.length === 0) {
      return {
        status: "failed",
        message: resolved.unmatched.length > 0
          ? `No dropdown option matched: ${resolved.unmatched.join(", ")}`
          : "No dropdown answer was provided.",
      };
    }

    const chosenOption = resolved.matched[0];
    const optionValue = entry.optionValueById.get(chosenOption.id);
    if (optionValue === undefined) {
      return {
        status: "failed",
        message: "The selected dropdown option is no longer available.",
      };
    }

    entry.element.focus();
    entry.element.value = optionValue;
    entry.element.dispatchEvent(new Event("input", { bubbles: true }));
    entry.element.dispatchEvent(new Event("change", { bubbles: true }));
    highlight(entry.element);

    return { status: "filled", message: "Dropdown selected." };
  }

  function fillCheckboxSingle(field, entry) {
    const answer = Array.isArray(field.answer) ? field.answer[0] : field.answer;
    const normalizedAnswer = normalize(answer);
    const shouldCheck = [
      "true",
      "yes",
      "checked",
      "on",
      normalize(field.options?.[0]?.label),
      normalize(field.options?.[0]?.value),
    ].includes(normalizedAnswer);

    if (!shouldCheck) {
      return {
        status: "skipped",
        message: "Single checkbox answer was not affirmative.",
      };
    }

    if (entry.element.checked) {
      return { status: "filled", message: "Checkbox already selected." };
    }

    activateChoice(entry.target, entry.element);
    return { status: "filled", message: "Checkbox selected." };
  }

  function fillChoiceField(field, entry) {
    const resolved = resolveChoiceAnswer(field, field.answer);
    if (resolved.matched.length === 0) {
      return {
        status: "failed",
        message: resolved.unmatched.length > 0
          ? `No option matched: ${resolved.unmatched.join(", ")}`
          : "No choice answer was provided.",
      };
    }

    resolved.matched.forEach((option) => {
      const targetInfo = entry.optionTargets.get(option.id);
      if (!targetInfo) return;
      activateChoice(targetInfo.target, targetInfo.inputEl);
    });

    return {
      status: "filled",
      message: `Matched ${resolved.matched.length} option${resolved.matched.length !== 1 ? "s" : ""}.`,
      unmatched: resolved.unmatched,
    };
  }

  function fillGoogleDropdown(field, entry) {
    const desired = clean(Array.isArray(field.answer) ? field.answer[0] : field.answer);
    if (!desired) {
      return { status: "failed", message: "No dropdown answer was provided." };
    }

    entry.triggerEl.click();
    const liveOptions = [...document.querySelectorAll("[role='option']")]
      .filter((option) => isVisible(option))
      .map((option) => ({
        element: option,
        label: clean(option.getAttribute("aria-label") || getInnerText(option)),
      }));

    const match = liveOptions.find((option) => normalize(option.label) === normalize(desired)) ||
      liveOptions.find((option) => similarity(option.label, desired) > 0.85);

    if (!match) {
      entry.triggerEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return {
        status: "failed",
        message: `No live Google Forms dropdown option matched: ${desired}`,
      };
    }

    match.element.click();
    highlight(entry.triggerEl);
    return { status: "filled", message: "Google Forms dropdown selected." };
  }

  function fillField(field) {
    const { entry, recovered } = resolveRegistryEntry(field);
    if (!entry) {
      return {
        fieldId: field.id,
        question: field.question,
        status: "failed",
        message: "Field could not be located on the page.",
      };
    }

    let outcome;
    if (entry.kind === "text") {
      const success = fillTextControl(entry.element, Array.isArray(field.answer) ? field.answer[0] : field.answer);
      outcome = success
        ? { status: "filled", message: "Text entered." }
        : { status: "failed", message: "Text field rejected input." };
    } else if (entry.kind === "select") {
      outcome = fillSelectField(field, entry);
    } else if (entry.kind === "checkbox-single") {
      outcome = fillCheckboxSingle(field, entry);
    } else if (entry.kind === "google-dropdown") {
      outcome = fillGoogleDropdown(field, entry);
    } else {
      outcome = fillChoiceField(field, entry);
    }

    return {
      fieldId: field.id,
      question: field.question,
      status: recovered && outcome.status === "filled" ? "recovered" : outcome.status,
      message: outcome.message,
      unmatched: outcome.unmatched || [],
    };
  }

  function fillForm(answers) {
    if (!Array.isArray(answers) || answers.length === 0) {
      return { filledCount: 0, results: [] };
    }

    const results = answers.map((field) => fillField(field));
    const filledCount = results.filter((result) => {
      return result.status === "filled" || result.status === "recovered";
    }).length;

    return { filledCount, results };
  }

  window.__aff_scanFields = scanFields;
  window.__aff_fillForm = fillForm;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== "string") {
      return undefined;
    }

    if (message.type === "AFF_PING") {
      sendResponse({ ok: true });
      return undefined;
    }

    if (message.type === "AFF_SCAN_FORM") {
      sendResponse({
        ok: true,
        fields: scanFields(),
      });
      return undefined;
    }

    if (message.type === "AFF_FILL_FORM") {
      sendResponse({
        ok: true,
        ...fillForm(message.answers),
      });
      return undefined;
    }

    return undefined;
  });
})();
