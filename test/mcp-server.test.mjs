import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  normalizeDealInput,
  validateAndEvaluatePublicDeal,
} from "../src/engine.mjs";
import {
  DEAL_INPUT_JSON_SCHEMA,
  MAX_HEADER_BYTES,
  MAX_MESSAGE_BYTES,
  handleRawJsonText,
  processJsonRpcMessage,
} from "../src/mcp-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mcpBin = path.resolve(__dirname, "../bin/mcp-server.mjs");
const cliBin = path.resolve(__dirname, "../bin/vetteddeal.mjs");
const benchmarksPath = path.resolve(__dirname, "../src/benchmarks.json");

function runStdio(entryPath, payload, args = [], { keepOpen = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entryPath, ...args], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Child process timed out (possible hang on framing/stdin)"));
    }, 8000);
    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.stdin.on("error", () => {
      // Child may destroy stdin/exit early on oversized/malformed framing
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    if (payload) child.stdin.write(payload);
    if (!keepOpen) child.stdin.end();
  });
}

test("1. Full MCP handshake, optional capability probes, and all 3 tools run offline", async () => {
  const messages = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "glama-inspector", version: "1.0.0" },
      },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "ping" },
    { jsonrpc: "2.0", id: 3, method: "tools/list" },
    { jsonrpc: "2.0", id: 4, method: "resources/list" },
    { jsonrpc: "2.0", id: 5, method: "resources/templates/list" },
    { jsonrpc: "2.0", id: 6, method: "prompts/list" },
    {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: {
        name: "vetteddeal_evaluate_deal",
        arguments: {
          purchasePrice: 1250000,
          reportedSde: 435000,
          ownerReplacementSalary: 95000,
          regime: "US_SBA_SOP_50_10_8_1",
          buyerEquityPct: 10,
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: {
        name: "vetteddeal_get_benchmarks",
        arguments: { industry: "hvac-business-acquisition-calculator" },
      },
    },
    {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: {
        name: "vetteddeal_batch_evaluate",
        arguments: {
          deals: [
            {
              dealName: "Strong HVAC",
              purchasePrice: 1250000,
              reportedSde: 435000,
              ownerReplacementSalary: 95000,
            },
            {
              dealName: "Overpriced Cafe",
              purchasePrice: 900000,
              reportedSde: 160000,
              ownerReplacementSalary: 70000,
            },
          ],
        },
      },
    },
  ];

  const payload = messages.map((m) => JSON.stringify(m)).join("\n") + "\n";
  const res = await runStdio(mcpBin, payload);

  assert.equal(res.code, 0);
  assert.equal(res.stderr, "");

  const replies = res.stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  assert.equal(replies.length, 9);

  assert.equal(replies[0].result.protocolVersion, "2025-11-25");
  assert.equal(replies[0].result.serverInfo.name, "vetteddeal-underwriting-mcp");
  assert.deepEqual(replies[1].result, {});
  assert.equal(replies[2].result.tools.length, 3);
  assert.deepEqual(replies[3].result, { resources: [] });
  assert.deepEqual(replies[4].result, { resourceTemplates: [] });
  assert.deepEqual(replies[5].result, { prompts: [] });

  const evalOut = replies[6].result.structuredContent;
  assert.equal(replies[6].result.isError, false);
  assert.equal(evalOut.evaluation.verdict, "APPROVED");
  assert.equal(evalOut.evaluation.dscr, 1.86);
  assert.equal(evalOut.evaluation.maxSafePurchasePrice, 1866467);

  const benchOut = replies[7].result.structuredContent;
  assert.equal(replies[7].result.isError, false);
  assert.equal(benchOut.totalIndustries, 1);
  assert.equal(benchOut.rows[0].slug, "hvac-business-acquisition-calculator");

  const batchOut = replies[8].result.structuredContent;
  assert.equal(replies[8].result.isError, false);
  assert.equal(batchOut.totalEvaluated, 2);
  assert.equal(batchOut.summary.green, 1);
  assert.equal(batchOut.summary.red, 1);
  assert.equal(batchOut.results[1].evaluation.multipleVerdict, "ABOVE_CEILING");
});

