const test = require("node:test");
const assert = require("node:assert/strict");

const {
  extractFirstJsonValue,
  parseGenerationResponse,
} = require("../generation-response-parser.js");

test("extractFirstJsonValue returns the first JSON array even with trailing text", () => {
  const raw = '[{"i":0,"a":"Hello"}]\nDone generating.';
  assert.equal(extractFirstJsonValue(raw), '[{"i":0,"a":"Hello"}]');
});

test("extractFirstJsonValue strips markdown fences before parsing", () => {
  const raw = '```json\n[{"i":1,"a":"World"}]\n```';
  assert.equal(extractFirstJsonValue(raw), '[{"i":1,"a":"World"}]');
});

test("parseGenerationResponse accepts direct array payloads", () => {
  const parsed = parseGenerationResponse('[{"i":0,"a":"Alpha"}]');
  assert.deepEqual(parsed, [{ i: 0, a: "Alpha" }]);
});

test("parseGenerationResponse accepts wrapped answers objects", () => {
  const parsed = parseGenerationResponse('{"answers":[{"i":2,"answer":"Beta"}]}');
  assert.deepEqual(parsed, [{ i: 2, a: "Beta" }]);
});

test("parseGenerationResponse can map sequential answers when indices are omitted", () => {
  const parsed = parseGenerationResponse(
    '[{"answer":"First"},{"a":"Second"}]',
    [{ sourceIndex: 4 }, { sourceIndex: 9 }]
  );

  assert.deepEqual(parsed, [
    { i: 4, a: "First" },
    { i: 9, a: "Second" },
  ]);
});

test("parseGenerationResponse rejects payloads without answers", () => {
  assert.throws(
    () => parseGenerationResponse('{"message":"not valid"}'),
    /JSON array of answers/i
  );
});
