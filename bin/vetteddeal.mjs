#!/usr/bin/env node
/**
 * VettedDeal (Vetted Deal) Official Open-Source CLI
 * Zero-dependency client calling VettedDeal's public, zero-auth, read-only
 * deterministic underwriting API (https://vetteddeal.com/api/v1/*).
 *
 * Usage:
 *   vetteddeal evaluate --price 1250000 --sde 435000 --salary 95000 [--regime us|ca|uk|au] [--equity 10] [--standby 5] [--json]
 *   vetteddeal benchmarks [--regime us|ca|uk|au] [--industry hvac-business-acquisition-calculator] [--format json|csv]
 *   vetteddeal mcp-info
 */

const API_BASE = "https://vetteddeal.com";

const REGIME_MAP = new Map([
  ["us", "US_SBA_SOP_50_10_8_1"],
  ["sba", "US_SBA_SOP_50_10_8_1"],
  ["us_sba_sop_50_10_8_1", "US_SBA_SOP_50_10_8_1"],
  ["ca", "CA_BDC_VTB"],
  ["canada", "CA_BDC_VTB"],
  ["bdc", "CA_BDC_VTB"],
  ["ca_bdc_vtb", "CA_BDC_VTB"],
  ["uk", "UK_CASHFLOW_DEFERRED"],
  ["uk_cashflow_deferred", "UK_CASHFLOW_DEFERRED"],
  ["au", "AU_COMMERCIAL_VENDOR"],
  ["australia", "AU_COMMERCIAL_VENDOR"],
  ["au_commercial_vendor", "AU_COMMERCIAL_VENDOR"],
]);

function printHelp() {
  console.log(`VettedDeal CLI v1.0.0 — Small-Business Acquisition & SBA 7(a) Underwriting
Website: https://vetteddeal.com | Docs: https://vetteddeal.com/docs | MCP: https://vetteddeal.com/mcp

Commands:
  evaluate    Check if a small-business asking price clears bank DSCR & SBA/BDC rules
              Flags: --price <num> --sde <num> [--salary <num>] [--regime us|ca|uk|au]
                     [--equity <pct>] [--standby <pct>] [--active <pct>] [--rate <pct>] [--years <num>] [--json]

  benchmarks  Fetch 2026 50-industry bankability benchmarks (US SBA, Canada BDC, UK, AU)
              Flags: [--regime us|ca|uk|au] [--industry <slug>] [--format json|csv]

  mcp-info    Print Claude Desktop / Cursor / Windsurf MCP configuration for https://vetteddeal.com/mcp

Examples:
  vetteddeal evaluate --price 1250000 --sde 435000 --salary 95000 --regime us
  vetteddeal benchmarks --regime us --industry hvac-business-acquisition-calculator
  vetteddeal mcp-info`);
}

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith("--")) continue;
    const eqIdx = token.indexOf("=");
    if (eqIdx !== -1) {
      flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
    } else {
      const next = args[i + 1];
      if (!next || next.startsWith("--")) {
        flags[token.slice(2)] = true;
      } else {
        flags[token.slice(2)] = next;
        i++;
      }
    }
  }
  return flags;
}

function parseNum(val, fallback) {
  if (val === undefined || val === true) return fallback;
  const n = Number(String(val).replace(/[$,_\s]/g, ""));
  return Number.isFinite(n) ? n : fallback;
}