test("2. Evaluates all 4 lending rulebooks (US SBA, Canada BDC, UK Cashflow, Australia Commercial)", async () => {
  const cases = [
    {
      deal: {
        regime: "US_SBA_SOP_50_10_8_1",
        purchasePrice: 1250000,
        reportedSde: 435000,
        ownerReplacementSalary: 95000,
        buyerEquityPct: 10,
      },
      expectedSym: "$",
      expectedMinDscr: 1.25,
    },
    {
      deal: {
        regime: "CA_BDC_VTB",
        purchasePrice: 900000,
        reportedSde: 360000,
        ownerReplacementSalary: 80000,
        buyerEquityPct: 20,
        sellerStandbyNotePct: 10,
        seniorRatePct: 8.5,
        seniorYears: 7,
      },
      expectedSym: "CA$",
      expectedMinDscr: 1.25,
    },
    {
      deal: {
        regime: "UK_CASHFLOW_DEFERRED",
        purchasePrice: 800000,
        reportedSde: 340000,
        ownerReplacementSalary: 65000,
        buyerEquityPct: 25,
        seniorRatePct: 8.75,
        seniorYears: 5,
      },
      expectedSym: "£",
      expectedMinDscr: 1.25,
    },
    {
      deal: {
        regime: "AU_COMMERCIAL_VENDOR",
        purchasePrice: 1000000,
        reportedSde: 420000,
        ownerReplacementSalary: 85000,
        buyerEquityPct: 25,
        sellerStandbyNotePct: 15,
        seniorRatePct: 8.75,
        seniorYears: 7,
      },
      expectedSym: "A$",
      expectedMinDscr: 1.3,
    },
  ];

  const payload =
    cases
      .map((c, idx) =>
        JSON.stringify({
          jsonrpc: "2.0",
          id: idx + 1,
          method: "tools/call",
          params: { name: "vetteddeal_evaluate_deal", arguments: c.deal },
        })
      )
      .join("\n") + "\n";

  const res = await runStdio(mcpBin, payload);
  assert.equal(res.code, 0);
  const replies = res.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(replies.length, 4);

  for (let i = 0; i < cases.length; i++) {
    assert.equal(replies[i].result.isError, false);
    assert.equal(
      replies[i].result.structuredContent.evaluation.currencySymbol,
      cases[i].expectedSym
    );
    assert.equal(
      replies[i].result.structuredContent.evaluation.minDscrRequired,
      cases[i].expectedMinDscr
    );
  }
});

test("3. Rejects malformed tool inputs with structured isError: true without crashing", async () => {
  const badCalls = [
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "vetteddeal_evaluate_deal", arguments: { purchasePrice: -100, reportedSde: 200000 } } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "vetteddeal_evaluate_deal", arguments: { purchasePrice: 500000, reportedSde: 200000, buyerEquityPct: 150 } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "vetteddeal_evaluate_deal", arguments: { purchasePrice: 500000, reportedSde: 200000, addBacks: "bad" } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "vetteddeal_batch_evaluate", arguments: { deals: [] } } },
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "unknown_tool", arguments: {} } },
  ];

  const res = await runStdio(
    mcpBin,
    badCalls.map((m) => JSON.stringify(m)).join("\n") + "\n"
  );
  assert.equal(res.code, 0);
  const replies = res.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(replies.length, 5);
  assert.equal(replies[0].result.isError, true);
  assert.equal(replies[1].result.isError, true);
  assert.equal(replies[2].result.isError, true);
  assert.equal(replies[3].result.isError, true);
  assert.equal(replies[4].error.code, -32602);
});

