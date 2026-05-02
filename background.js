/* ═══════════════════════════════════════════════
   AI Form Filler — Background Service Worker
   Handles messages from popup (optional relay)
═══════════════════════════════════════════════ */

"use strict";

chrome.runtime.onInstalled.addListener(() => {
  console.log("[AI Form Filler] Extension installed.");
});

// Optional message relay — popup calls Groq directly, but
// this is here if you need to proxy calls in the future.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GROQ_REQUEST") {
    fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${message.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(message.payload),
    })
      .then(r => r.json())
      .then(data => sendResponse({ success: true, data }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // Keep channel open for async
  }
});
