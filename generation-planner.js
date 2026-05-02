(function (global) {
  "use strict";

  const CHARS_PER_TOKEN = 4;
  const DEFAULT_TOKEN_LIMIT = 6000;
  const DEFAULT_MAX_COMPLETION_TOKENS = 700;
  const DEFAULT_MIN_COMPLETION_TOKENS = 220;
  const DEFAULT_ABSOLUTE_MIN_COMPLETION_TOKENS = 80;
  const DEFAULT_SAFETY_MARGIN = 250;
  const DEFAULT_MAX_OPTIONS = 50;
  const DEFAULT_MAX_OPTION_LENGTH = 80;
  const DEFAULT_MAX_CONTEXT_CHARS = 2000;

  const SYSTEM_PROMPT = [
    "Return only a JSON array.",
    "Each item must be {\"i\":number,\"a\":string|array}.",
    "\"i\" is the field index you received.",
    "Checkbox answers use arrays.",
    "Radio and select answers must exactly match one provided option label.",
    "Text answers must be concise and professional.",
  ].join(" ");

  function clean(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function estimateTokens(text) {
    return Math.ceil(clean(text).length / CHARS_PER_TOKEN);
  }

  function truncateText(text, maxLength) {
    const value = clean(text);
    if (value.length <= maxLength) {
      return value;
    }
    return value.slice(0, Math.max(0, maxLength - 3)).trimEnd() + "...";
  }

  function serializeField(field, sourceIndex, maxOptions = DEFAULT_MAX_OPTIONS) {
    const payload = {
      i: sourceIndex,
      q: clean(field.question),
      t: clean(field.type),
    };

    if (Array.isArray(field.options) && field.options.length > 0) {
      payload.o = field.options
        .slice(0, maxOptions)
        .map((option) => truncateText(option.label || option.value, DEFAULT_MAX_OPTION_LENGTH));

      if (field.options.length > maxOptions) {
        payload.ot = true;
      }
    }

    return payload;
  }

  function buildUserPrompt(context, promptFields) {
    return [
      `Context:${clean(context) || "Use professional defaults."}`,
      `Fields:${JSON.stringify(promptFields)}`,
    ].join("\n");
  }

  function estimateRequestedTokens(systemPrompt, userPrompt, maxCompletionTokens, safetyMargin = DEFAULT_SAFETY_MARGIN) {
    return estimateTokens(systemPrompt) + estimateTokens(userPrompt) + maxCompletionTokens + safetyMargin;
  }

  function fitContextToBudget(context, promptFields, tokenLimit, maxCompletionTokens) {
    let candidate = truncateText(context, DEFAULT_MAX_CONTEXT_CHARS);
    let userPrompt = buildUserPrompt(candidate, promptFields);

    while (
      candidate.length > 0 &&
      estimateRequestedTokens(SYSTEM_PROMPT, userPrompt, maxCompletionTokens) > tokenLimit
    ) {
      candidate = candidate.slice(0, Math.floor(candidate.length * 0.8)).trim();
      userPrompt = buildUserPrompt(candidate, promptFields);
    }

    return {
      context: candidate,
      userPrompt,
    };
  }

  function buildGenerationPlan({
    fields,
    context,
    tokenLimit = DEFAULT_TOKEN_LIMIT,
    maxCompletionTokens = DEFAULT_MAX_COMPLETION_TOKENS,
    minCompletionTokens = DEFAULT_MIN_COMPLETION_TOKENS,
  }) {
    const sourceFields = Array.isArray(fields) ? fields : [];
    const normalizedContext = truncateText(context, DEFAULT_MAX_CONTEXT_CHARS);
    const batches = [];
    let cursor = 0;

    while (cursor < sourceFields.length) {
      const batchItems = [];
      let batchPromptFields = [];
      let batchContext = normalizedContext;
      let userPrompt = buildUserPrompt(batchContext, batchPromptFields);
      let estimatedRequestedTokens = estimateRequestedTokens(
        SYSTEM_PROMPT,
        userPrompt,
        DEFAULT_ABSOLUTE_MIN_COMPLETION_TOKENS
      );

      while (cursor < sourceFields.length) {
        const candidate = {
          sourceIndex: cursor,
          field: sourceFields[cursor],
          promptField: serializeField(sourceFields[cursor], cursor),
        };
        const nextPromptFields = [...batchPromptFields, candidate.promptField];
        const fitted = fitContextToBudget(
          batchContext,
          nextPromptFields,
          tokenLimit,
          DEFAULT_ABSOLUTE_MIN_COMPLETION_TOKENS
        );
        const candidateTokens = estimateRequestedTokens(
          SYSTEM_PROMPT,
          fitted.userPrompt,
          DEFAULT_ABSOLUTE_MIN_COMPLETION_TOKENS
        );

        if (batchItems.length > 0 && candidateTokens > tokenLimit) {
          break;
        }

        batchItems.push(candidate);
        batchPromptFields = nextPromptFields;
        batchContext = fitted.context;
        userPrompt = fitted.userPrompt;
        estimatedRequestedTokens = candidateTokens;
        cursor += 1;

        if (candidateTokens > tokenLimit && batchItems.length === 1) {
          break;
        }
      }

      const promptTokens = estimateTokens(SYSTEM_PROMPT) + estimateTokens(userPrompt);
      const availableCompletionTokens = tokenLimit - promptTokens - DEFAULT_SAFETY_MARGIN;
      const dynamicMaxTokens = Math.min(
        maxCompletionTokens,
        Math.max(DEFAULT_ABSOLUTE_MIN_COMPLETION_TOKENS, availableCompletionTokens)
      );

      batches.push({
        items: batchItems,
        context: batchContext,
        promptFields: batchPromptFields,
        userPrompt,
        maxTokens: dynamicMaxTokens,
        estimatedRequestedTokens: estimateRequestedTokens(
          SYSTEM_PROMPT,
          userPrompt,
          dynamicMaxTokens
        ),
      });
    }

    return { batches };
  }

  function mergePlannedAnswers(fields, batchResults) {
    const merged = (fields || []).map((field) => ({ ...field }));

    (batchResults || []).forEach((batchResult) => {
      (batchResult.answers || []).forEach((item) => {
        const index = typeof item?.i === "number" ? item.i : null;
        const answer = item?.a !== undefined ? item.a : item?.answer;

        if (typeof index !== "number" || index < 0 || index >= merged.length) {
          return;
        }
        merged[index] = {
          ...merged[index],
          answer,
        };
      });
    });

    return merged;
  }

  const api = {
    SYSTEM_PROMPT,
    buildGenerationPlan,
    mergePlannedAnswers,
  };

  global.AIFormFillerGenerationPlanner = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
