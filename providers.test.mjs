import { detectProvider } from "./providers.mjs";
import assert from "node:assert/strict";

assert.equal(detectProvider("sk-ant-api03-xxxx").provider, "anthropic");
assert.equal(detectProvider("sk-or-v1-abcdef").provider, "openrouter");
assert.equal(detectProvider("sk-proj-abcdef").provider, "openai");
// "sk-" だけの場合は確定させず、候補として返す
const amb = detectProvider("sk-abcdef");
assert.equal(amb.provider, null);
assert.deepEqual(amb.ambiguous, ["openai"]);
assert.equal(detectProvider("hello").provider, null);
console.log("all detection tests passed");
