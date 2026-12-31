# VettedDeal Acquisition Underwriting — Local MCP Server v1.1.0 (Stdio & Docker)

[![VettedDeal MCP server](https://glama.ai/mcp/servers/oamponsa/vetteddeal-mcp/badges/score.svg)](https://glama.ai/mcp/servers/oamponsa/vetteddeal-mcp)

A self-contained, zero-dependency **Model Context Protocol (MCP) server** written in pure Node.js (`src/mcp-server.mjs` + `src/engine.mjs` + `src/benchmarks.json`) that executes deterministic small-business acquisition underwriting locally with exact Excel `PMT` parity — requiring **no API keys, no credentials, and no outbound network access**.

Built by **VettedDeal** ([vetteddeal.com](https://vetteddeal.com)) — the full small-business acquisition underwriting and deal-flow platform for Main Street and Lower Middle Market buyers, Search Funds (ETA), business brokers, CPAs, and SBA/BDC lenders.

---

## Try Online on Glama

Before installing locally, you can view the [VettedDeal MCP server listing on Glama](https://glama.ai/mcp/servers/oamponsa/vetteddeal-mcp) to:

- browse the server's tools and check its quality score
- test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

---

## Local MCP Server Architecture

This repository contains the complete, runnable local MCP server implementation:

- `src/mcp-server.mjs` — JSON-RPC 2.0 MCP stdio server (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `resources/list`, `prompts/list`)
- `src/engine.mjs` — Deterministic financial underwriting engine across four lending rulebooks:
  - **US SBA 7(a) SOP 50 10 8.1 (Oct 1, 2026):** 1.25x historical DSCR floor, 10% equity injection (min 5% buyer cash + up to 5% full-term standby seller note), Appendix 15 appraisal debt cap, $5,000,000 loan cap, $3,000,000+ QoE trigger, and seller rollover checks.
  - **Canada BDC / CSBFP + VTB:** 7-year commercial amortization, 1.25x DSCR, and Vendor Take-Back equity guidelines.
  - **UK Cashflow & Deferred Consideration:** 5-year cashflow lending and 3.0x EBITDA leverage cap.
  - **Australia Commercial & Vendor Finance:** 1.30x DSCR floor and 65% LVR senior cap.
- `src/benchmarks.json` — Bundled 2026 50-industry bankability benchmark dataset (CC BY 4.0).
- `bin/mcp-server.mjs` & `bin/vetteddeal.mjs` — Executable stdio MCP entrypoints (`bin/vetteddeal.mjs` starts the stdio MCP server by default when invoked with no subcommand, and also provides local CLI subcommands).
- `Dockerfile` & `glama.json` — Non-root Node 22 Alpine container image for sandboxed MCP inspection and deployment.

---

## Available Read-Only MCP Tools

| Tool Name | Read-Only | Description |
|---|---|---|
| `vetteddeal_evaluate_deal` | Yes | Deterministically evaluate any asking price, SDE, manager salary, buyer equity, and seller note structure across US SBA, Canada BDC, UK, or Australia rules. Returns DSCR, Global DSCR, Stressed DSCR, bankable EBITDA, max bank-safe offer price, 10-year schedule, verdict, and rule checks. |
| `vetteddeal_get_benchmarks` | Yes | Query the bundled 50-industry 2026 acquisition bankability benchmark dataset by industry slug or lending regime. |
| `vetteddeal_batch_evaluate` | Yes | Screen 1 to 20 acquisition listings in one deterministic call, returning GREEN/YELLOW/RED counts sorted by bankability verdict and DSCR. |

---

## Quick Start (Local Stdio MCP Server)

### Claude Desktop / Cursor / Windsurf (`stdio`)
```json
{
  "mcpServers": {
    "vetteddeal": {
      "command": "node",
      "args": ["/path/to/vetteddeal-mcp/bin/mcp-server.mjs"]
    }
  }
}
```

### Run via Docker
```bash
docker build -t vetteddeal-mcp .
docker run -i --rm vetteddeal-mcp
```

### Verify Locally
```bash
npm run build
npm test
```

### Local CLI Mode (Optional)
```bash
node bin/vetteddeal.mjs evaluate --price 1250000 --sde 435000 --salary 95000 --regime us
node bin/vetteddeal.mjs benchmarks --regime us --industry hvac-business-acquisition-calculator
```

---

## Optional Hosted Streamable HTTP Endpoint & Full Web Platform

Prefer a zero-install remote connector? VettedDeal also hosts a public, zero-authentication, read-only Streamable HTTP mirror (v1.1.0) at `https://vetteddeal.com/mcp`:

```json
{
  "mcpServers": {
    "vetteddeal": {
      "type": "streamable-http",
      "url": "https://vetteddeal.com/mcp"
    }
  }
}
```

### Full Web Underwriting & Deal-Flow Platform ([vetteddeal.com](https://vetteddeal.com))
Beyond local MCP & CLI evaluation, the full VettedDeal web platform (Verified SBA & BDC Underwriting Engine, `$100k–$25M`; Free Workbench `$0` with up to 2 saved deals & 3 free weekly extension scans, Deal Seeker `$79/mo` or `$299` every 6 months [`$50/mo` effective · Save `$175`], Advisor White-Label `$199/mo` or `$1,690/yr` [`$141/mo` effective · Save `$698`] — all paid plans auto-renew until canceled, cancel anytime) includes:
- **4-Country Rulebooks:** US SBA 7(a) Oct 1, 2026 SOP 50 10 8.1, Canada BDC/VTB, UK Cashflow, and Australia Commercial (1.30x DSCR)
- **Auto-Fill URL / Paste & Chrome/Firefox Extensions (v1.3.0, Multi-Listing Page Radar & Closed Shadow DOM):** Instant docked in-page drawer across 38 global marketplace domains + 1-click scan on any broker website, local price-drop watchlist, and 3 free weekly scans ([vetteddeal.com/extension](https://vetteddeal.com/extension))
- **Deep Underwriting Modules:** 3-Year Historical Tax Audit (1x/2x/3x weighting), 25-Yr CRE Blended Amortization & Net Rent Add-Back, 12-Mo Working Capital Peg & Cash-Runway Simulator, and 8-Factor P&L / Tax-Return QoE Red-Flag Audit
- **Bank-Ready Outputs, Lenders & Deal Flow:** 5-Tab tamper-locked live-formula Excel (`.xlsx`) + free Sample Benchmark Excel preview, 2-page Sealed Credit-Memo PDF, 1-Click 5-File Bank Submission Packet (`.zip`), 20-Institution Public Lender Fit Directory ([vetteddeal.com/lenders](https://vetteddeal.com/lenders), `$0` commissions), Unlimited-Deal Pipeline CRM + 4-Deal Cloud Compare + Monthly Investor Update PDF + Live CPA Diligence Tracker ([vetteddeal.com/pipeline](https://vetteddeal.com/pipeline)), and Self-Serve Advisor Client Desk (`/desk/[firm]`) & Lead-Capture Embed Widget ([vetteddeal.com/advisor-setup](https://vetteddeal.com/advisor-setup))

- **Full Web Platform:** [https://vetteddeal.com](https://vetteddeal.com)
- **Public API v1 & MCP Docs:** [https://vetteddeal.com/docs](https://vetteddeal.com/docs)
- **OpenAPI 3.1 Spec:** [https://vetteddeal.com/openapi.json](https://vetteddeal.com/openapi.json)

## License
MIT License — VettedDeal ([https://vetteddeal.com](https://vetteddeal.com) · [support@vetteddeal.com](mailto:support@vetteddeal.com)).