test("4. bin/vetteddeal.mjs defaults to stdio MCP server and supports Content-Length and multi-header framing", async () => {
  const msg1 = JSON.stringify({ jsonrpc: "2.0", id: 10, method: "tools/list" });
  const msg2 = JSON.stringify({ jsonrpc: "2.0", id: 11, method: "ping" });
  const framed1 = `Content-Type: application/vscode-jsonrpc; charset=utf-8\nContent-Length: ${Buffer.byteLength(msg1, "utf8")}\n\n${msg1}`;
  const framed2 = `Content-Length: ${Buffer.byteLength(msg2, "utf8")}\r\n\r\n${msg2}`;
  const res = await runStdio(cliBin, framed1 + framed2 + "   \r\n\t ");

  assert.equal(res.code, 0);
  const replies = res.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(replies.length, 2);
  assert.equal(replies[0].id, 10);
  assert.equal(replies[0].result.tools.length, 3);
  assert.equal(replies[1].id, 11);
  assert.deepEqual(replies[1].result, {});
});

test("5. CLI evaluate & benchmarks work offline, reject NaN numeric flags, and ignore prototype-pollution flags", async () => {
  const r1 = await runStdio(cliBin, "", [
    "evaluate",
    "--price",
    "1250000",
    "--sde",
    "435000",
    "--salary",
    "95000",
    "--regime",
    "us",
    "--__proto__",
    "polluted",
    "--constructor=bad",
    "--prototype=bad",
    "--json",
  ]);
  assert.equal(r1.code, 0);
  const parsed1 = JSON.parse(r1.stdout);
  assert.equal(parsed1.evaluation.verdict, "APPROVED");
  assert.equal(parsed1.evaluation.dscr, 1.86);

  const r2 = await runStdio(cliBin, "", ["benchmarks", "--regime", "us"]);
  assert.equal(r2.code, 0);
  const parsed2 = JSON.parse(r2.stdout);
  assert.ok(parsed2.totalIndustries >= 20);

  // Explicitly passed NaN numeric flags must exit 1 (never silently fall back)
  for (const badArgs of [
    ["evaluate", "--price", "1250000", "--sde", "435000", "--salary", "abc"],
    ["evaluate", "--price", "1250000", "--sde", "435000", "--equity", "NaN"],
    ["evaluate", "--price", "1250000", "--sde", "435000", "--rate", ""],
    ["evaluate", "--price", "1250000", "--sde", "435000", "--years"],
  ]) {
    const rBad = await runStdio(cliBin, "", badArgs);
    assert.equal(rBad.code, 1, `Expected exit 1 for ${badArgs.join(" ")}`);
  }
});

