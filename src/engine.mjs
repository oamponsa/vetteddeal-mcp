/**
 * VettedDeal Deterministic Small-Business Acquisition Underwriting Engine
 * Pure JavaScript (zero dependencies), verified to exact Excel PMT parity across
 * US SBA 7(a) SOP 50 10 8.1 (Oct 1, 2026), Canada BDC/VTB, UK Cashflow, and
 * Australia Commercial acquisition lending standards.
 *
 * Mathematical modeling only — not legal, tax, CPA, or bank lending advice.
 */

export const PUBLIC_API_VERSION = "2026-12";
export const SITE_ORIGIN = "https://vetteddeal.com";

export const VALID_COUNTRY_REGIMES = [
  "US_SBA_SOP_50_10_8_1",
  "CA_BDC_VTB",
  "UK_CASHFLOW_DEFERRED",
  "AU_COMMERCIAL_VENDOR",
];

export const VALID_OWNERSHIP_TYPES = [
  "INITIAL_ACQUISITION",
  "BUSINESS_EXPANSION",
  "OWNER_BUYOUT",
  "ESOP",
];

const REGIME_SET = new Set(VALID_COUNTRY_REGIMES);
const OWNERSHIP_SET = new Set(VALID_OWNERSHIP_TYPES);
const ADD_BACK_RISK_SET = new Set(["low", "medium", "high"]);
const ADD_BACK_DECISION_SET = new Set(["accept", "haircut_50", "reject"]);

export const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const DEAL_INPUT_ALLOWED_KEYS = new Set([
  "dealName",
  "industry",
  "regime",
  "ownershipType",
  "purchasePrice",
  "reportedSde",
  "appraisedValuation",
  "historicalRevenue",
  "ownerReplacementSalary",
  "workingCapitalInjection",
  "closingCosts",
  "buyerEquityPct",
  "sellerStandbyNotePct",
  "sellerStandbyYears",
  "sellerStandbyRatePct",
  "sellerActiveNotePct",
  "sellerActiveYears",
  "sellerActiveRatePct",
  "seniorRatePct",
  "seniorYears",
  "contributionMarginPct",
  "stressRevenueDropPct",
  "reliesOnProjections",
  "sellerRolloverPct",
  "dealStructureType",
  "buyerAnnualPersonalDebt",
  "buyerOutsideIncome",
  "addBacks",
]);

export const ADD_BACK_ALLOWED_KEYS = new Set([
  "id",
  "label",
  "amount",
  "sellerNote",
  "sourcePage",
  "risk",
  "riskReason",
  "decision",
]);

export function findDisallowedKey(obj, allowedSet) {
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_KEYS.has(key) || !allowedSet.has(key)) {
      return key;
    }
  }
  return null;
}

const REGIME_ALIASES = new Map([
  ["us_sba_sop_50_10_8_1", "US_SBA_SOP_50_10_8_1"],
  ["us", "US_SBA_SOP_50_10_8_1"],
  ["usa", "US_SBA_SOP_50_10_8_1"],
  ["sba", "US_SBA_SOP_50_10_8_1"],
  ["ca_bdc_vtb", "CA_BDC_VTB"],
  ["ca", "CA_BDC_VTB"],
  ["canada", "CA_BDC_VTB"],
  ["bdc", "CA_BDC_VTB"],
  ["uk_cashflow_deferred", "UK_CASHFLOW_DEFERRED"],
  ["uk", "UK_CASHFLOW_DEFERRED"],
  ["gb", "UK_CASHFLOW_DEFERRED"],
  ["au_commercial_vendor", "AU_COMMERCIAL_VENDOR"],
  ["au", "AU_COMMERCIAL_VENDOR"],
  ["australia", "AU_COMMERCIAL_VENDOR"],
]);

export function resolveRegimeFilter(raw) {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLowerCase();
  if (!key) return null;
  return REGIME_ALIASES.get(key) ?? null;
}

