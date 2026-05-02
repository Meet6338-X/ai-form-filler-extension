(function (global) {
  "use strict";

  function stripMarkdownFences(value) {
    return String(value || "").replace(/```json|```/gi, "").trim();
  }

  function extractFirstJsonValue(raw) {
    const source = stripMarkdownFences(raw);
    const firstBrace = source.search(/[\[{]/);
    if (firstBrace === -1) {
      throw new Error("Model response did not contain JSON.");
    }

    const startChar = source[firstBrace];
    const endChar = startChar === "[" ? "]" : "}";
    let depth = 0;
    let inString = false;
    let isEscaped = false;

    for (let index = firstBrace; index < source.length; index += 1) {
      const char = source[index];

      if (inString) {
        if (isEscaped) {
          isEscaped = false;
          continue;
        }
        if (char === "\\") {
          isEscaped = true;
          continue;
        }
        if (char === "\"") {
          inString = false;
        }
        continue;
      }

      if (char === "\"") {
        inString = true;
        continue;
      }

      if (char === startChar) {
        depth += 1;
      } else if (char === endChar) {
        depth -= 1;
        if (depth === 0) {
          return source.slice(firstBrace, index + 1);
        }
      }
    }

    throw new Error("Model response contained incomplete JSON.");
  }

  function normalizeAnswerItem(item, fallbackIndex) {
    if (!item || typeof item !== "object") {
      if (item === null || item === undefined) {
        return null;
      }
      if (typeof fallbackIndex === "number") {
        return { i: fallbackIndex, a: item };
      }
      return null;
    }

    const index = typeof item.i === "number" ? item.i : fallbackIndex;
    const answer = item.a !== undefined ? item.a : item.answer;

    if (typeof index !== "number" || answer === undefined) {
      return null;
    }

    return { i: index, a: answer };
  }

  function parseGenerationResponse(raw, expectedItems = []) {
    const jsonValue = extractFirstJsonValue(raw);
    const parsed = JSON.parse(jsonValue);
    const array = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.answers)
        ? parsed.answers
        : null;

    if (!array) {
      throw new Error("Model response must contain a JSON array of answers.");
    }

    const normalized = array
      .map((item, index) => {
        const fallbackIndex = typeof expectedItems[index]?.sourceIndex === "number"
          ? expectedItems[index].sourceIndex
          : index;
        return normalizeAnswerItem(item, fallbackIndex);
      })
      .filter(Boolean);

    if (normalized.length !== array.length) {
      throw new Error("Model response JSON array had invalid answer items.");
    }

    return normalized;
  }

  const api = {
    extractFirstJsonValue,
    parseGenerationResponse,
  };

  global.AIFormFillerGenerationResponseParser = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