test("6. [MCP-C1] Rejects oversized stdin payloads, oversized/malformed Content-Length, and truncated headers without hanging", async () => {
  // 6a. Oversized buffer (> MAX_MESSAGE_BYTES + MAX_HEADER_BYTES) while stdin stays open
  const hugePayload = "a".repeat(MAX_MESSAGE_BYTES + MAX_HEADER_BYTES + 1024);
  const rHuge = await runStdio(mcpBin, hugePayload, [], { keepOpen: true });
  assert.equal(rHuge.code, 0);
  const parsedHuge = JSON.parse(rHuge.stdout.trim());
  assert.equal(parsedHuge.error.code, -32600);
  assert.match(parsedHuge.error.message, /maximum size limit/i);

  // 6b. Oversized Content-Length header must immediately reject with -32600 (never wait forever!)
  const rBigLen = await runStdio(
    mcpBin,
    `Content-Length: ${MAX_MESSAGE_BYTES + 1}\r\n\r\n{}`,
    [],
    { keepOpen: true }
  );
  assert.equal(rBigLen.code, 0);
  const parsedBigLen = JSON.parse(rBigLen.stdout.trim());
  assert.equal(parsedBigLen.error.code, -32600);
  assert.match(parsedBigLen.error.message, /maximum size limit/i);

  // 6c. Malformed / zero / negative / unsafe-integer Content-Length headers
  for (const badFrame of [
    "Content-Length: 0\r\n\r\n",
    "Content-Length: -5\r\n\r\n",
    "Content-Length: abc\r\n\r\n",
    "Content-Length: 999999999999999999999999\r\n\r\n",
    "Content-Type: application/json\r\n\r\n{}",
    "Content-Length: 10\r\nContent-Length: 10\r\n\r\n0123456789",
  ]) {
    const rBad = await runStdio(mcpBin, badFrame, [], { keepOpen: true });
    assert.equal(rBad.code, 0);
    const parsedBad = JSON.parse(rBad.stdout.trim());
    assert.equal(parsedBad.error.code, -32600, `Expected -32600 for ${JSON.stringify(badFrame)}`);
  }

  // 6d. Oversized header block (> MAX_HEADER_BYTES with no separator)
  const bigHeader = `Content-Type: ${"x".repeat(MAX_HEADER_BYTES + 64)}`;
  const rBigHeader = await runStdio(mcpBin, bigHeader, [], { keepOpen: true });
  assert.equal(rBigHeader.code, 0);
  const parsedBigHeader = JSON.parse(rBigHeader.stdout.trim());
  assert.equal(parsedBigHeader.error.code, -32600);

  // 6e. Truncated Content-Length header / body at EOF rejects with -32600 (not JSON.parse -32700)
  for (const truncated of [
    "Content-Length: 100\r\n\r\n{\"jsonrpc\":\"2.0\"",
    "Content-Length: 50\r\n",
    "Content-Type: application/json\r\n",
  ]) {
    const rTrunc = await runStdio(mcpBin, truncated);
    assert.equal(rTrunc.code, 0);
    const parsedTrunc = JSON.parse(rTrunc.stdout.trim());
    assert.equal(parsedTrunc.error.code, -32600);
  }

  // 6f. Whitespace-only stdin emits nothing and exits 0
  const rWs = await runStdio(mcpBin, "   \r\n\t\n  ");
  assert.equal(rWs.code, 0);
  assert.equal(rWs.stdout, "");
});