export function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function safeNum(val, fallback, min, max) {
  let n;
  if (typeof val === "number") {
    n = val;
  } else if (typeof val === "string") {
    n = Number(val);
  } else {
    return fallback;
  }
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function truncate2(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.floor(n * 100 + 1e-9) / 100;
}

export function getCurrencySymbol(regime) {
  switch (regime) {
    case "US_SBA_SOP_50_10_8_1":
      return "$";
    case "CA_BDC_VTB":
      return "CA$";
    case "UK_CASHFLOW_DEFERRED":
      return "£";
    case "AU_COMMERCIAL_VENDOR":
      return "A$";
    default:
      return "$";
  }
}

export function getRegimeLabel(regime) {
  switch (regime) {
    case "US_SBA_SOP_50_10_8_1":
      return "US SBA 7(a) — SOP 50 10 8.1 (Oct 1, 2026 Rules)";
    case "CA_BDC_VTB":
      return "Canada — BDC / CSBFP + Vendor Take-Back (VTB)";
    case "UK_CASHFLOW_DEFERRED":
      return "United Kingdom — Cashflow Lending + Deferred Consideration";
    case "AU_COMMERCIAL_VENDOR":
      return "Australia — Commercial Acquisition Loan + Vendor Finance";
    default:
      return "US SBA 7(a) — SOP 50 10 8.1 (Oct 1, 2026 Rules)";
  }
}

/**
 * Deterministic monthly-compounding annual debt service (exact Excel PMT * 12).
 */
export function annualDebtService(principal, annualRatePct, termYears) {
  if (
    !Number.isFinite(principal) ||
    !Number.isFinite(annualRatePct) ||
    !Number.isFinite(termYears) ||
    principal <= 0 ||
    termYears <= 0
  ) {
    return 0;
  }
  const annualRate = annualRatePct / 100;
  if (annualRate <= 0) return principal / termYears;
  const r = annualRate / 12;
  const n = Math.max(1, Math.round(termYears * 12));
  const pow = Math.pow(1 + r, n);
  if (!Number.isFinite(pow) || pow <= 1) return principal / termYears;
  const monthlyPayment = (principal * (r * pow)) / (pow - 1);
  return Number.isFinite(monthlyPayment) ? monthlyPayment * 12 : 0;
}

export function remainingBalanceAfterYears(
  principal,
  annualRatePct,
  termYears,
  elapsedYears
) {
  if (
    !Number.isFinite(principal) ||
    !Number.isFinite(annualRatePct) ||
    !Number.isFinite(termYears) ||
    !Number.isFinite(elapsedYears) ||
    principal <= 0 ||
    termYears <= 0 ||
    elapsedYears >= termYears
  ) {
    return 0;
  }
  if (elapsedYears <= 0) return principal;
  const annualRate = annualRatePct / 100;
  const n = Math.max(1, Math.round(termYears * 12));
  const p = Math.min(n, Math.max(0, Math.round(elapsedYears * 12)));
  if (p >= n) return 0;
  if (annualRate <= 0) {
    return Math.max(0, principal * (1 - p / n));
  }
  const r = annualRate / 12;
  const factor = Math.pow(1 + r, n);
  const elapsedFactor = Math.pow(1 + r, p);
  if (!Number.isFinite(factor) || factor <= 1) {
    return Math.max(0, principal * (1 - p / n));
  }
  return Math.max(0, (principal * (factor - elapsedFactor)) / (factor - 1));
}

function computeAddBackHaircut(addBacks) {
  let totalClaimed = 0;
  let totalHaircut = 0;
  for (const item of addBacks) {
    const amt = Math.max(0, item.amount || 0);
    totalClaimed += amt;
    if (item.decision === "haircut_50") {
      totalHaircut += amt * 0.5;
    } else if (item.decision === "reject") {
      totalHaircut += amt;
    }
  }
  return { totalClaimed, totalHaircut };
}

export function normalizeDealInput(rawInput) {
  const raw = isPlainObject(rawInput) ? rawInput : {};
  const regime = REGIME_SET.has(raw.regime)
    ? raw.regime
    : "US_SBA_SOP_50_10_8_1";
  const ownershipType = OWNERSHIP_SET.has(raw.ownershipType)
    ? raw.ownershipType
    : "INITIAL_ACQUISITION";

  const purchasePrice = safeNum(raw.purchasePrice, 1_000_000, 0, 500_000_000);
  const appraisedValuation = safeNum(
    raw.appraisedValuation,
    purchasePrice,
    0,
    500_000_000
  );

  const rawAddBacks = Array.isArray(raw.addBacks)
    ? raw.addBacks.slice(0, 50)
    : [];
  const addBacks = rawAddBacks.map((entry, idx) => {
    const ab = isPlainObject(entry) ? entry : {};
    const rawId = typeof ab.id === "string" ? ab.id : "";
    const rawLabel = typeof ab.label === "string" ? ab.label : "";
    const rawSellerNote = typeof ab.sellerNote === "string" ? ab.sellerNote : "";
    const rawSourcePage = typeof ab.sourcePage === "string" ? ab.sourcePage : "";
    const rawRiskReason = typeof ab.riskReason === "string" ? ab.riskReason : "";

    return {
      id: (rawId || `ab-${idx + 1}`).slice(0, 48),
      label: (rawLabel || "Seller Add-Back").slice(0, 140),
      amount: safeNum(ab.amount, 0, 0, 100_000_000),
      sellerNote: rawSellerNote.slice(0, 300),
      sourcePage: rawSourcePage ? rawSourcePage.slice(0, 40) : undefined,
      risk: ADD_BACK_RISK_SET.has(ab.risk) ? ab.risk : "medium",
      riskReason: rawRiskReason.slice(0, 320),
      decision: ADD_BACK_DECISION_SET.has(ab.decision) ? ab.decision : "accept",
    };
  });

  const rawDealName =
    typeof raw.dealName === "string" ? raw.dealName.trim() : "";
  const rawIndustry =
    typeof raw.industry === "string" ? raw.industry.trim() : "";

  return {
    dealName: (rawDealName || "Untitled Acquisition").slice(0, 140),
    industry: (rawIndustry || "Small Business Acquisition").slice(0, 100),
    regime,
    ownershipType,
    purchasePrice,
    appraisedValuation,
    workingCapitalInjection: safeNum(
      raw.workingCapitalInjection,
      0,
      0,
      100_000_000
    ),
    closingCosts: safeNum(raw.closingCosts, 0, 0, 50_000_000),
    historicalRevenue: safeNum(raw.historicalRevenue, 0, 0, 1_000_000_000),
    reportedSde: safeNum(raw.reportedSde, 0, 0, 500_000_000),
    ownerReplacementSalary: safeNum(
      raw.ownerReplacementSalary,
      0,
      0,
      50_000_000
    ),
    contributionMarginPct: safeNum(raw.contributionMarginPct, 0.35, 0, 1),
    stressRevenueDropPct: safeNum(raw.stressRevenueDropPct, 0.15, 0, 0.8),
    buyerEquityPct: safeNum(raw.buyerEquityPct, 10, 0, 100),
    sellerStandbyNotePct: safeNum(raw.sellerStandbyNotePct, 0, 0, 100),
    sellerStandbyYears: safeNum(raw.sellerStandbyYears, 10, 1, 30),
    sellerStandbyRatePct: safeNum(raw.sellerStandbyRatePct, 6, 0, 30),
    sellerActiveNotePct: safeNum(raw.sellerActiveNotePct, 0, 0, 100),
    sellerActiveYears: safeNum(raw.sellerActiveYears, 5, 1, 30),
    sellerActiveRatePct: safeNum(raw.sellerActiveRatePct, 6.5, 0, 30),
    seniorRatePct: safeNum(raw.seniorRatePct, 10.5, 0, 35),
    seniorYears: safeNum(raw.seniorYears, 10, 1, 30),
    reliesOnProjections: Boolean(raw.reliesOnProjections),
    sellerRolloverPct: safeNum(raw.sellerRolloverPct, 0, 0, 99),
    dealStructureType: raw.dealStructureType === "stock" ? "stock" : "asset",
    addBacks,
    buyerAnnualPersonalDebt: safeNum(
      raw.buyerAnnualPersonalDebt,
      0,
      0,
      50_000_000
    ),
    buyerOutsideIncome: safeNum(raw.buyerOutsideIncome, 0, 0, 50_000_000),
  };
}

function verdictToTrafficLight(verdict) {
  if (verdict === "APPROVED") return "GREEN";
  if (verdict === "CAUTION") return "YELLOW";
  return "RED";
}

export function evaluateDeal(rawInput) {
  const input = normalizeDealInput(rawInput);
  const currencySymbol = getCurrencySymbol(input.regime);
  const regimeLabel = getRegimeLabel(input.regime);

  const purchasePrice = Math.max(0, input.purchasePrice);
  const appraisedValuation = Math.max(0, input.appraisedValuation);
  const wc = Math.max(0, input.workingCapitalInjection);
  const closing = Math.max(0, input.closingCosts);
  const totalProjectCost = purchasePrice + wc + closing;

  const buyerEquityPct = Math.min(100, Math.max(0, input.buyerEquityPct));
  const sellerStandbyNotePct = Math.min(
    100 - buyerEquityPct,
    Math.max(0, input.sellerStandbyNotePct)
  );
  const sellerActiveNotePct = Math.min(
    100 - buyerEquityPct - sellerStandbyNotePct,
    Math.max(0, input.sellerActiveNotePct)
  );

  const buyerEquityAmount = totalProjectCost * (buyerEquityPct / 100);
  const sellerStandbyAmount = Math.min(
    purchasePrice,
    totalProjectCost * (sellerStandbyNotePct / 100)
  );
  const sellerActiveAmount = Math.min(
    Math.max(0, purchasePrice - sellerStandbyAmount),
    totalProjectCost * (sellerActiveNotePct / 100)
  );
  const seniorDebtAmount = Math.max(
    0,
    totalProjectCost -
      buyerEquityAmount -
      sellerStandbyAmount -
      sellerActiveAmount
  );

  const { totalClaimed: totalAddBacksClaimed, totalHaircut: totalAddBacksHaircut } =
    computeAddBackHaircut(input.addBacks);

  const bankableEbitda = Math.max(
    0,
    input.reportedSde -
      totalAddBacksHaircut -
      Math.max(0, input.ownerReplacementSalary)
  );

  const stressedEbitda = Math.max(
    0,
    bankableEbitda -
      Math.max(0, input.historicalRevenue) *
        Math.max(0, input.stressRevenueDropPct) *
        Math.max(0, input.contributionMarginPct)
  );

  const seniorAnnualDebtService = annualDebtService(
    seniorDebtAmount,
    input.seniorRatePct,
    input.seniorYears
  );
  const sellerActiveAnnualDebtService = annualDebtService(
    sellerActiveAmount,
    input.sellerActiveRatePct,
    input.sellerActiveYears
  );
  const isFullTermStandby = input.sellerStandbyYears >= input.seniorYears;
  const standbyAnnualDebtServiceIncluded =
    sellerStandbyAmount > 0 && !isFullTermStandby
      ? annualDebtService(
          sellerStandbyAmount,
          input.sellerStandbyRatePct,
          Math.max(1, input.sellerStandbyYears)
        )
      : 0;

  const totalAnnualDebtService =
    seniorAnnualDebtService +
    sellerActiveAnnualDebtService +
    standbyAnnualDebtServiceIncluded;

  const rawDscr =
    totalAnnualDebtService > 0 ? bankableEbitda / totalAnnualDebtService : 99;
  const dscr = truncate2(rawDscr);
  const personalDebt = Math.max(0, input.buyerAnnualPersonalDebt || 0);
  const outsideIncome = Math.max(0, input.buyerOutsideIncome || 0);
  const globalDenominator = totalAnnualDebtService + personalDebt;
  const rawGlobalDscr =
    personalDebt > 0 || outsideIncome > 0
      ? globalDenominator > 0
        ? (bankableEbitda + outsideIncome) / globalDenominator
        : 99
      : rawDscr;
  const globalDscr = truncate2(rawGlobalDscr);
  const stressedDscr = truncate2(
    totalAnnualDebtService > 0 ? stressedEbitda / totalAnnualDebtService : 99
  );

  const annualBuyerFreeCashFlow = bankableEbitda - totalAnnualDebtService;
  const monthlyBuyerTakeHome = annualBuyerFreeCashFlow / 12;
  const buyerCashOnCashPct =
    buyerEquityAmount > 0
      ? (annualBuyerFreeCashFlow / buyerEquityAmount) * 100
      : 0;

  const isUsExpansion =
    input.regime === "US_SBA_SOP_50_10_8_1" &&
    input.ownershipType === "BUSINESS_EXPANSION";
  const isUsEsop =
    input.regime === "US_SBA_SOP_50_10_8_1" && input.ownershipType === "ESOP";
  const isUsOwnerBuyout =
    input.regime === "US_SBA_SOP_50_10_8_1" &&
    input.ownershipType === "OWNER_BUYOUT";

  const minDscrRequired =
    input.regime === "AU_COMMERCIAL_VENDOR"
      ? 1.3
      : isUsExpansion
        ? 1.15
        : 1.25;

  const ruleChecks = [];

  if (dscr >= minDscrRequired) {
    ruleChecks.push({
      code: "DSCR_COVERAGE",
      title: `Profit-to-Loan Coverage (${dscr.toFixed(2)}x vs ${minDscrRequired.toFixed(2)}x minimum)`,
      status: "pass",
      plainExplanation: `Historical bankable profit (${currencySymbol}${Math.round(bankableEbitda).toLocaleString("en-US")}) safely covers annual loan payments by ${dscr.toFixed(2)}x.`,
    });
  } else {
    ruleChecks.push({
      code: "DSCR_COVERAGE",
      title: `Fails Profit-to-Loan Coverage (${dscr.toFixed(2)}x < ${minDscrRequired.toFixed(2)}x)`,
      status: "fail",
      plainExplanation: `Bankable profit does not leave enough cash cushion to cover annual loan payments (${currencySymbol}${Math.round(totalAnnualDebtService).toLocaleString("en-US")}/yr).`,
    });
  }

  if (input.regime === "US_SBA_SOP_50_10_8_1") {
    const minTotalEquity = 0.1 * totalProjectCost;
    const minBuyerCash = 0.05 * totalProjectCost;
    const qualifyingStandby = isFullTermStandby
      ? Math.min(sellerStandbyAmount, 0.05 * totalProjectCost)
      : 0;
    const totalQualifyingEquity = buyerEquityAmount + qualifyingStandby;

    if (isUsExpansion || isUsEsop) {
      ruleChecks.push({
        code: "SBA_10PCT_EQUITY",
        title: isUsExpansion
          ? "Exempt from 10% Equity Injection (SBA Business Expansion)"
          : "Exempt from 10% Equity Injection (SBA ESOP Transaction)",
        status: "pass",
        plainExplanation:
          "Under SBA SOP 50 10 8.1, qualifying existing-business expansions and ESOP changes of ownership carry a 0% mandatory buyer equity injection floor.",
      });
    } else {
      if (buyerEquityAmount < minBuyerCash - 1) {
        ruleChecks.push({
          code: "SBA_MIN_5PCT_CASH",
          title: "Fails 5% Minimum Buyer Cash Injection",
          status: "fail",
          plainExplanation: `SOP 50 10 8 requires at least 5% buyer cash (${currencySymbol}${Math.round(minBuyerCash).toLocaleString("en-US")}) even when a full-standby seller note is used.`,
        });
      }
      if (totalQualifyingEquity >= minTotalEquity - 1) {
        ruleChecks.push({
          code: "SBA_10PCT_EQUITY",
          title: `Passes 10% Equity Injection (${((totalQualifyingEquity / Math.max(1, totalProjectCost)) * 100).toFixed(1)}% qualifying)`,
          status: "pass",
          plainExplanation:
            "Qualifying buyer cash plus eligible full-term standby seller note meets the mandatory 10% SBA equity injection floor.",
        });
      } else {
        ruleChecks.push({
          code: "SBA_10PCT_EQUITY",
          title: "Fails 10% Mandatory Equity Injection (SOP 50 10 8)",
          status: "fail",
          plainExplanation: `Only ${currencySymbol}${Math.round(totalQualifyingEquity).toLocaleString("en-US")} qualifies toward the required ${currencySymbol}${Math.round(minTotalEquity).toLocaleString("en-US")} (10%).`,
        });
      }
    }

    if (sellerStandbyAmount > 0 && !isFullTermStandby) {
      ruleChecks.push({
        code: "SBA_STANDBY_TERM",
        title: `Seller Note Standby Too Short (${input.sellerStandbyYears} yrs < ${input.seniorYears} yrs)`,
        status: "fail",
        plainExplanation: `Seller notes count toward SBA equity only on full ${input.seniorYears}-year zero-payment standby.`,
      });
    }

    if (seniorDebtAmount > 5_000_000) {
      ruleChecks.push({
        code: "SBA_5M_CAP",
        title: "Exceeds $5,000,000 SBA 7(a) Loan Cap",
        status: "fail",
        plainExplanation: `Senior loan of $${Math.round(seniorDebtAmount).toLocaleString("en-US")} exceeds the $5,000,000 SBA 7(a) statutory cap.`,
      });
    }

    const nonStandbyDebt =
      seniorDebtAmount +
      sellerActiveAmount +
      (isFullTermStandby ? 0 : sellerStandbyAmount);
    const acquisitionNonStandbyDebt = Math.max(
      0,
      nonStandbyDebt - wc - closing
    );
    if (acquisitionNonStandbyDebt > appraisedValuation + 1) {
      ruleChecks.push({
        code: "SBA_8_1_VALUATION_CAP",
        title: "Acquisition Debt Exceeds Appraised Business Value (SOP 50 10 8.1)",
        status: "fail",
        plainExplanation: `Oct 1, 2026 Appendix 15 caps acquisition debt excluding financed working capital and closing costs ($${Math.round(acquisitionNonStandbyDebt).toLocaleString("en-US")}) at independent appraised valuation ($${Math.round(appraisedValuation).toLocaleString("en-US")}).`,
      });
    } else {
      ruleChecks.push({
        code: "SBA_8_1_VALUATION_CAP",
        title: "Passes Appraised-Value Debt Cap (SOP 50 10 8.1)",
        status: "pass",
        plainExplanation: `Acquisition debt excluding working capital and closing costs ($${Math.round(acquisitionNonStandbyDebt).toLocaleString("en-US")}) sits within the independent business appraisal of $${Math.round(appraisedValuation).toLocaleString("en-US")}.`,
      });
    }

    if (input.reliesOnProjections) {
      ruleChecks.push({
        code: "SBA_8_1_NO_PROJECTIONS",
        title: "Future Profit Projections Banned for DSCR (SOP 50 10 8.1)",
        status: "fail",
        plainExplanation:
          "Effective Oct 1, 2026, SBA lenders require deals to clear 1.25x DSCR strictly on historical tax-return earnings.",
      });
    }

    if (purchasePrice >= 3_000_000 && !isUsOwnerBuyout) {
      ruleChecks.push({
        code: "SBA_8_1_QOE_3M",
        title: "Mandatory Lender-Ordered QoE Audit & Cash Proof Triggered ($3M+)",
        status: "warn",
        plainExplanation:
          "Purchases of $3,000,000+ trigger an independent lender-engaged Quality of Earnings (QoE) report reconciling bank deposits to tax returns.",
      });
    }

    if (input.sellerRolloverPct > 0) {
      if (input.dealStructureType === "asset") {
        ruleChecks.push({
          code: "SBA_ROLLOVER_STOCK_ONLY",
          title: "Seller Rollover Equity Blocked on Asset Purchases",
          status: "fail",
          plainExplanation:
            "Partial changes of ownership where the seller retains equity must be structured as a Stock/Unit Purchase under SBA SOP 50 10 8.",
        });
      }
      ruleChecks.push({
        code: "SBA_ROLLOVER_PG",
        title:
          input.sellerRolloverPct >= 20
            ? `Seller Rollover (${input.sellerRolloverPct}%) Triggers Full Life-of-Loan Unlimited Personal Guarantee`
            : `Seller Rollover (${input.sellerRolloverPct}%) Triggers 2-Year Full Personal Guarantee`,
        status: "warn",
        plainExplanation:
          input.sellerRolloverPct >= 20
            ? "Sellers retaining 20%+ equity post-close must sign a Full Life-of-Loan Unlimited Personal Guarantee."
            : "Sellers retaining under 20% equity must sign a 2-Year Full Personal Guarantee on the SBA loan.",
      });
    }
  } else if (input.regime === "CA_BDC_VTB") {
    const equityPlusVtbPct =
      buyerEquityPct + sellerStandbyNotePct + sellerActiveNotePct;
    if (buyerEquityPct < 10 || (buyerEquityPct < 15 && equityPlusVtbPct < 25)) {
      ruleChecks.push({
        code: "CA_BDC_EQUITY",
        title:
          buyerEquityPct < 10
            ? `Below 10% Minimum Canada Buyer Cash Injection (${buyerEquityPct.toFixed(1)}%)`
            : "Below Typical Canada BDC Equity + VTB Threshold",
        status: "fail",
        plainExplanation:
          "Canadian BDC acquisition loans typically require at least 10% buyer cash and 25%+ combined Buyer Cash + Vendor Take-Back (VTB) note.",
      });
    } else {
      ruleChecks.push({
        code: "CA_BDC_EQUITY",
        title: `Passes Canada BDC Equity + VTB Guideline (${equityPlusVtbPct.toFixed(0)}% combined)`,
        status: "pass",
        plainExplanation:
          "Combined buyer equity and Vendor Take-Back meets standard Canadian BDC underwriting guidelines.",
      });
    }
  } else if (input.regime === "UK_CASHFLOW_DEFERRED") {
    if (buyerEquityPct < 10) {
      ruleChecks.push({
        code: "UK_MIN_EQUITY",
        title: `Below 10% Minimum UK Buyer Cash Equity (${buyerEquityPct.toFixed(1)}%)`,
        status: "fail",
        plainExplanation:
          "UK cashflow acquisition lenders require at least 10% buyer cash equity alongside deferred seller consideration.",
      });
    }
    const leverage =
      bankableEbitda > 0 ? seniorDebtAmount / bankableEbitda : 99;
    ruleChecks.push({
      code: "UK_LEVERAGE",
      title:
        leverage > 3.0
          ? `Exceeds Typical UK 3.0x Cashflow Debt Cap (${leverage.toFixed(2)}x)`
          : `Within UK Cashflow Leverage Band (${leverage.toFixed(2)}x EBITDA)`,
      status: leverage > 3.0 ? "fail" : "pass",
      plainExplanation:
        leverage > 3.0
          ? "UK cashflow lenders typically cap senior debt around 3.0x normalized EBITDA."
          : "Senior debt sits safely inside standard 3.0x UK SME cashflow lending limits.",
    });
  } else if (input.regime === "AU_COMMERCIAL_VENDOR") {
    if (buyerEquityPct < 10) {
      ruleChecks.push({
        code: "AU_MIN_EQUITY",
        title: `Below 10% Minimum Australia Buyer Cash Equity (${buyerEquityPct.toFixed(1)}%)`,
        status: "fail",
        plainExplanation:
          "Australian commercial lenders require at least 10% buyer cash equity even when vendor finance lowers senior LVR.",
      });
    }
    const lvr =
      totalProjectCost > 0 ? (seniorDebtAmount / totalProjectCost) * 100 : 0;
    ruleChecks.push({
      code: "AU_LVR_CAP",
      title:
        lvr > 65
          ? `Senior Loan Exceeds Typical 65% Australia LVR (${lvr.toFixed(0)}%)`
          : `Within Australia Commercial LVR Limit (${lvr.toFixed(0)}%)`,
      status: lvr > 65 ? "fail" : "pass",
      plainExplanation:
        lvr > 65
          ? "Australian commercial business loans generally cap senior debt around 65% LVR without property security."
          : "Senior borrowing sits inside typical Australian acquisition lending ratios.",
    });
  }

  if (input.stressRevenueDropPct > 0) {
    ruleChecks.push({
      code: stressedDscr < 1.0 ? "STRESS_TEST_BREACH" : "STRESS_TEST_OK",
      title:
        stressedDscr < 1.0
          ? `Downside Risk: -${Math.round(input.stressRevenueDropPct * 100)}% Sales Drop Breaks Loan Payments (${stressedDscr.toFixed(2)}x DSCR)`
          : `Survives -${Math.round(input.stressRevenueDropPct * 100)}% Sales Drop (${stressedDscr.toFixed(2)}x Stressed DSCR)`,
      status: stressedDscr < 1.0 ? "warn" : "pass",
      plainExplanation:
        stressedDscr < 1.0
          ? "Under the downside sales shock, business cash flow falls below annual debt service."
          : "Even under the modeled downside sales shock, the business still covers all loan obligations.",
    });
  }

  if (personalDebt > 0 || outsideIncome > 0) {
    if (globalDscr < 1.0) {
      ruleChecks.push({
        code: "GLOBAL_DSCR_FAIL",
        title: `Fails Personal Global DSCR (${globalDscr.toFixed(2)}x < 1.00x Deficit)`,
        status: "fail",
        plainExplanation:
          "Combined business cash flow plus outside income falls below acquisition debt plus personal debt obligations.",
      });
    } else if (globalDscr < minDscrRequired) {
      ruleChecks.push({
        code: "GLOBAL_DSCR_WARNING",
        title: `Global DSCR Tight With Personal Debt (${globalDscr.toFixed(2)}x vs ${minDscrRequired.toFixed(2)}x target)`,
        status: "warn",
        plainExplanation:
          "Personal debt obligations compress combined Global DSCR below the lender target.",
      });
    } else {
      ruleChecks.push({
        code: "GLOBAL_DSCR_PASS",
        title: `Passes Personal Global DSCR (${globalDscr.toFixed(2)}x)`,
        status: "pass",
        plainExplanation:
          "Combined business cash flow plus outside income covers both acquisition and personal debt.",
      });
    }
  }

  const seniorPct = Math.max(
    0,
    1 - (buyerEquityPct + sellerStandbyNotePct + sellerActiveNotePct) / 100
  );
  const unitAnnualAdsPerDollar =
    annualDebtService(seniorPct, input.seniorRatePct, input.seniorYears) +
    annualDebtService(
      sellerActiveNotePct / 100,
      input.sellerActiveRatePct,
      input.sellerActiveYears
    ) +
    (!isFullTermStandby && sellerStandbyNotePct > 0
      ? annualDebtService(
          sellerStandbyNotePct / 100,
          input.sellerStandbyRatePct,
          Math.max(1, input.sellerStandbyYears)
        )
      : 0);

  let maxTotalProjectFromDscr =
    unitAnnualAdsPerDollar > 0
      ? bankableEbitda / (minDscrRequired * unitAnnualAdsPerDollar)
      : totalProjectCost;
  if (seniorPct > 0) {
    if (input.regime === "US_SBA_SOP_50_10_8_1") {
      maxTotalProjectFromDscr = Math.min(
        maxTotalProjectFromDscr,
        5_000_000 / seniorPct
      );
    } else if (input.regime === "UK_CASHFLOW_DEFERRED") {
      maxTotalProjectFromDscr = Math.min(
        maxTotalProjectFromDscr,
        (3.0 * bankableEbitda) / seniorPct
      );
    }
  }
  const maxSafePurchasePrice = Math.max(
    0,
    Math.floor(maxTotalProjectFromDscr - wc - closing)
  );

  const askingSdeMultiple =
    input.reportedSde > 0
      ? Number((purchasePrice / input.reportedSde).toFixed(2))
      : 0;
  const bankableMultiple =
    bankableEbitda > 0
      ? Number((purchasePrice / bankableEbitda).toFixed(2))
      : 0;
  const multipleVerdict =
    bankableMultiple <= 0 || bankableMultiple > 4.5
      ? "ABOVE_CEILING"
      : bankableMultiple > 3.5
        ? "STRETCHED"
        : "FAIR";

  let estimatedLenderFee = 0;
  if (input.regime === "US_SBA_SOP_50_10_8_1" && seniorDebtAmount > 0) {
    const guaranteePct = seniorDebtAmount <= 150_000 ? 0.85 : 0.75;
    const guaranteedPortion = seniorDebtAmount * guaranteePct;
    if (input.seniorYears <= 1) {
      estimatedLenderFee = guaranteedPortion * 0.0025;
    } else if (seniorDebtAmount <= 150_000) {
      estimatedLenderFee = guaranteedPortion * 0.02;
    } else if (seniorDebtAmount <= 700_000) {
      estimatedLenderFee = guaranteedPortion * 0.03;
    } else if (guaranteedPortion <= 1_000_000) {
      estimatedLenderFee = guaranteedPortion * 0.035;
    } else {
      estimatedLenderFee =
        1_000_000 * 0.035 + (guaranteedPortion - 1_000_000) * 0.0375;
    }
  } else if (seniorDebtAmount > 0) {
    estimatedLenderFee = seniorDebtAmount * 0.015;
  }

  const paybackYears =
    annualBuyerFreeCashFlow > 0 && buyerEquityAmount > 0
      ? Number((buyerEquityAmount / annualBuyerFreeCashFlow).toFixed(1))
      : null;

  const contribDollarPerRevenuePct =
    input.historicalRevenue > 0 && input.contributionMarginPct > 0
      ? input.historicalRevenue * input.contributionMarginPct
      : 0;
  const breakevenRevenueDropPct =
    contribDollarPerRevenuePct > 0 && bankableEbitda > totalAnnualDebtService
      ? Number(
          Math.min(
            99,
            ((bankableEbitda - totalAnnualDebtService) /
              contribDollarPerRevenuePct) *
              100
          ).toFixed(1)
        )
      : 0;

  const scheduleYears = Math.max(5, Math.min(10, input.seniorYears));
  const schedule = [];
  for (let yr = 1; yr <= scheduleYears; yr++) {
    const sAds = yr <= input.seniorYears ? seniorAnnualDebtService : 0;
    const aAds =
      yr <= input.sellerActiveYears ? sellerActiveAnnualDebtService : 0;
    const stAds =
      !isFullTermStandby && yr <= input.sellerStandbyYears
        ? standbyAnnualDebtServiceIncluded
        : 0;
    const totAds = sAds + aAds + stAds;
    const endingSeniorBal = remainingBalanceAfterYears(
      seniorDebtAmount,
      input.seniorRatePct,
      input.seniorYears,
      yr
    );
    schedule.push({
      year: yr,
      bankableCashFlow: Math.round(bankableEbitda),
      seniorDebtService: Math.round(sAds),
      sellerActiveDebtService: Math.round(aAds),
      standbyDebtService: Math.round(stAds),
      totalDebtService: Math.round(totAds),
      dscr: truncate2(totAds > 0 ? bankableEbitda / totAds : 99),
      buyerFreeCashFlow: Math.round(bankableEbitda - totAds),
      endingSeniorBalance: Math.round(endingSeniorBal),
    });
  }

  const hasFail = ruleChecks.some((c) => c.status === "fail");
  const hasWarn = ruleChecks.some((c) => c.status === "warn");

  let verdict = "APPROVED";
  let verdictHeadline = "Passes All Lender & Rulebook Checks";
  if (hasFail) {
    verdict = "REJECTED";
    const failCount = ruleChecks.filter((c) => c.status === "fail").length;
    verdictHeadline = `Bank Will Reject As Structured (${failCount} Rule${failCount > 1 ? "s" : ""} Failed)`;
  } else if (hasWarn) {
    verdict = "CAUTION";
    verdictHeadline = "Passes Base Bank Rules — Review Warning Flags Below";
  }

  const yr5Horizon = Math.min(5, schedule.length);
  const seniorPaydownYr5 = Math.max(
    0,
    seniorDebtAmount -
      remainingBalanceAfterYears(
        seniorDebtAmount,
        input.seniorRatePct,
        input.seniorYears,
        yr5Horizon
      )
  );
  const activePaydownYr5 = Math.max(
    0,
    sellerActiveAmount -
      remainingBalanceAfterYears(
        sellerActiveAmount,
        input.sellerActiveRatePct,
        input.sellerActiveYears,
        yr5Horizon
      )
  );
  const nonFullStandbyPaydownYr5 =
    !isFullTermStandby && sellerStandbyAmount > 0
      ? Math.max(
          0,
          sellerStandbyAmount -
            remainingBalanceAfterYears(
              sellerStandbyAmount,
              input.sellerStandbyRatePct,
              Math.max(1, input.sellerStandbyYears),
              yr5Horizon
            )
        )
      : 0;
  const fiveYearEquityBuilt = Math.max(
    0,
    Math.round(seniorPaydownYr5 + activePaydownYr5 + nonFullStandbyPaydownYr5)
  );
  const standbyAccruedInterestYr5 =
    isFullTermStandby && sellerStandbyAmount > 0
      ? sellerStandbyAmount *
        (Math.pow(
          1 + input.sellerStandbyRatePct / 100,
          Math.min(5, Math.max(1, input.sellerStandbyYears))
        ) -
          1)
      : 0;
  const fiveYearCumCash = schedule
    .slice(0, 5)
    .reduce((sum, row) => sum + row.buyerFreeCashFlow, 0);
  const fiveYearMoic =
    buyerEquityAmount > 0
      ? Number(
          Math.max(
            0,
            (buyerEquityAmount +
              fiveYearEquityBuilt +
              fiveYearCumCash -
              standbyAccruedInterestYr5) /
              buyerEquityAmount
          ).toFixed(2)
        )
      : 0;

  return {
    currencySymbol,
    regimeLabel,
    verdict,
    grade: verdictToTrafficLight(verdict),
    verdictHeadline,
    dscr,
    globalDscr,
    stressedDscr,
    minDscrRequired,
    bankableEbitda: Math.round(bankableEbitda),
    stressedEbitda: Math.round(stressedEbitda),
    maxSafePurchasePrice,
    annualDebtService: Math.round(totalAnnualDebtService),
    monthlyPayment: Math.round(totalAnnualDebtService / 12),
    totalProjectCost: Math.round(totalProjectCost),
    buyerEquityAmount: Math.round(buyerEquityAmount),
    sellerStandbyAmount: Math.round(sellerStandbyAmount),
    sellerActiveAmount: Math.round(sellerActiveAmount),
    seniorDebtAmount: Math.round(seniorDebtAmount),
    totalAddBacksClaimed: Math.round(totalAddBacksClaimed),
    totalAddBacksHaircut: Math.round(totalAddBacksHaircut),
    seniorAnnualDebtService: Math.round(seniorAnnualDebtService),
    sellerActiveAnnualDebtService: Math.round(sellerActiveAnnualDebtService),
    standbyAnnualDebtServiceIncluded: Math.round(
      standbyAnnualDebtServiceIncluded
    ),
    totalAnnualDebtService: Math.round(totalAnnualDebtService),
    annualBuyerFreeCashFlow: Math.round(annualBuyerFreeCashFlow),
    monthlyBuyerTakeHome: Math.round(monthlyBuyerTakeHome),
    buyerCashOnCashPct: Number(buyerCashOnCashPct.toFixed(1)),
    askingSdeMultiple,
    bankableMultiple,
    multipleVerdict,
    estimatedLenderFee: Math.round(estimatedLenderFee),
    paybackYears,
    fiveYearEquityBuilt,
    fiveYearMoic,
    breakevenRevenueDropPct,
    ruleChecks,
    schedule,
  };
}

const OPTIONAL_NUMERIC_BOUNDS = {
  appraisedValuation: [0, 500_000_000],
  workingCapitalInjection: [0, 100_000_000],
  closingCosts: [0, 50_000_000],
  historicalRevenue: [0, 1_000_000_000],
  ownerReplacementSalary: [0, 50_000_000],
  contributionMarginPct: [0, 1],
  stressRevenueDropPct: [0, 0.8],
  buyerEquityPct: [0, 100],
  sellerStandbyNotePct: [0, 100],
  sellerStandbyYears: [1, 30],
  sellerStandbyRatePct: [0, 30],
  sellerActiveNotePct: [0, 100],
  sellerActiveYears: [1, 30],
  sellerActiveRatePct: [0, 30],
  seniorRatePct: [0, 35],
  seniorYears: [1, 30],
  sellerRolloverPct: [0, 99],
  buyerAnnualPersonalDebt: [0, 50_000_000],
  buyerOutsideIncome: [0, 50_000_000],
};

export function validateAndEvaluatePublicDeal(raw, prefix = "") {
  const fieldPath = (name) => (prefix ? `${prefix}.${name}` : name);

  if (!isPlainObject(raw)) {
    return {
      ok: false,
      code: "invalid_payload",
      detail: `${prefix || "Request body"} must be a JSON object.`,
      hint: "Provide an object containing numeric 'purchasePrice' (>= 10000) and 'reportedSde' (>= 1000).",
    };
  }

  const disallowedKey = findDisallowedKey(raw, DEAL_INPUT_ALLOWED_KEYS);
  if (disallowedKey !== null) {
    return {
      ok: false,
      code: "unknown_field",
      detail: `Unexpected or disallowed field '${fieldPath(disallowedKey)}'.`,
      hint: "Remove unknown properties; only documented acquisition underwriting fields are accepted.",
    };
  }

  if (
    typeof raw.purchasePrice !== "number" ||
    !Number.isFinite(raw.purchasePrice) ||
    raw.purchasePrice < 10_000 ||
    raw.purchasePrice > 500_000_000
  ) {
    return {
      ok: false,
      code: "invalid_purchase_price",
      detail: `'${fieldPath("purchasePrice")}' is required and must be a finite number between 10,000 and 500,000,000.`,
      hint: "Pass purchasePrice as a raw number (e.g. 1250000).",
    };
  }

  if (
    typeof raw.reportedSde !== "number" ||
    !Number.isFinite(raw.reportedSde) ||
    raw.reportedSde < 1_000 ||
    raw.reportedSde > 500_000_000
  ) {
    return {
      ok: false,
      code: "invalid_reported_sde",
      detail: `'${fieldPath("reportedSde")}' is required and must be a finite number between 1,000 and 500,000,000.`,
      hint: "Pass reportedSde as annual Seller Discretionary Earnings (e.g. 435000).",
    };
  }

  let regime = "US_SBA_SOP_50_10_8_1";
  if (raw.regime !== undefined) {
    if (typeof raw.regime !== "string") {
      return {
        ok: false,
        code: "invalid_regime",
        detail: `'${fieldPath("regime")}' must be a string.`,
        hint: `Use one of: ${VALID_COUNTRY_REGIMES.join(", ")} (or shorthand us, ca, uk, au).`,
      };
    }
    const resolved = resolveRegimeFilter(raw.regime);
    if (!resolved) {
      return {
        ok: false,
        code: "invalid_regime",
        detail: `Unrecognized lending regime '${raw.regime}'.`,
        hint: `Use one of: ${VALID_COUNTRY_REGIMES.join(", ")} (or shorthand us, ca, uk, au).`,
      };
    }
    regime = resolved;
  }

  if (raw.ownershipType !== undefined) {
    if (typeof raw.ownershipType !== "string" || !OWNERSHIP_SET.has(raw.ownershipType)) {
      return {
        ok: false,
        code: "invalid_ownership_type",
        detail: `'${fieldPath("ownershipType")}' must be one of: ${VALID_OWNERSHIP_TYPES.join(", ")}.`,
        hint: "Omit ownershipType or pass INITIAL_ACQUISITION, BUSINESS_EXPANSION, OWNER_BUYOUT, or ESOP.",
      };
    }
  }

  if (
    raw.dealStructureType !== undefined &&
    raw.dealStructureType !== "asset" &&
    raw.dealStructureType !== "stock"
  ) {
    return {
      ok: false,
      code: "invalid_deal_structure",
      detail: `'${fieldPath("dealStructureType")}' must be 'asset' or 'stock'.`,
      hint: "Pass 'asset' or 'stock' for dealStructureType.",
    };
  }

  if (
    raw.reliesOnProjections !== undefined &&
    typeof raw.reliesOnProjections !== "boolean"
  ) {
    return {
      ok: false,
      code: "invalid_field_type",
      detail: `'${fieldPath("reliesOnProjections")}' must be a boolean.`,
      hint: "Pass true or false for reliesOnProjections.",
    };
  }

  for (const key of ["dealName", "industry"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "string") {
      return {
        ok: false,
        code: "invalid_field_type",
        detail: `'${fieldPath(key)}' must be a string when provided.`,
        hint: `Pass a plain string for '${key}' or omit it.`,
      };
    }
  }

  for (const [key, [min, max]] of Object.entries(OPTIONAL_NUMERIC_BOUNDS)) {
    const val = raw[key];
    if (val === undefined) continue;
    if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
      return {
        ok: false,
        code: "invalid_numeric_field",
        detail: `'${fieldPath(key)}' must be a finite number between ${min} and ${max}.`,
        hint: `Pass a numeric value within [${min}, ${max}] for '${key}'.`,
      };
    }
  }

  const effectiveBuyerEquityPct =
    raw.buyerEquityPct !== undefined ? raw.buyerEquityPct : 10;
  const effectiveStandbyPct =
    raw.sellerStandbyNotePct !== undefined ? raw.sellerStandbyNotePct : 0;
  const effectiveActivePct =
    raw.sellerActiveNotePct !== undefined ? raw.sellerActiveNotePct : 0;
  const totalCapitalStackPct =
    effectiveBuyerEquityPct + effectiveStandbyPct + effectiveActivePct;
  if (totalCapitalStackPct > 100 + 1e-9) {
    return {
      ok: false,
      code: "invalid_capital_stack",
      detail: `'${fieldPath("buyerEquityPct")}' + '${fieldPath("sellerStandbyNotePct")}' + '${fieldPath("sellerActiveNotePct")}' cannot exceed 100% (got ${Number(totalCapitalStackPct.toFixed(2))}%).`,
      hint: "Ensure buyerEquityPct + sellerStandbyNotePct + sellerActiveNotePct <= 100.",
    };
  }

  if (raw.addBacks !== undefined) {
    if (!Array.isArray(raw.addBacks) || raw.addBacks.length > 50) {
      return {
        ok: false,
        code: "invalid_add_backs",
        detail: `'${fieldPath("addBacks")}' must be an array of at most 50 add-back items.`,
        hint: "Pass an array of { label: string, amount: number, decision?: 'accept'|'haircut_50'|'reject' } objects.",
      };
    }
    for (let i = 0; i < raw.addBacks.length; i++) {
      const ab = raw.addBacks[i];
      if (!isPlainObject(ab)) {
        return {
          ok: false,
          code: "invalid_add_back_item",
          detail: `'${fieldPath(`addBacks[${i}]`)}' must be a JSON object.`,
          hint: "Each addBacks entry must be an object with { label, amount }.",
        };
      }
      const badAbKey = findDisallowedKey(ab, ADD_BACK_ALLOWED_KEYS);
      if (badAbKey !== null) {
        return {
          ok: false,
          code: "unknown_field",
          detail: `Unexpected or disallowed field '${fieldPath(`addBacks[${i}].${badAbKey}`)}'.`,
          hint: "Allowed addBacks item keys: id, label, amount, sellerNote, sourcePage, risk, riskReason, decision.",
        };
      }
      if (
        typeof ab.label !== "string" ||
        !ab.label.trim() ||
        typeof ab.amount !== "number" ||
        !Number.isFinite(ab.amount) ||
        ab.amount < 0 ||
        ab.amount > 100_000_000
      ) {
        return {
          ok: false,
          code: "invalid_add_back_item",
          detail: `'${fieldPath(`addBacks[${i}]`)}' requires non-empty string 'label' and finite numeric 'amount' between 0 and 100,000,000.`,
          hint: "Each addBacks entry must include { label, amount } with 0 <= amount <= 100000000.",
        };
      }
      for (const abStrKey of ["id", "sellerNote", "sourcePage", "riskReason"]) {
        if (ab[abStrKey] !== undefined && typeof ab[abStrKey] !== "string") {
          return {
            ok: false,
            code: "invalid_add_back_field",
            detail: `'${fieldPath(`addBacks[${i}].${abStrKey}`)}' must be a string when provided.`,
            hint: `Pass a plain string for '${abStrKey}' or omit it.`,
          };
        }
      }
      if (ab.decision !== undefined && !ADD_BACK_DECISION_SET.has(ab.decision)) {
        return {
          ok: false,
          code: "invalid_add_back_decision",
          detail: `'${fieldPath(`addBacks[${i}].decision`)}' must be 'accept', 'haircut_50', or 'reject'.`,
          hint: "Use accept, haircut_50, or reject.",
        };
      }
      if (ab.risk !== undefined && !ADD_BACK_RISK_SET.has(ab.risk)) {
        return {
          ok: false,
          code: "invalid_add_back_risk",
          detail: `'${fieldPath(`addBacks[${i}].risk`)}' must be 'low', 'medium', or 'high'.`,
          hint: "Use low, medium, or high.",
        };
      }
    }
  }

  const normalized = normalizeDealInput({ ...raw, regime });
  const evaluation = evaluateDeal(normalized);
  return { ok: true, input: normalized, evaluation };
}

