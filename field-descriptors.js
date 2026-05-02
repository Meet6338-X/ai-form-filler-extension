(function (global) {
  "use strict";

  function clean(value) {
    return String(value || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalize(value) {
    return clean(value)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  function mergeGeneratedAnswers(scannedFields, generatedAnswers) {
    return (scannedFields || []).map((field, index) => {
      const answer = (generatedAnswers || []).find((candidate) => {
        return candidate && candidate.question === field.question && candidate.type === field.type;
      }) || (generatedAnswers || [])[index] || {};

      return {
        ...field,
        ...(answer.answer !== undefined ? { answer: answer.answer } : {}),
      };
    });
  }

  function resolveChoiceAnswer(field, answer) {
    const requestedValues = Array.isArray(answer) ? answer : [answer];
    const options = Array.isArray(field?.options) ? field.options : [];
    const matched = [];
    const unmatched = [];
    const usedIds = new Set();

    requestedValues
      .filter((value) => clean(value))
      .forEach((value) => {
        const normalizedValue = normalize(value);
        const option = options.find((candidate) => {
          if (usedIds.has(candidate.id)) {
            return false;
          }

          const normalizedLabel = normalize(candidate.label);
          const normalizedOptionValue = normalize(candidate.value);

          return normalizedLabel === normalizedValue || normalizedOptionValue === normalizedValue;
        });

        if (option) {
          usedIds.add(option.id);
          matched.push(option);
        } else {
          unmatched.push(value);
        }
      });

    return { matched, unmatched };
  }

  const api = {
    clean,
    normalize,
    mergeGeneratedAnswers,
    resolveChoiceAnswer,
  };

  global.AIFormFillerDescriptors = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
