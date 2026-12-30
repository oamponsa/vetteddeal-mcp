#!/usr/bin/env node
/**
 * VettedDeal Official Local MCP Server & CLI (v1.1.0)
 *
 * - Default (no command, `serve`, or `--stdio`): starts the self-contained local
 *   Model Context Protocol (JSON-RPC 2.0 over stdio) server.
 * - CLI subcommands (`evaluate`, `benchmarks`, `mcp-info`, `--help`): execute
 *   deterministically locally with zero network dependencies.
 */

import {
  resolveRegimeFilter,
  validateAndEvaluatePublicDeal,
} from "../src/engine.mjs";
import {
  SERVER_VERSION,
  queryBenchmarks,
  startStdioMcpServer,
} from "../src/mcp-server.mjs";

function printHelp() {
  console.log(`VettedDeal MCP Server & CLI v${SERVER_VERSION} — Small-Business Acquisition Underwriting
Website: https://vetteddeal.com | Docs: https://vetteddeal.com/docs

Usage:
  vetteddeal                     Start the local MCP stdio server (default)
  vetteddeal serve               Start the local MCP stdio server explicitly
  vetteddeal evaluate            Evaluate an acquisition deal locally against SBA/BDC/UK/AU rules
                                 Flags: --price <num> --sde <num> [--salary <num>] [--regime us|ca|uk|au]
                                        [--equity <pct>] [--standby <pct>] [--active <pct>] [--rate <pct>] [--years <num>] [--json]
  vetteddeal benchmarks          Query bundled 2026 50-industry bankability benchmarks (CC BY 4.0)
                                 Flags: [--regime us|ca|uk|au] [--industry <slug>]
  vetteddeal mcp-info            Print local stdio and hosted Streamable HTTP MCP configurations

Examples:
  node bin/mcp-server.mjs
  node bin/vetteddeal.mjs evaluate --price 1250000 --sde 435000 --salary 95000 --regime us
  node bin/vetteddeal.mjs benchmarks --regime us --industry hvac-business-acquisition-calculator`);
}

const FORBIDDEN_FLAG_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function parseFlags(args) {
  const flags = Object.create(null);
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith("--")) continue;
    const eqIdx = token.indexOf("=");
    if (eqIdx !== -1) {
      const key = token.slice(2, eqIdx);
      if (!key || FORBIDDEN_FLAG_KEYS.has(key)) continue;
      flags[key] = token.slice(eqIdx + 1);
    } else {
      const key = token.slice(2);
      const next = args[i + 1];
      const hasVal = next !== undefined && !next.startsWith("--");
      if (!key || FORBIDDEN_FLAG_KEYS.has(key)) {
        if (hasVal) i++;
        continue;
      }
      if (!hasVal) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    }
  }
  return flags;
}

