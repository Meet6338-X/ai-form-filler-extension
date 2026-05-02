const test = require("node:test");
const assert = require("node:assert/strict");

const {
  sendTabMessageWithFallback,
  isMissingReceiverError,
} = require("../extension-bridge.js");

test("isMissingReceiverError detects Chrome's missing receiver failures", () => {
  assert.equal(
    isMissingReceiverError(new Error("Could not establish connection. Receiving end does not exist.")),
    true
  );
  assert.equal(
    isMissingReceiverError(new Error("The message port closed before a response was received.")),
    false
  );
});

test("sendTabMessageWithFallback returns the first successful response without injection", async () => {
  let injected = false;
  const chromeApi = {
    tabs: {
      sendMessage: async (tabId, message) => {
        assert.equal(tabId, 42);
        assert.deepEqual(message, { type: "AFF_SCAN_FORM" });
        return { ok: true, fields: [{ question: "Name", type: "text" }] };
      },
    },
    scripting: {
      executeScript: async () => {
        injected = true;
      },
    },
  };

  const response = await sendTabMessageWithFallback(chromeApi, 42, { type: "AFF_SCAN_FORM" });

  assert.deepEqual(response, {
    ok: true,
    fields: [{ question: "Name", type: "text" }],
  });
  assert.equal(injected, false);
});

test("sendTabMessageWithFallback injects the content script and retries once when the receiver is missing", async () => {
  const calls = [];
  let attempts = 0;
  const chromeApi = {
    tabs: {
      sendMessage: async (tabId, message) => {
        calls.push({ kind: "sendMessage", tabId, message });
        attempts += 1;
        if (attempts === 1) {
          throw new Error("Could not establish connection. Receiving end does not exist.");
        }
        return { ok: true, filledCount: 3 };
      },
    },
    scripting: {
      executeScript: async (options) => {
        calls.push({ kind: "executeScript", options });
      },
    },
  };

  const response = await sendTabMessageWithFallback(
    chromeApi,
    7,
    { type: "AFF_FILL_FORM", answers: [{ question: "Email", type: "email", answer: "a@b.com" }] },
    ["content.js"]
  );

  assert.deepEqual(response, { ok: true, filledCount: 3 });
  assert.deepEqual(calls, [
    {
      kind: "sendMessage",
      tabId: 7,
      message: {
        type: "AFF_FILL_FORM",
        answers: [{ question: "Email", type: "email", answer: "a@b.com" }],
      },
    },
    {
      kind: "executeScript",
      options: {
        target: { tabId: 7 },
        files: ["content.js"],
      },
    },
    {
      kind: "sendMessage",
      tabId: 7,
      message: {
        type: "AFF_FILL_FORM",
        answers: [{ question: "Email", type: "email", answer: "a@b.com" }],
      },
    },
  ]);
});

test("sendTabMessageWithFallback rethrows non-receiver failures", async () => {
  const chromeApi = {
    tabs: {
      sendMessage: async () => {
        throw new Error("The message port closed before a response was received.");
      },
    },
    scripting: {
      executeScript: async () => {
        throw new Error("should not inject");
      },
    },
  };

  await assert.rejects(
    () => sendTabMessageWithFallback(chromeApi, 1, { type: "AFF_SCAN_FORM" }),
    /message port closed/i
  );
});