const VERDICT_SORT_RANK = {
  APPROVED: 0,
  CAUTION: 1,
  REJECTED: 2,
};

export function evaluatePublicDealBatch(rawDeals) {
  const results = [];
  let green = 0;
  let yellow = 0;
  let red = 0;

  for (let i = 0; i < rawDeals.length; i++) {
    const validated = validateAndEvaluatePublicDeal(rawDeals[i], `deals[${i}]`);
    if (!validated.ok) return validated;

    const { input, evaluation } = validated;
    if (evaluation.verdict === "APPROVED") green += 1;
    else if (evaluation.verdict === "CAUTION") yellow += 1;
    else red += 1;

    results.push({
      index: i,
      dealName: input.dealName,
      industry: input.industry,
      regime: input.regime,
      input,
      evaluation,
    });
  }

  results.sort((a, b) => {
    const rankDiff =
      VERDICT_SORT_RANK[a.evaluation.verdict] -
      VERDICT_SORT_RANK[b.evaluation.verdict];
    if (rankDiff !== 0) return rankDiff;
    if (b.evaluation.dscr !== a.evaluation.dscr) {
      return b.evaluation.dscr - a.evaluation.dscr;
    }
    return a.index - b.index;
  });

  return {
    ok: true,
    totalEvaluated: results.length,
    summary: { green, yellow, red },
    results,
  };
}
