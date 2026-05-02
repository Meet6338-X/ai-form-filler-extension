const test = require("node:test");
const assert = require("node:assert/strict");

const {
  mergeGeneratedAnswers,
  resolveChoiceAnswer,
} = require("../field-descriptors.js");

test("mergeGeneratedAnswers preserves scanned descriptor ids and options", () => {
  const scannedFields = [
    {
      id: "field-1",
      adapter: "google-forms",
      question: "Your name",
      type: "text",
    },
    {
      id: "field-2",
      adapter: "google-forms",
      question: "Preferred stack",
      type: "radio",
      options: [
        { id: "opt-1", label: "Frontend", value: "Frontend" },
        { id: "opt-2", label: "Backend", value: "Backend" },
      ],
    },
  ];

  const aiAnswers = [
    { question: "Your name", type: "text", answer: "Alex" },
    { question: "Preferred stack", type: "radio", answer: "Backend" },
  ];

  const merged = mergeGeneratedAnswers(scannedFields, aiAnswers);

  assert.deepEqual(merged, [
    {
      id: "field-1",
      adapter: "google-forms",
      question: "Your name",
      type: "text",
      answer: "Alex",
    },
    {
      id: "field-2",
      adapter: "google-forms",
      question: "Preferred stack",
      type: "radio",
      options: [
        { id: "opt-1", label: "Frontend", value: "Frontend" },
        { id: "opt-2", label: "Backend", value: "Backend" },
      ],
      answer: "Backend",
    },
  ]);
});

test("resolveChoiceAnswer returns exact option ids for radio and checkbox fields", () => {
  const field = {
    id: "field-3",
    question: "Skills",
    type: "checkbox",
    options: [
      { id: "opt-a", label: "JavaScript", value: "JavaScript" },
      { id: "opt-b", label: "TypeScript", value: "TypeScript" },
      { id: "opt-c", label: "Python", value: "Python" },
    ],
  };

  const resolved = resolveChoiceAnswer(field, [" type script ", "python"]);

  assert.deepEqual(resolved, {
    matched: [
      { id: "opt-b", label: "TypeScript", value: "TypeScript" },
      { id: "opt-c", label: "Python", value: "Python" },
    ],
    unmatched: [],
  });
});

test("resolveChoiceAnswer reports unmatched values instead of silently guessing", () => {
  const field = {
    id: "field-4",
    question: "Preferred stack",
    type: "radio",
    options: [
      { id: "opt-1", label: "Frontend", value: "Frontend" },
      { id: "opt-2", label: "Backend", value: "Backend" },
    ],
  };

  const resolved = resolveChoiceAnswer(field, "DevOps");

  assert.deepEqual(resolved, {
    matched: [],
    unmatched: ["DevOps"],
  });
});
