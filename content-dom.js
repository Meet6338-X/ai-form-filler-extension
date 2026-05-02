(function (global) {
  "use strict";

  function getTagName(el) {
    return String(el?.tagName || "").toUpperCase();
  }

  function isTextEditableElement(el) {
    if (!el) return false;

    const tagName = getTagName(el);
    const type = String(el.type || "").toLowerCase();

    if (tagName === "TEXTAREA") {
      return true;
    }

    if (tagName === "INPUT") {
      return ![
        "hidden",
        "submit",
        "button",
        "reset",
        "image",
        "file",
        "checkbox",
        "radio",
      ].includes(type);
    }

    if (el.isContentEditable) {
      return true;
    }

    if (String(el.getAttribute?.("contenteditable") || "").toLowerCase() === "true") {
      return true;
    }

    return String(el.getAttribute?.("role") || "").toLowerCase() === "textbox";
  }

  function dispatchInputLikeEvent(el, eventName, value, globalRef) {
    const win = globalRef || global;
    const EventCtor = win.InputEvent || win.Event;
    const eventInit = {
      bubbles: true,
      cancelable: true,
      data: value,
      inputType: "insertText",
    };

    let event;
    try {
      event = new EventCtor(eventName, eventInit);
    } catch (_error) {
      event = new win.Event(eventName, { bubbles: true, cancelable: true });
      event.data = value;
      event.inputType = "insertText";
    }

    el.dispatchEvent(event);
  }

  function dispatchPasteEvent(el, value, globalRef) {
    const win = globalRef || global;
    let event;

    try {
      event = new win.Event("paste", { bubbles: true, cancelable: true });
    } catch (_error) {
      event = { type: "paste", bubbles: true, cancelable: true };
    }

    event.clipboardData = {
      getData(type) {
        return type === "text/plain" ? value : "";
      },
    };

    el.dispatchEvent(event);
  }

  function setNativeInputValue(el, value, globalRef) {
    const win = globalRef || global;
    const tagName = getTagName(el);
    const prototype = tagName === "TEXTAREA"
      ? win.HTMLTextAreaElement?.prototype
      : win.HTMLInputElement?.prototype;
    const setter = prototype && Object.getOwnPropertyDescriptor(prototype, "value")?.set;

    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
  }

  function applyTextEntry(el, value, globalRef) {
    if (!isTextEditableElement(el)) {
      return false;
    }

    const nextValue = value || "";

    if (typeof el.click === "function") {
      el.click();
    }

    if (typeof el.focus === "function") {
      el.focus();
    }

    dispatchInputLikeEvent(el, "beforeinput", nextValue, globalRef);
    dispatchPasteEvent(el, nextValue, globalRef);

    if (el.isContentEditable || String(el.getAttribute?.("contenteditable") || "").toLowerCase() === "true") {
      if ("textContent" in el) {
        el.textContent = nextValue;
      } else if ("innerText" in el) {
        el.innerText = nextValue;
      }
    } else {
      setNativeInputValue(el, nextValue, globalRef);
    }

    dispatchInputLikeEvent(el, "input", nextValue, globalRef);
    el.dispatchEvent(new (globalRef || global).Event("change", { bubbles: true }));

    if (typeof el.blur === "function") {
      el.blur();
    }

    return true;
  }

  const api = {
    applyTextEntry,
    isTextEditableElement,
  };

  global.AIFormFillerDom = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
