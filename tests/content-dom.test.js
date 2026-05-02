const test = require("node:test");
const assert = require("node:assert/strict");

const { applyTextEntry, isTextEditableElement } = require("../content-dom.js");

function createEventGlobal() {
  class BasicEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.data = init.data;
      this.inputType = init.inputType;
    }
  }

  return {
    Event: BasicEvent,
    InputEvent: BasicEvent,
    HTMLInputElement: { prototype: {} },
    HTMLTextAreaElement: { prototype: {} },
  };
}

function createFakeElement(overrides = {}) {
  const events = [];
  const element = {
    tagName: "DIV",
    value: "",
    textContent: "",
    isContentEditable: false,
    focused: false,
    clicked: false,
    blurred: false,
    attributes: {},
    dispatchEvent(event) {
      events.push(event.type);
      return true;
    },
    click() {
      this.clicked = true;
    },
    focus() {
      this.focused = true;
    },
    blur() {
      this.blurred = true;
    },
    getAttribute(name) {
      return this.attributes[name] || null;
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    _events: events,
    ...overrides,
  };

  return element;
}

test("applyTextEntry writes to standard inputs with click/focus/input/change flow", () => {
  const globalRef = createEventGlobal();
  let setterValue = null;

  Object.defineProperty(globalRef.HTMLInputElement.prototype, "value", {
    configurable: true,
    set(value) {
      setterValue = value;
      this._nativeValue = value;
    },
  });

  const input = createFakeElement({ tagName: "INPUT", type: "text" });

  const applied = applyTextEntry(input, "hello world", globalRef);

  assert.equal(applied, true);
  assert.equal(input.clicked, true);
  assert.equal(input.focused, true);
  assert.equal(input.blurred, true);
  assert.equal(setterValue, "hello world");
  assert.deepEqual(input._events, ["beforeinput", "paste", "input", "change"]);
});

test("applyTextEntry writes to contenteditable elements", () => {
  const globalRef = createEventGlobal();
  const editable = createFakeElement({
    isContentEditable: true,
    textContent: "",
  });

  const applied = applyTextEntry(editable, "draft reply", globalRef);

  assert.equal(applied, true);
  assert.equal(editable.clicked, true);
  assert.equal(editable.focused, true);
  assert.equal(editable.textContent, "draft reply");
  assert.deepEqual(editable._events, ["beforeinput", "paste", "input", "change"]);
});

test("isTextEditableElement recognizes role textbox and contenteditable controls", () => {
  const textboxRole = createFakeElement({
    getAttribute(name) {
      return name === "role" ? "textbox" : null;
    },
  });
  const contentEditable = createFakeElement({
    getAttribute(name) {
      return name === "contenteditable" ? "true" : null;
    },
  });

  assert.equal(isTextEditableElement(textboxRole), true);
  assert.equal(isTextEditableElement(contentEditable), true);
  assert.equal(isTextEditableElement(createFakeElement({ tagName: "INPUT", type: "radio" })), false);
});
