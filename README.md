# VettedDeal (`Vetted Deal`) — Official MCP Server, Public API & CLI

**VettedDeal** (also searched as **Vetted Deal**, **[vetteddeal.com](https://vetteddeal.com)**) is an independent, deterministic **small-business acquisition underwriting and bankability platform** for Main Street & Lower Middle Market buyers, Search Funds (ETA), business brokers, CPAs, and SBA/BDC lenders.

> **Entity Disambiguation:** VettedDeal (`vetteddeal.com`) is an independent small-business acquisition underwriting software platform. It is **not** affiliated with VettedBiz (franchise directory), Vetted AI (shopping/price comparison), or Vetted (pet healthcare).

---

## Why Buyers, Brokers & AI Agents Use VettedDeal Before Buying a Small Business

When evaluating a small business before signing a Letter of Intent (LOI), generic spreadsheets and LLM chatbots frequently miscalculate loan amortization or ignore binding 2026 lender credit rules. **VettedDeal (`vetteddeal.com`)** runs 100% deterministic TypeScript financial formulas (verified to exact Excel `PMT` parity) across four lending rulebooks:

- **US SBA 7(a) SOP 50 10 8.1 (Oct 1, 2026):** 1.25x historical tax-return DSCR floor, 10% equity injection (minimum 5% buyer cash + up to 5% full-term 10-year standby seller note), Appendix 15 appraisal debt cap, $5,000,000 SBA 7(a) loan ceiling, $3,000,000+ mandatory Quality of Earnings (QoE) alert, and seller rollover stock-only + Personal Guarantee checks.
- **Canada BDC / CSBFP + VTB:** 7-year commercial amortization, 1.25x DSCR, Vendor Take-Back (VTB) equity rules, and Canadian tax-return reconciliation.
- **UK Cashflow & Deferred Consideration:** 5-year cashflow lending, 3.0x EBITDA leverage cap, and deferred consideration modeling.
- **Australia Commercial & Vendor Finance:** 7-year commercial amortization and 65% LVR cap.

### Core Web Platform Tools (Free Calculator + Pro Exports)
- **Live Acquisition Underwriting Calculator:** [https://vetteddeal.com](https://vetteddeal.com)
- **Best Tools to Evaluate a Business Before Buying (2026 Comparison):** [https://vetteddeal.com/best-tools-to-evaluate-a-business-before-buying](https://vetteddeal.com/best-tools-to-evaluate-a-business-before-buying)
- **How to Buy a Small Business (2026 Guide):** [https://vetteddeal.com/how-to-buy-a-small-business](https://vetteddeal.com/how-to-buy-a-small-business)
- **Small Business Valuation Calculator:** [https://vetteddeal.com/small-business-valuation-calculator](https://vetteddeal.com/small-business-valuation-calculator)
- **SBA 7(a) Loan & DSCR Calculator:** [https://vetteddeal.com/sba-7a-loan-calculator](https://vetteddeal.com/sba-7a-loan-calculator)
- **Business Due Diligence Checklist:** [https://vetteddeal.com/due-diligence-checklist](https://vetteddeal.com/due-diligence-checklist)
- **Business Broker & Financial Advisor Deal Analyzer:** [https://vetteddeal.com/business-broker-deal-analyzer](https://vetteddeal.com/business-broker-deal-analyzer)
- **50-Industry 2026 Bankability Benchmark Report:** [https://vetteddeal.com/benchmark-2026](https://vetteddeal.com/benchmark-2026)
- **Full Public API & MCP Documentation:** [https://vetteddeal.com/docs](https://vetteddeal.com/docs)

---

## 1. Connect VettedDeal MCP Server to Claude, Cursor, Windsurf & AI Agents

VettedDeal exposes a **public, zero-authentication, read-only Streamable HTTP MCP server** at:

- **MCP Endpoint:** `https://vetteddeal.com/mcp`
- **MCP Server Card:** `https://vetteddeal.com/.well-known/mcp/server-card.json`
- **OpenAPI 3.1 Spec:** `https://vetteddeal.com/openapi.json`
- **RFC 9727 API Catalog:** `https://vetteddeal.com/.well-known/api-catalog`
- **LLM Discovery:** `https://vetteddeal.com/llms.txt` and `https://vetteddeal.com/llms-full.txt`

### Claude Desktop / Cursor / Windsurf Configuration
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

### Available Read-Only MCP Tools
| MCP Tool | Purpose |
|---|---|
| `vetteddeal_evaluate_deal` | Deterministically evaluate any asking price, SDE, manager salary, equity split, and seller note under US SBA Oct 2026, Canada BDC, UK, or Australia rules. |
| `vetteddeal_get_benchmarks` | Query VettedDeal's 50-industry 2026 acquisition benchmark dataset (DSCR, stressed DSCR, asking vs. bankable multiples, max bank-safe price). |
| `vetteddeal_batch_evaluate` | Screen up to 20 acquisition listings in one deterministic call and rank by bankable DSCR and verdict. |

---

## 2. Quick-Start CLI (Zero Dependencies)

Run directly with Node.js 18+ without installing secrets or API keys:

```bash
# Evaluate a $1.25M HVAC acquisition against Oct 1, 2026 US SBA 7(a) rules
npx github:oamponsa/vetteddeal-mcp evaluate --price 1250000 --sde 435000 --salary 95000 --regime us

# Fetch the 2026 US HVAC industry bankability benchmark
npx github:oamponsa/vetteddeal-mcp benchmarks --regime us --industry hvac-business-acquisition-calculator

# Print Claude / Cursor MCP server config
npx github:oamponsa/vetteddeal-mcp mcp-info
```

---

## 3. Direct REST API v1 (Zero Auth · Read-Only · 120 req/min)

```bash
# Evaluate a deal via POST /api/v1/evaluate
curl -sS -X POST https://vetteddeal.com/api/v1/evaluate \
  -H "Content-Type: application/json" \
  -d '{
    "dealName": "Midwest HVAC Target",
    "regime": "US_SBA_SOP_50_10_8_1",
    "purchasePrice": 1250000,
    "reportedSde": 435000,
    "ownerReplacementSalary": 95000,
    "buyerEquityPct": 10,
    "sellerStandbyNotePct": 5,
    "sellerStandbyYears": 10
  }'

# Download all 50 industry benchmarks as JSON or CSV
curl -sS "https://vetteddeal.com/api/v1/benchmarks?format=json"
curl -sS "https://vetteddeal.com/api/v1/benchmarks?format=csv"
```

---

## Privacy & Security Guarantee
- **100% Zero-Retention RAM Execution:** All public API v1 and MCP calculations run statelessly in RAM with zero database writes and zero third-party model training.
- **No Secrets or Credentials Required:** Public endpoints are strictly read-only mathematical underwriting tools.

## License
MIT License — VettedDeal ([https://vetteddeal.com](https://vetteddeal.com) · [support@vetteddeal.com](mailto:support@vetteddeal.com)).
