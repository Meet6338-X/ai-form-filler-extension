const test = require("node:test");
const assert = require("node:assert/strict");

const {
  SYSTEM_PROMPT,
  buildGenerationPlan,
  mergePlannedAnswers,
} = require("../generation-planner.js");

function sampleField(index) {
  return {
    id: `field-${index}`,
    question: `Question ${index}: tell me about your experience with a long label ${index}`,
    type: index % 2 === 0 ? "text" : "radio",
    options: index % 2 === 0
      ? undefined
      : [
        { id: `field-${index}-opt-1`, label: "Yes", value: "Yes" },
        { id: `field-${index}-opt-2`, label: "No", value: "No" },
      ],
  };
}

test("buildGenerationPlan splits large requests into safe batches", () => {
  const fields = Array.from({ length: 60 }, (_, index) => ({
    id: `field-${index + 1}`,
    question: `Question ${index + 1}: describe your background and choose one detailed option from this long field ${index + 1}`,
    type: "radio",
    options: Array.from({ length: 18 }, (_unused, optionIndex) => ({
      id: `field-${index + 1}-opt-${optionIndex + 1}`,
      label: `Option ${optionIndex + 1} for field ${index + 1} with a deliberately long label to stress the batching planner`,
      value: `Option ${optionIndex + 1} for field ${index + 1} with a deliberately long label to stress the batching planner`,
    })),
  }));
  const plan = buildGenerationPlan({
    fields,
    context: "Senior engineer with broad product experience across many product areas. ".repeat(120),
    tokenLimit: 6000,
  });

  assert.ok(plan.batches.length > 1);
  assert.ok(plan.batches.every((batch) => batch.estimatedRequestedTokens <= 6000));
  assert.equal(plan.batches.flatMap((batch) => batch.items.map((item) => item.sourceIndex)).length, 60);
});

test("buildGenerationPlan trims context when a single batch would exceed the token budget", () => {
  const plan = buildGenerationPlan({
    fields: [sampleField(1)],
    context: "Context ".repeat(5000),
    tokenLimit: 6000,
  });

  assert.equal(plan.batches.length, 1);
  assert.ok(plan.batches[0].context.length < "Context ".repeat(5000).length);
  assert.ok(plan.batches[0].estimatedRequestedTokens <= 6000);
});

test("buildGenerationPlan keeps an extremely verbose single field under the token budget", () => {
  const hugeField = {
    id: "huge-field",
    question: "Very long question ".repeat(200),
    type: "radio",
    options: Array.from({ length: 120 }, (_unused, index) => ({
      id: `opt-${index + 1}`,
      label: `Extremely verbose option ${index + 1} ` + "detail ".repeat(40),
      value: `Extremely verbose option ${index + 1} ` + "detail ".repeat(40),
    })),
  };

  const plan = buildGenerationPlan({
    fields: [hugeField],
    context: "Context ".repeat(3000),
    tokenLimit: 6000,
  });

  assert.equal(plan.batches.length, 1);
  assert.ok(plan.batches[0].estimatedRequestedTokens <= 6000);
});

test("mergePlannedAnswers restores answers back onto the original scanned descriptors", () => {
  const fields = [sampleField(1), sampleField(2), sampleField(3)];
  const plan = buildGenerationPlan({
    fields,
    context: "Short context",
    tokenLimit: 6000,
  });

  const batchResults = plan.batches.map((batch) => ({
    batch,
    answers: batch.items.map((item) => ({
      i: item.sourceIndex,
      a: item.field.type === "checkbox" ? ["Yes"] : `Answer ${item.sourceIndex}`,
    })),
  }));

  const merged = mergePlannedAnswers(fields, batchResults);

  assert.deepEqual(
    merged.map((item) => item.answer),
    ["Answer 0", "Answer 1", "Answer 2"]
  );
});

test("system prompt stays compact enough for batching assumptions", () => {
  assert.ok(SYSTEM_PROMPT.length < 400);
});