test("7. [MCP-H1] addBacks {toString: null} / non-string fields never crash and top-level try/catch returns -32603", async () => {
  // 7a. Direct normalizeDealInput with hostile null-prototype / {toString:null, valueOf:null} objects
  const poison = { toString: null, valueOf: null };
  const normalized = normalizeDealInput({
    dealName: poison,
    industry: poison,
    purchasePrice: poison,
    reportedSde: poison,
    addBacks: [
      {
        id: poison,
        label: poison,
        amount: poison,
        sellerNote: poison,
        sourcePage: poison,
        riskReason: poison,
      },
    ],
  });
  assert.equal(normalized.dealName, "Untitled Acquisition");
  assert.equal(normalized.industry, "Small Business Acquisition");
  assert.equal(normalized.addBacks[0].id, "ab-1");
  assert.equal(normalized.addBacks[0].label, "Seller Add-Back");
  assert.equal(normalized.addBacks[0].sellerNote, "");
  assert.equal(normalized.addBacks[0].sourcePage, undefined);
  assert.equal(normalized.addBacks[0].riskReason, "");

  // 7b. Stdio rejection of non-string addBacks fields and amount > 100_000_000 (no crash!)
  const hostileCalls = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "vetteddeal_evaluate_deal",
        arguments: {
          purchasePrice: 500000,
          reportedSde: 200000,
          addBacks: [{ label: "Auto", amount: 5000, id: { toString: null, valueOf: null } }],
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "vetteddeal_evaluate_deal",
        arguments: {
          purchasePrice: 500000,
          reportedSde: 200000,
          addBacks: [{ label: "Auto", amount: 5000, sellerNote: { toString: null } }],
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "vetteddeal_evaluate_deal",
        arguments: {
          purchasePrice: 500000,
          reportedSde: 200000,
          addBacks: [{ label: "Auto", amount: 5000, sourcePage: 12 }],
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "vetteddeal_evaluate_deal",
        arguments: {
          purchasePrice: 500000,
          reportedSde: 200000,
          addBacks: [{ label: "Auto", amount: 5000, riskReason: ["bad"] }],
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "vetteddeal_evaluate_deal",
        arguments: {
          purchasePrice: 500000,
          reportedSde: 200000,
          addBacks: [{ label: "Inflated", amount: 100_000_001 }],
        },
      },
    },
  ];
  const rHostile = await runStdio(
    mcpBin,
    hostileCalls.map((m) => JSON.stringify(m)).join("\n") + "\n"
  );
  assert.equal(rHostile.code, 0);
  assert.equal(rHostile.stderr, "");
  const replies = rHostile.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(replies.length, 5);
  for (const rep of replies) {
    assert.equal(rep.result.isError, true);
  }

  // 7c. Top-level try/catch in handleRawJsonText catches internal throw cleanly with -32603
  const emitted = [];
  handleRawJsonText(
    JSON.stringify({ jsonrpc: "2.0", id: "req-42", method: "ping" }),
    (resp) => emitted.push(resp),
    () => {
      throw new Error("Sensitive stack detail should never leak");
    }
  );
  assert.equal(emitted.length, 1);
  assert.deepEqual(emitted[0], {
    jsonrpc: "2.0",
    id: "req-42",
    error: { code: -32603, message: "Internal error." },
  });
});

test("8. [MCP-H2] Enforces strict JSON-RPC 2.0 / MCP protocol compliance", async () => {
  // Batch rejection via stdio
  const batchRes = await runStdio(
    mcpBin,
    JSON.stringify([
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", id: 2, method: "ping" },
    ]) + "\n"
  );
  assert.equal(batchRes.code, 0);
  const batchErr = JSON.parse(batchRes.stdout.trim());
  assert.equal(batchErr.id, null);
  assert.equal(batchErr.error.code, -32600);
  assert.match(batchErr.error.message, /batching is not supported/i);

  // Invalid id values rejected with -32600 and id: null
  for (const badId of [null, true, false, 1.5, {}, [], "x".repeat(129)]) {
    const out = processJsonRpcMessage({
      jsonrpc: "2.0",
      id: badId,
      method: "ping",
    });
    assert.equal(out.id, null);
    assert.equal(out.error.code, -32600);
  }

  // Valid string (<=128 chars) and integer ids accepted
  assert.deepEqual(
    processJsonRpcMessage({ jsonrpc: "2.0", id: "a".repeat(128), method: "ping" }),
    { jsonrpc: "2.0", id: "a".repeat(128), result: {} }
  );
  assert.deepEqual(
    processJsonRpcMessage({ jsonrpc: "2.0", id: 0, method: "ping" }),
    { jsonrpc: "2.0", id: 0, result: {} }
  );

  // Incoming responses (id + result/error, no method) are silently ignored
  assert.equal(
    processJsonRpcMessage({ jsonrpc: "2.0", id: 1, result: { ok: true } }),
    null
  );
  assert.equal(
    processJsonRpcMessage({
      jsonrpc: "2.0",
      id: "r-2",
      error: { code: -32000, message: "client error" },
    }),
    null
  );

  // Non-object params returns -32602 preserving valid id
  for (const badParams of [[], null, "str", 42, true]) {
    const out = processJsonRpcMessage({
      jsonrpc: "2.0",
      id: 77,
      method: "tools/list",
      params: badParams,
    });
    assert.equal(out.id, 77);
    assert.equal(out.error.code, -32602);
  }

  // notifications/* with id rejected with -32600 preserving valid id
  const notifWithId = processJsonRpcMessage({
    jsonrpc: "2.0",
    id: 88,
    method: "notifications/initialized",
  });
  assert.equal(notifWithId.id, 88);
  assert.equal(notifWithId.error.code, -32600);

  // Valid id preserved on invalid/empty method errors
  for (const badMethodMsg of [
    { jsonrpc: "2.0", id: 91, method: "" },
    { jsonrpc: "2.0", id: "m-92", method: "   " },
    { jsonrpc: "2.0", id: 93, method: 123 },
    { jsonrpc: "2.0", id: 94 },
  ]) {
    const out = processJsonRpcMessage(badMethodMsg);
    assert.equal(out.id, badMethodMsg.id);
    assert.equal(out.error.code, -32600);
  }
});

test("9. [MCP-M4] Rejects unknown/prototype keys and capital stack > 100% across all tools", async () => {
  // Schema checks on addBacks.items
  assert.equal(DEAL_INPUT_JSON_SCHEMA.properties.addBacks.items.additionalProperties, false);
  assert.equal(
    DEAL_INPUT_JSON_SCHEMA.properties.addBacks.items.properties.amount.maximum,
    100000000
  );

  // Raw JSON strings so JSON.parse creates own "__proto__" properties
  const rawRequests = [
    '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"vetteddeal_evaluate_deal","arguments":{"purchasePrice":500000,"reportedSde":200000,"unknownKey":1}}}',
    '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"vetteddeal_evaluate_deal","arguments":{"purchasePrice":500000,"reportedSde":200000,"__proto__":{"polluted":true}}}}',
    '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"vetteddeal_evaluate_deal","arguments":{"purchasePrice":500000,"reportedSde":200000,"addBacks":[{"label":"Auto","amount":5000,"extraField":1}]}}}',
    '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"vetteddeal_get_benchmarks","arguments":{"industry":"hvac-business-acquisition-calculator","unexpected":true}}}',
    '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"vetteddeal_get_benchmarks","arguments":{"constructor":{}}}}',
    '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"vetteddeal_batch_evaluate","arguments":{"deals":[{"purchasePrice":500000,"reportedSde":200000}],"extra":true}}}',
    '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"vetteddeal_evaluate_deal","arguments":{"purchasePrice":500000,"reportedSde":200000,"buyerEquityPct":60,"sellerStandbyNotePct":30,"sellerActiveNotePct":20}}}',
    '{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"vetteddeal_evaluate_deal","arguments":{"purchasePrice":500000,"reportedSde":200000,"sellerStandbyNotePct":95}}}',
  ];

  const res = await runStdio(mcpBin, rawRequests.join("\n") + "\n");
  assert.equal(res.code, 0);
  const replies = res.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(replies.length, 8);
  for (const rep of replies) {
    assert.equal(rep.result.isError, true);
  }
  assert.match(replies[6].result.content[0].text, /invalid_capital_stack/);
  assert.match(replies[7].result.content[0].text, /invalid_capital_stack/);

  // Exact 100% capital stack is valid
  const exact100 = validateAndEvaluatePublicDeal({
    purchasePrice: 500000,
    reportedSde: 200000,
    buyerEquityPct: 50,
    sellerStandbyNotePct: 30,
    sellerActiveNotePct: 20,
  });
  assert.equal(exact100.ok, true);
});

test("10. [MCP-M1] src/benchmarks.json is clean UTF-8 with zero mojibake", () => {
  const raw = readFileSync(benchmarksPath, "utf8");
  assert.equal(raw.includes("\u00e2\u20ac\u201d"), false, "Found mojibake em-dash (â€”)");
  assert.equal(raw.includes("\u00c2\u00a3"), false, "Found mojibake pound sign (Â£)");
  assert.equal(raw.includes("\u2014"), true, "Expected clean UTF-8 em-dash (—)");
  assert.equal(raw.includes("\u00a3"), true, "Expected clean UTF-8 pound sign (£)");

  const parsed = JSON.parse(raw);
  assert.equal(parsed.totalIndustries, 50);
  assert.equal(parsed.rows.length, 50);
  const ukRows = parsed.rows.filter((r) => r.regimeCode === "UK_CASHFLOW_DEFERRED");
  assert.ok(ukRows.length > 0);
  for (const row of ukRows) {
    assert.equal(row.currency, "£");
    assert.equal(row.regime.includes("—"), true);
  }
});
