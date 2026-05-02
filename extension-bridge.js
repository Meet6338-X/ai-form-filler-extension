(function (global) {
  "use strict";

  function getErrorMessage(error) {
    if (!error) return "";
    if (typeof error === "string") return error;
    return error.message || String(error);
  }

  function isMissingReceiverError(error) {
    return /receiving end does not exist/i.test(getErrorMessage(error));
  }

  async function sendTabMessageWithFallback(
    chromeApi,
    tabId,
    message,
    contentScriptFiles = ["field-descriptors.js", "content-dom.js", "content.js"]
  ) {
    try {
      return await chromeApi.tabs.sendMessage(tabId, message);
    } catch (error) {
      if (!isMissingReceiverError(error)) {
        throw error;
      }

      await chromeApi.scripting.executeScript({
        target: { tabId },
        files: contentScriptFiles,
      });

      return chromeApi.tabs.sendMessage(tabId, message);
    }
  }

  const api = {
    isMissingReceiverError,
    sendTabMessageWithFallback,
  };

  global.AIFormFillerBridge = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
