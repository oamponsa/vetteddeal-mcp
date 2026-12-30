/**
 * VettedDeal Acquisition Underwriting — Self-Contained Local MCP Server (v1.1.0)
 *
 * Implements Model Context Protocol (JSON-RPC 2.0 over stdio) completely locally
 * in Node.js with zero runtime dependencies, zero required API keys, and zero
 * external network calls required for discovery OR deterministic tool execution.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  DEAL_INPUT_ALLOWED_KEYS,
  PUBLIC_API_VERSION,
  SITE_ORIGIN,
  VALID_COUNTRY_REGIMES,
  VALID_OWNERSHIP_TYPES,
  evaluatePublicDealBatch,
  findDisallowedKey,
  isPlainObject,
  resolveRegimeFilter,
  validateAndEvaluatePublicDeal,
} from "./engine.mjs";

export const SERVER_VERSION = "1.1.0";
export const MAX_HEADER_BYTES = 8 * 1024;
export const MAX_MESSAGE_BYTES = 1 * 1024 * 1024;

export const BENCHMARKS_ALLOWED_KEYS = new Set(["industry", "regime"]);
export const BATCH_EVALUATE_ALLOWED_KEYS = new Set(["deals"]);

export const SUPPORTED_PROTOCOL_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
];
export const DEFAULT_PROTOCOL_VERSION = "2025-11-25";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENCHMARKS_DATA = JSON.parse(
  readFileSync(path.join(__dirname, "benchmarks.json"), "utf8")
);
const BENCHMARK_ROWS = Array.isArray(BENCHMARKS_DATA.rows)
  ? BENCHMARKS_DATA.rows
  : [];

export const DEAL_INPUT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["purchasePrice", "reportedSde"],
  properties: {
    dealName: {
      type: "string",
      description: "Optional business or project label.",
    },
    industry: {
      type: "string",
      description: "Optional industry label (e.g. HVAC, Plumbing, Dental).",
    },
    regime: {
      type: "string",
      enum: VALID_COUNTRY_REGIMES,
      default: "US_SBA_SOP_50_10_8_1",
      description:
        "Lending rulebook: US SBA 7(a) SOP 50 10 8.1 (Oct 1, 2026), Canada BDC/VTB, UK Cashflow, or Australia Commercial.",
    },
    ownershipType: {
      type: "string",
      enum: VALID_OWNERSHIP_TYPES,
      default: "INITIAL_ACQUISITION",
      description:
        "Acquisition ownership structure: initial acquisition, business expansion, owner buyout, or ESOP.",
    },
    purchasePrice: {
      type: "number",
      minimum: 10000,
      maximum: 500000000,
      description: "Asking or proposed acquisition purchase price.",
    },
    reportedSde: {
      type: "number",
      minimum: 1000,
      maximum: 500000000,
      description: "Seller Discretionary Earnings (annual cash flow).",
    },
    appraisedValuation: {
      type: "number",
      minimum: 0,
      maximum: 500000000,
      description:
        "Independent business appraisal value (defaults to purchasePrice).",
    },
    historicalRevenue: {
      type: "number",
      minimum: 0,
      maximum: 1000000000,
      description:
        "Annual historical gross revenue (used for downside stress testing).",
    },
    ownerReplacementSalary: {
      type: "number",
      minimum: 0,
      maximum: 50000000,
      default: 0,
      description:
        "Fair-market annual salary to replace a full-time owner-operator.",
    },
    workingCapitalInjection: {
      type: "number",
      minimum: 0,
      maximum: 100000000,
      default: 0,
      description: "Working capital financed or injected at closing.",
    },
    closingCosts: {
      type: "number",
      minimum: 0,
      maximum: 50000000,
      default: 0,
      description: "Estimated transaction and lender closing costs.",
    },
    buyerEquityPct: {
      type: "number",
      minimum: 0,
      maximum: 100,
      default: 10,
      description: "Buyer cash equity injection as % of total project cost.",
    },
    sellerStandbyNotePct: {
      type: "number",
      minimum: 0,
      maximum: 100,
      default: 0,
      description:
        "Seller standby note as % of total project cost (counts up to 5% toward SBA equity only on full 10-year standby).",
    },
    sellerStandbyYears: {
      type: "number",
      minimum: 1,
      maximum: 30,
      default: 10,
      description: "Standby note term in years.",
    },
    sellerStandbyRatePct: {
      type: "number",
      minimum: 0,
      maximum: 30,
      default: 6,
      description: "Annual interest rate (%) on seller standby note.",
    },
    sellerActiveNotePct: {
      type: "number",
      minimum: 0,
      maximum: 100,
      default: 0,
      description:
        "Actively amortizing seller note as % of total project cost.",
    },
    sellerActiveYears: {
      type: "number",
      minimum: 1,
      maximum: 30,
      default: 5,
      description: "Active seller note amortization term in years.",
    },
    sellerActiveRatePct: {
      type: "number",
      minimum: 0,
      maximum: 30,
      default: 6.5,
      description: "Annual interest rate (%) on active seller note.",
    },
    seniorRatePct: {
      type: "number",
      minimum: 0,
      maximum: 35,
      default: 10.5,
      description: "Annual interest rate (%) on senior acquisition loan.",
    },
    seniorYears: {
      type: "number",
      minimum: 1,
      maximum: 30,
      default: 10,
      description: "Senior loan amortization term in years.",
    },
    contributionMarginPct: {
      type: "number",
      minimum: 0,
      maximum: 1,
      default: 0.35,
      description: "Contribution margin ratio (0.0 to 1.0) for stress testing.",
    },
    stressRevenueDropPct: {
      type: "number",
      minimum: 0,
      maximum: 0.8,
      default: 0.15,
      description:
        "Post-close revenue drop ratio (0.0 to 0.8, e.g. 0.15 = -15%) for stressed DSCR.",
    },
    reliesOnProjections: {
      type: "boolean",
      default: false,
      description:
        "Whether deal requires future projections to clear DSCR (banned under Oct 1, 2026 SBA SOP 50 10 8.1).",
    },
    sellerRolloverPct: {
      type: "number",
      minimum: 0,
      maximum: 99,
      default: 0,
      description: "Percentage of equity retained by seller after closing.",
    },
    dealStructureType: {
      type: "string",
      enum: ["asset", "stock"],
      default: "asset",
      description: "Asset purchase vs. stock/unit purchase structure.",
    },
    buyerAnnualPersonalDebt: {
      type: "number",
      minimum: 0,
      maximum: 50000000,
      default: 0,
      description:
        "Optional annual personal debt payments for Global DSCR check.",
    },
    buyerOutsideIncome: {
      type: "number",
      minimum: 0,
      maximum: 50000000,
      default: 0,
      description:
        "Optional outside recurring household income for Global DSCR check.",
    },
    addBacks: {
      type: "array",
      maxItems: 50,
      description:
        "Optional list of seller add-backs with underwriter decision (accept, haircut_50, reject).",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "amount"],
        properties: {
          id: { type: "string" },
          label: { type: "string" },
          amount: { type: "number", minimum: 0, maximum: 100000000 },
          sellerNote: { type: "string" },
          sourcePage: { type: "string" },
          risk: { type: "string", enum: ["low", "medium", "high"] },
          riskReason: { type: "string" },
          decision: {
            type: "string",
            enum: ["accept", "haircut_50", "reject"],
          },
        },
      },
    },
  },
};

export const MCP_TOOLS = [
  {
    name: "vetteddeal_evaluate_deal",
    title: "Evaluate Small-Business Acquisition Deal",
    description:
      "Deterministically evaluates a small-business acquisition asking price, SDE, replacement manager salary, down payment, and seller standby note under US SBA 7(a) SOP 50 10 8.1 (Oct 1, 2026), Canada BDC/VTB, UK Cashflow, or Australia Commercial rules. Returns exact DSCR, stressed DSCR, bankable EBITDA, max bank-safe purchase price, annual/monthly debt service, verdict, and rule checks.",
    inputSchema: DEAL_INPUT_JSON_SCHEMA,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "vetteddeal_get_benchmarks",
    title: "Get 2026 Acquisition Bankability Benchmarks",
    description:
      "Retrieves VettedDeal's 2026 deterministic bankability benchmarks across 50 small-business acquisition industries (DSCR, stressed DSCR, bankable EBITDA, multiples, max safe offer price, and verdict), with optional industry slug or lending regime filter.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        industry: {
          type: "string",
          description:
            "Optional industry calculator slug (e.g. 'hvac-business-acquisition-calculator'). Omit to list all 50 industries.",
        },
        regime: {
          type: "string",
          enum: VALID_COUNTRY_REGIMES,
          description:
            "Optional lending rulebook filter (US_SBA_SOP_50_10_8_1, CA_BDC_VTB, UK_CASHFLOW_DEFERRED, AU_COMMERCIAL_VENDOR).",
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "vetteddeal_batch_evaluate",
    title: "Batch Evaluate Acquisition Deals (1–20)",
    description:
      "Evaluates 1 to 20 small-business acquisition deals in one bulk deterministic call, returns GREEN/YELLOW/RED summary counts, and sorts results by bankability verdict and DSCR.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["deals"],
      properties: {
        deals: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          description:
            "Array of 1 to 20 acquisition deal objects, each requiring purchasePrice (>= 10000) and reportedSde (>= 1000).",
          items: DEAL_INPUT_JSON_SCHEMA,
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

function toolSuccess(result) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(result, null, 2),
      },
    ],
    structuredContent: result,
    isError: false,
  };
}

function toolFailure(code, detail, resolution) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            error: code,
            detail,
            resolution,
            docs: `${SITE_ORIGIN}/docs#mcp-server`,
          },
          null,
          2
        ),
      },
    ],
    isError: true,
  };
}

export function queryBenchmarks({ industry = "", regime = "" } = {}) {
  const rawIndustry =
    typeof industry === "string"
      ? industry.trim().toLowerCase().slice(0, 120)
      : "";
  const rawRegime =
    typeof regime === "string" ? regime.trim().slice(0, 64) : "";

  let resolvedRegime = null;
  if (rawRegime) {
    resolvedRegime = resolveRegimeFilter(rawRegime);
    if (!resolvedRegime) {
      return {
        ok: false,
        code: "invalid_regime",
        detail: `Unrecognized lending regime '${rawRegime}'.`,
        hint: `Use one of: ${VALID_COUNTRY_REGIMES.join(", ")} (or shorthand us, ca, uk, au).`,
      };
    }
  }

  let rows = BENCHMARK_ROWS;
  if (rawIndustry) {
    const matched = rows.find((r) => r.slug === rawIndustry);
    if (!matched) {
      return {
        ok: false,
        code: "industry_not_found",
        detail: `No benchmark industry matched slug '${rawIndustry}'.`,
        hint: "Call vetteddeal_get_benchmarks with no industry argument to list all 50 valid slugs.",
      };
    }
    rows = [matched];
  }

  if (resolvedRegime) {
    rows = rows.filter((r) => r.regimeCode === resolvedRegime);
    if (rawIndustry && rows.length === 0) {
      return {
        ok: false,
        code: "industry_not_found",
        detail: `Industry slug '${rawIndustry}' does not belong to regime '${resolvedRegime}'.`,
        hint: "Omit 'regime' or query vetteddeal_get_benchmarks without filters.",
      };
    }
  }

  return {
    ok: true,
    data: {
      apiVersion: PUBLIC_API_VERSION,
      dataset: "VettedDeal 2026 Small Business Bankability Benchmark Report",
      publishedBy: `VettedDeal (${SITE_ORIGIN})`,
      license: "CC BY 4.0",
      filters: {
        industry: rawIndustry || null,
        regime: resolvedRegime,
      },
      totalIndustries: rows.length,
      rows,
    },
  };
}

export function executeLocalMcpTool(toolName, rawArgs) {
  const args = rawArgs === undefined ? {} : rawArgs;

  if (toolName === "vetteddeal_evaluate_deal") {
    if (!isPlainObject(args)) {
      return {
        found: true,
        payload: toolFailure(
          "invalid_payload",
          "Arguments for vetteddeal_evaluate_deal must be a JSON object.",
          "Provide an object containing numeric 'purchasePrice' (>= 10000) and 'reportedSde' (>= 1000)."
        ),
      };
    }
    const badDealKey = findDisallowedKey(args, DEAL_INPUT_ALLOWED_KEYS);
    if (badDealKey !== null) {
      return {
        found: true,
        payload: toolFailure(
          "unknown_field",
          `Unexpected or disallowed argument '${badDealKey}' for vetteddeal_evaluate_deal.`,
          "Remove unknown properties; only documented acquisition underwriting fields are accepted."
        ),
      };
    }
    const evaluated = validateAndEvaluatePublicDeal(args);
    if (!evaluated.ok) {
      return {
        found: true,
        payload: toolFailure(evaluated.code, evaluated.detail, evaluated.hint),
      };
    }
    return {
      found: true,
      payload: toolSuccess({
        apiVersion: PUBLIC_API_VERSION,
        executionMode: "local-deterministic",
        zeroRetention: true,
        disclaimer:
          "Deterministic mathematical modeling only — not legal, tax, CPA, or bank lending advice.",
        input: evaluated.input,
        evaluation: evaluated.evaluation,
      }),
    };
  }

  if (toolName === "vetteddeal_get_benchmarks") {
    if (!isPlainObject(args)) {
      return {
        found: true,
        payload: toolFailure(
          "invalid_arguments",
          "Arguments for vetteddeal_get_benchmarks must be an object.",
          "Pass {} to list all 50 industries, or provide optional 'industry' slug and/or 'regime'."
        ),
      };
    }
    const badBenchKey = findDisallowedKey(args, BENCHMARKS_ALLOWED_KEYS);
    if (badBenchKey !== null) {
      return {
        found: true,
        payload: toolFailure(
          "unknown_field",
          `Unexpected or disallowed argument '${badBenchKey}' for vetteddeal_get_benchmarks.`,
          "Only optional 'industry' and 'regime' arguments are accepted."
        ),
      };
    }
    if (args.industry !== undefined && typeof args.industry !== "string") {
      return {
        found: true,
        payload: toolFailure(
          "invalid_arguments",
          "'industry' must be a string slug when provided.",
          "Pass an industry calculator slug string (e.g. 'hvac-business-acquisition-calculator') or omit 'industry'."
        ),
      };
    }
    if (args.regime !== undefined && typeof args.regime !== "string") {
      return {
        found: true,
        payload: toolFailure(
          "invalid_arguments",
          "'regime' must be a string when provided.",
          `Use one of: ${VALID_COUNTRY_REGIMES.join(", ")} (or shorthand us, ca, uk, au).`
        ),
      };
    }

    const queried = queryBenchmarks({
      industry: args.industry,
      regime: args.regime,
    });
    if (!queried.ok) {
      return {
        found: true,
        payload: toolFailure(queried.code, queried.detail, queried.hint),
      };
    }
    return { found: true, payload: toolSuccess(queried.data) };
  }

  if (toolName === "vetteddeal_batch_evaluate") {
    if (!isPlainObject(args)) {
      return {
        found: true,
        payload: toolFailure(
          "invalid_deals_batch",
          "Arguments for vetteddeal_batch_evaluate must be a JSON object with a 'deals' array.",
          'Pass { "deals": [ { "purchasePrice": 1200000, "reportedSde": 400000 } ] } with 1-20 items.'
        ),
      };
    }
    const badBatchKey = findDisallowedKey(args, BATCH_EVALUATE_ALLOWED_KEYS);
    if (badBatchKey !== null) {
      return {
        found: true,
        payload: toolFailure(
          "unknown_field",
          `Unexpected or disallowed argument '${badBatchKey}' for vetteddeal_batch_evaluate.`,
          "Only the required 'deals' array argument is accepted."
        ),
      };
    }
    if (
      !Array.isArray(args.deals) ||
      args.deals.length < 1 ||
      args.deals.length > 20
    ) {
      return {
        found: true,
        payload: toolFailure(
          "invalid_deals_batch",
          "'deals' must be a non-empty array of 1 to 20 acquisition deal objects.",
          'Pass { "deals": [ { "purchasePrice": 1200000, "reportedSde": 400000 } ] } with 1-20 items.'
        ),
      };
    }

    const batch = evaluatePublicDealBatch(args.deals);
    if (!batch.ok) {
      return {
        found: true,
        payload: toolFailure(batch.code, batch.detail, batch.hint),
      };
    }

    return {
      found: true,
      payload: toolSuccess({
        apiVersion: PUBLIC_API_VERSION,
        executionMode: "local-deterministic",
        zeroRetention: true,
        disclaimer:
          "Deterministic mathematical modeling only — not legal, tax, CPA, or bank lending advice.",
        totalEvaluated: batch.totalEvaluated,
        summary: batch.summary,
        results: batch.results,
      }),
    };
  }

  return { found: false };
}

export function isValidJsonRpcId(id) {
  return (
    (typeof id === "string" && id.length <= 128) ||
    (typeof id === "number" && Number.isInteger(id))
  );
}

export function processJsonRpcMessage(msg) {
  if (Array.isArray(msg)) {
    return {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32600,
        message: "JSON-RPC batching is not supported by this MCP server.",
      },
    };
  }

  if (!isPlainObject(msg) || msg.jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32600,
        message: "Invalid Request: expected JSON-RPC 2.0 object.",
      },
    };
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, "id");
  if (hasId && !isValidJsonRpcId(msg.id)) {
    return {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32600,
        message:
          "Invalid Request: 'id' must be a string (<= 128 chars) or integer.",
      },
    };
  }

  const id = hasId ? msg.id : undefined;
  const hasMethod = Object.prototype.hasOwnProperty.call(msg, "method");
  const hasResultOrError =
    Object.prototype.hasOwnProperty.call(msg, "result") ||
    Object.prototype.hasOwnProperty.call(msg, "error");

  // Silently ignore incoming JSON-RPC responses without a method.
  if (hasId && !hasMethod && hasResultOrError) {
    return null;
  }

  if (typeof msg.method !== "string" || !msg.method.trim()) {
    return {
      jsonrpc: "2.0",
      id: hasId ? id : null,
      error: {
        code: -32600,
        message:
          "Invalid Request: expected JSON-RPC 2.0 object with non-empty string 'method'.",
      },
    };
  }

  const method = msg.method.trim();

  if (method.startsWith("notifications/")) {
    if (hasId) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32600,
          message:
            "Invalid Request: notification methods must not include an 'id'.",
        },
      };
    }
    return null;
  }

  // Notifications without an id MUST NOT produce a response.
  if (!hasId) {
    return null;
  }

  if (msg.params !== undefined && !isPlainObject(msg.params)) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32602,
        message: "Invalid params: 'params' must be a JSON object.",
      },
    };
  }

  const params = msg.params ?? {};

  if (method === "initialize") {
    const requestedVersion =
      typeof params.protocolVersion === "string"
        ? params.protocolVersion.trim()
        : "";
    const negotiatedVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(
      requestedVersion
    )
      ? requestedVersion
      : DEFAULT_PROTOCOL_VERSION;

    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: negotiatedVersion,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: "vetteddeal-underwriting-mcp",
          title: "VettedDeal Acquisition Underwriting MCP",
          version: SERVER_VERSION,
          websiteUrl: SITE_ORIGIN,
          icons: [
            {
              src: `${SITE_ORIGIN}/images/app-icon-512.png`,
              mimeType: "image/png",
              sizes: ["512x512"],
            },
          ],
        },
        instructions:
          "VettedDeal executes 100% local, deterministic, zero-retention small-business acquisition underwriting tools across US SBA 7(a) SOP 50 10 8.1 (Oct 1, 2026), Canada BDC/VTB, UK Cashflow, and Australia Commercial rules. Outputs are mathematical modeling only and not legal, tax, CPA, or lending advice.",
      },
    };
  }

  if (method === "ping" || method === "logging/setLevel") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }

  if (method === "resources/list") {
    return { jsonrpc: "2.0", id, result: { resources: [] } };
  }

  if (method === "resources/templates/list") {
    return { jsonrpc: "2.0", id, result: { resourceTemplates: [] } };
  }

  if (method === "prompts/list") {
    return { jsonrpc: "2.0", id, result: { prompts: [] } };
  }

  if (method === "tools/call") {
    const toolName =
      typeof params.name === "string" ? params.name.trim().slice(0, 120) : "";
    if (!toolName) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32602,
          message: "Invalid params: 'name' string is required for tools/call.",
        },
      };
    }

    const execution = executeLocalMcpTool(toolName, params.arguments);
    if (!execution.found) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32602,
          message: `Unknown tool '${toolName}'. Call tools/list to discover supported read-only underwriting tools.`,
        },
      };
    }

    return { jsonrpc: "2.0", id, result: execution.payload };
  }

  return {
    jsonrpc: "2.0",
    id,
    error: {
      code: -32601,
      message: `Method not found: '${method}'. Supported methods: initialize, notifications/initialized, ping, tools/list, tools/call, resources/list, prompts/list.`,
    },
  };
}

export function handleRawJsonText(
  rawText,
  emit,
  processor = processJsonRpcMessage
) {
  const trimmed = rawText.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    emit({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32700,
        message: `Parse error: ${err instanceof Error ? err.message : "Invalid JSON"}`,
      },
    });
    return;
  }

  if (Array.isArray(parsed)) {
    emit({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32600,
        message: "JSON-RPC batching is not supported by this MCP server.",
      },
    });
    return;
  }

  const safeId =
    isPlainObject(parsed) &&
    Object.prototype.hasOwnProperty.call(parsed, "id") &&
    isValidJsonRpcId(parsed.id)
      ? parsed.id
      : null;

  try {
    emit(processor(parsed));
  } catch {
    emit({
      jsonrpc: "2.0",
      id: safeId,
      error: {
        code: -32603,
        message: "Internal error.",
      },
    });
  }
}

export function startStdioMcpServer() {
  process.stdout.on("error", (err) => {
    if (err && err.code === "EPIPE") process.exit(0);
  });

  const HEADER_PREFIX_RE = /^(?:Content-Length|Content-Type):/i;
  let buffer = Buffer.alloc(0);
  let closed = false;

  const emit = (response) => {
    if (!closed && response !== null && response !== undefined) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  };

  const failAndClose = (response) => {
    if (closed) return;
    closed = true;
    buffer = Buffer.alloc(0);
    process.stdin.pause();
    process.stdin.destroy();
    process.stdout.write(`${JSON.stringify(response)}\n`, () => {
      process.exit(0);
    });
  };

  const handleRawJson = (rawText) => handleRawJsonText(rawText, emit);

  const drainBuffer = () => {
    while (!closed && buffer.length > 0) {
      let start = 0;
      while (
        start < buffer.length &&
        (buffer[start] === 0x0a ||
          buffer[start] === 0x0d ||
          buffer[start] === 0x20 ||
          buffer[start] === 0x09)
      ) {
        start++;
      }
      if (start > 0) {
        buffer = buffer.subarray(start);
      }
      if (buffer.length === 0) break;

      const prefix = buffer
        .subarray(0, Math.min(32, buffer.length))
        .toString("ascii");
      if (HEADER_PREFIX_RE.test(prefix)) {
        const searchLimit = Math.min(buffer.length, MAX_HEADER_BYTES);
        const headerSlice = buffer.subarray(0, searchLimit);
        const crlfIdx = headerSlice.indexOf("\r\n\r\n");
        const lfIdx = headerSlice.indexOf("\n\n");
        let headerEnd = -1;
        let sepLen = 0;
        if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
          headerEnd = crlfIdx;
          sepLen = 4;
        } else if (lfIdx !== -1) {
          headerEnd = lfIdx;
          sepLen = 2;
        }

        if (headerEnd === -1) {
          if (buffer.length >= MAX_HEADER_BYTES) {
            failAndClose({
              jsonrpc: "2.0",
              id: null,
              error: {
                code: -32600,
                message: "Message exceeds maximum size limit.",
              },
            });
            return;
          }
          break;
        }

        const headerStr = buffer.subarray(0, headerEnd).toString("ascii");
        const headerLines = headerStr.split(/\r?\n/);
        let contentLengthRaw = null;
        let malformedHeader = false;
        for (const line of headerLines) {
          const colonIdx = line.indexOf(":");
          if (colonIdx === -1) {
            malformedHeader = true;
            break;
          }
          const headerName = line.slice(0, colonIdx).trim().toLowerCase();
          const headerVal = line.slice(colonIdx + 1).trim();
          if (!headerName) {
            malformedHeader = true;
            break;
          }
          if (headerName === "content-length") {
            if (contentLengthRaw !== null) {
              malformedHeader = true;
              break;
            }
            contentLengthRaw = headerVal;
          }
        }

        if (
          malformedHeader ||
          contentLengthRaw === null ||
          !/^\d+$/.test(contentLengthRaw)
        ) {
          failAndClose({
            jsonrpc: "2.0",
            id: null,
            error: {
              code: -32600,
              message: "Invalid Request: malformed Content-Length header.",
            },
          });
          return;
        }

        const contentLength = Number(contentLengthRaw);
        if (!Number.isSafeInteger(contentLength) || contentLength <= 0) {
          failAndClose({
            jsonrpc: "2.0",
            id: null,
            error: {
              code: -32600,
              message: "Invalid Request: invalid Content-Length value.",
            },
          });
          return;
        }
        if (contentLength > MAX_MESSAGE_BYTES) {
          failAndClose({
            jsonrpc: "2.0",
            id: null,
            error: {
              code: -32600,
              message: "Message exceeds maximum size limit.",
            },
          });
          return;
        }

        const bodyStart = headerEnd + sepLen;
        if (buffer.length < bodyStart + contentLength) break;

        const body = buffer
          .subarray(bodyStart, bodyStart + contentLength)
          .toString("utf8");
        buffer = buffer.subarray(bodyStart + contentLength);
        handleRawJson(body);
        continue;
      }

      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx === -1) {
        if (buffer.length > MAX_MESSAGE_BYTES) {
          failAndClose({
            jsonrpc: "2.0",
            id: null,
            error: {
              code: -32600,
              message: "Message exceeds maximum size limit.",
            },
          });
          return;
        }
        break;
      }
      if (nlIdx > MAX_MESSAGE_BYTES) {
        failAndClose({
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32600,
            message: "Message exceeds maximum size limit.",
          },
        });
        return;
      }
      const line = buffer.subarray(0, nlIdx).toString("utf8");
      buffer = buffer.subarray(nlIdx + 1);
      handleRawJson(line);
    }
  };

  process.stdin.on("data", (chunk) => {
    if (closed) return;
    const bufChunk = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(String(chunk), "utf8");
    if (
      buffer.length + bufChunk.length >
      MAX_MESSAGE_BYTES + MAX_HEADER_BYTES
    ) {
      failAndClose({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: "Message exceeds maximum size limit.",
        },
      });
      return;
    }
    buffer =
      buffer.length === 0 ? bufChunk : Buffer.concat([buffer, bufChunk]);
    if (buffer.length > MAX_MESSAGE_BYTES + MAX_HEADER_BYTES) {
      failAndClose({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: "Message exceeds maximum size limit.",
        },
      });
      return;
    }
    drainBuffer();
  });

  process.stdin.on("end", () => {
    if (closed) return;
    if (buffer.length > 0) {
      const trimmed = buffer.toString("utf8").trim();
      buffer = Buffer.alloc(0);
      if (trimmed.length > 0) {
        if (HEADER_PREFIX_RE.test(trimmed)) {
          emit({
            jsonrpc: "2.0",
            id: null,
            error: {
              code: -32600,
              message:
                "Invalid Request: truncated Content-Length framed message.",
            },
          });
        } else if (Buffer.byteLength(trimmed, "utf8") > MAX_MESSAGE_BYTES) {
          emit({
            jsonrpc: "2.0",
            id: null,
            error: {
              code: -32600,
              message: "Message exceeds maximum size limit.",
            },
          });
        } else {
          handleRawJson(trimmed);
        }
      }
    }
    closed = true;
    process.stdout.write("", () => process.exit(0));
  });

  process.on("SIGINT", () => process.exit(0));
  process.on("SIGTERM", () => process.exit(0));
}