async function runEvaluate(flags) {
  const purchasePrice = parseNum(flags.price, NaN);
  const reportedSde = parseNum(flags.sde, NaN);
  if (!Number.isFinite(purchasePrice) || !Number.isFinite(reportedSde)) {
    console.error("Error: --price and --sde are required numeric values.");
    console.error("Example: vetteddeal evaluate --price 1250000 --sde 435000 --salary 95000");
    process.exit(1);
  }

  const regimeKey = String(flags.regime || "us").trim().toLowerCase();
  const regime = REGIME_MAP.get(regimeKey);
  if (!regime) {
    console.error(`Error: Unknown regime "${flags.regime}". Use us, ca, uk, or au.`);
    process.exit(1);
  }

  const salaryFlag = flags.salary !== undefined ? flags.salary : flags["manager-salary"];
  const payload = {
    purchasePrice,
    reportedSde,
    regime,
    ...(salaryFlag !== undefined ? { ownerReplacementSalary: parseNum(salaryFlag, 85000) } : {}),
    ...(flags.equity !== undefined ? { buyerEquityPct: parseNum(flags.equity, 10) } : {}),
    ...(flags.standby !== undefined ? { sellerStandbyNotePct: parseNum(flags.standby, 0) } : {}),
    ...(flags.active !== undefined ? { sellerActiveNotePct: parseNum(flags.active, 0) } : {}),
    ...(flags.rate !== undefined ? { seniorRatePct: parseNum(flags.rate, 10.5) } : {}),
    ...(flags.years !== undefined ? { seniorYears: parseNum(flags.years, 10) } : {}),
    ...(typeof flags.name === "string" ? { dealName: flags.name } : {}),
  };

  const res = await fetch(`${API_BASE}/api/v1/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  if (!res.ok) {
    console.error(JSON.stringify(data, null, 2));
    process.exit(1);
  }

  if (flags.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  const ev = data.evaluation;
  const sym = ev.currencySymbol || "$";
  console.log(`\nVettedDeal Deterministic Underwriting Result (${ev.regimeLabel})`);
  console.log(`Verdict:              ${ev.verdict}`);
  console.log(`Bankable DSCR:        ${ev.dscr.toFixed(2)}x (Min required: ${ev.minDscrRequired.toFixed(2)}x)`);
  console.log(`Stressed DSCR (-15%): ${ev.stressedDscr.toFixed(2)}x`);
  console.log(`Bankable EBITDA:      ${sym}${Math.round(ev.bankableEbitda).toLocaleString("en-US")}/yr`);
  console.log(`Max Bank-Safe Offer:  ${sym}${Math.round(ev.maxSafePurchasePrice).toLocaleString("en-US")}`);
  console.log(`Annual Debt Service:  ${sym}${Math.round(ev.totalAnnualDebtService).toLocaleString("en-US")}/yr`);
  console.log(`Full Calculator:      https://vetteddeal.com/#workbench\n`);
}

async function runBenchmarks(flags) {
  const qs = new URLSearchParams();
  if (typeof flags.regime === "string") qs.set("regime", flags.regime);
  if (typeof flags.industry === "string") qs.set("industry", flags.industry);
  if (typeof flags.format === "string") qs.set("format", flags.format);

  const url = `${API_BASE}/api/v1/benchmarks${qs.toString() ? `?${qs.toString()}` : ""}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  if (!res.ok) {
    console.error(text);
    process.exit(1);
  }
  console.log(text);
}

function runMcpInfo() {
  console.log(
    JSON.stringify(
      {
        mcpServers: {
          vetteddeal: {
            type: "streamable-http",
            url: "https://vetteddeal.com/mcp",
          },
        },
        discovery: {
          serverCard: "https://vetteddeal.com/.well-known/mcp/server-card.json",
          openApi: "https://vetteddeal.com/openapi.json",
          docs: "https://vetteddeal.com/docs",
        },
      },
      null,
      2
    )
  );
}

const [, , command, ...rest] = process.argv;
const flags = parseFlags(rest);

if (!command || command === "--help" || command === "-h" || command === "help") {
  printHelp();
} else if (command === "evaluate") {
  runEvaluate(flags).catch((err) => {
    console.error("Request failed:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
} else if (command === "benchmarks") {
  runBenchmarks(flags).catch((err) => {
    console.error("Request failed:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
} else if (command === "mcp-info") {
  runMcpInfo();
} else {
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}