function parseStrictNum(val) {
  if (typeof val !== "string") return NaN;
  const cleaned = val.replace(/[$,_\s]/g, "");
  if (!cleaned) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function parseOptionalNumFlag(flags, flagName) {
  if (flags[flagName] === undefined) return undefined;
  const parsed = parseStrictNum(flags[flagName]);
  if (!Number.isFinite(parsed)) {
    console.error(
      `Error: --${flagName} must be a valid finite number (got "${flags[flagName]}").`
    );
    process.exit(1);
  }
  return parsed;
}

function runEvaluate(flags) {
  const purchasePrice = parseStrictNum(flags.price);
  const reportedSde = parseStrictNum(flags.sde);
  if (!Number.isFinite(purchasePrice) || !Number.isFinite(reportedSde)) {
    console.error("Error: --price and --sde are required numeric values.");
    console.error(
      "Example: vetteddeal evaluate --price 1250000 --sde 435000 --salary 95000"
    );
    process.exit(1);
  }

  const regimeRaw =
    flags.regime === undefined
      ? "us"
      : typeof flags.regime === "string"
        ? flags.regime
        : "";
  const regime = resolveRegimeFilter(regimeRaw.trim().toLowerCase());
  if (!regime) {
    console.error(
      `Error: Unknown regime "${flags.regime}". Use us, ca, uk, or au.`
    );
    process.exit(1);
  }

  const ownerReplacementSalary =
    flags.salary !== undefined
      ? parseOptionalNumFlag(flags, "salary")
      : parseOptionalNumFlag(flags, "manager-salary");
  const buyerEquityPct = parseOptionalNumFlag(flags, "equity");
  const sellerStandbyNotePct = parseOptionalNumFlag(flags, "standby");
  const sellerActiveNotePct = parseOptionalNumFlag(flags, "active");
  const seniorRatePct = parseOptionalNumFlag(flags, "rate");
  const seniorYears = parseOptionalNumFlag(flags, "years");

  const result = validateAndEvaluatePublicDeal({
    purchasePrice,
    reportedSde,
    regime,
    ...(ownerReplacementSalary !== undefined ? { ownerReplacementSalary } : {}),
    ...(buyerEquityPct !== undefined ? { buyerEquityPct } : {}),
    ...(sellerStandbyNotePct !== undefined ? { sellerStandbyNotePct } : {}),
    ...(sellerActiveNotePct !== undefined ? { sellerActiveNotePct } : {}),
    ...(seniorRatePct !== undefined ? { seniorRatePct } : {}),
    ...(seniorYears !== undefined ? { seniorYears } : {}),
    ...(typeof flags.name === "string" ? { dealName: flags.name } : {}),
  });

  if (!result.ok) {
    console.error(JSON.stringify(result, null, 2));
    process.exit(1);
  }

  if (flags.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const ev = result.evaluation;
  const sym = ev.currencySymbol || "$";
  console.log(
    `\nVettedDeal Deterministic Underwriting Result (${ev.regimeLabel})`
  );
  console.log(`Verdict:              ${ev.verdict}`);
  console.log(
    `Bankable DSCR:        ${ev.dscr.toFixed(2)}x (Min required: ${ev.minDscrRequired.toFixed(2)}x)`
  );
  console.log(`Stressed DSCR (-15%): ${ev.stressedDscr.toFixed(2)}x`);
  console.log(
    `Bankable EBITDA:      ${sym}${Math.round(ev.bankableEbitda).toLocaleString("en-US")}/yr`
  );
  console.log(
    `Max Bank-Safe Offer:  ${sym}${Math.round(ev.maxSafePurchasePrice).toLocaleString("en-US")}`
  );
  console.log(
    `Annual Debt Service:  ${sym}${Math.round(ev.totalAnnualDebtService).toLocaleString("en-US")}/yr`
  );
  console.log(`Full Calculator:      https://vetteddeal.com/#workbench\n`);
}

function runBenchmarks(flags) {
  const res = queryBenchmarks({
    industry: typeof flags.industry === "string" ? flags.industry : "",
    regime: typeof flags.regime === "string" ? flags.regime : "",
  });
  if (!res.ok) {
    console.error(JSON.stringify(res, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(res.data, null, 2));
}

function runMcpInfo() {
  console.log(
    JSON.stringify(
      {
        localStdio: {
          mcpServers: {
            vetteddeal: {
              command: "node",
              args: ["./bin/mcp-server.mjs"],
            },
          },
        },
        hostedStreamableHttp: {
          mcpServers: {
            vetteddeal: {
              type: "streamable-http",
              url: "https://vetteddeal.com/mcp",
            },
          },
        },
      },
      null,
      2
    )
  );
}

const [, , command, ...rest] = process.argv;
const flags = parseFlags(rest);

if (!command || command === "serve" || command === "--stdio") {
  startStdioMcpServer();
} else if (command === "--help" || command === "-h" || command === "help") {
  printHelp();
} else if (command === "evaluate") {
  runEvaluate(flags);
} else if (command === "benchmarks") {
  runBenchmarks(flags);
} else if (command === "mcp-info") {
  runMcpInfo();
} else {
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}
