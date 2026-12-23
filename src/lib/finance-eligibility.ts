/**
 * Rule-based loan eligibility check (not real AI).
 *
 * A simple, transparent rule set: the CIBIL score band decides the indicative
 * interest rate and the share of monthly income (FOIR) that can go to the EMI.
 * The maximum loan is the principal whose EMI fits inside that share. Anything
 * above it is capped and reported as the approved amount.
 *
 * These numbers are indicative only — the note always tells the customer that
 * final approval depends on bank verification.
 */
import { emiBreakdown, monthlyEmi } from "@/lib/finance-partners";

export const ELIGIBILITY_NOTE = "Final approval depends on bank verification.";

/** Indicative annual insurance premium as a share of the loan amount. */
export const INSURANCE_RATE_ANNUAL = 0.015;

export const optionalInsuranceMonthly = (loanAmount: number): number => {
  if (!Number.isFinite(loanAmount) || loanAmount <= 0) return 0;
  return Math.round((loanAmount * INSURANCE_RATE_ANNUAL) / 12);
};

export type EligibilityInput = {
  monthlyIncome: number;
  cibilScore: number;
  loanAmount: number;
  tenureMonths: number;
};

export type EligibilityResult = {
  eligible: boolean;
  approvedAmount: number;
  rate: number;
  tenureMonths: number;
  emi: number;
  maxEmi: number;
  insuranceMonthly: number;
  totalMonthlyOutflow: number;
  cibilBand: string;
  message: string;
  note: string;
};

type CibilBand = { label: string; rate: number; foir: number };

const bandFor = (score: number): CibilBand => {
  if (score >= 750) return { label: "Excellent", rate: 9.5, foir: 0.55 };
  if (score >= 700) return { label: "Good", rate: 10.75, foir: 0.5 };
  if (score >= 650) return { label: "Average", rate: 12.5, foir: 0.45 };
  if (score >= 600) return { label: "Below average", rate: 14.5, foir: 0.4 };
  return { label: "Low / no score", rate: 16.5, foir: 0.35 };
};

/** Principal that a given monthly EMI supports at a rate and tenure. */
export const maxPrincipalFor = (maxEmi: number, annualRatePercent: number, months: number) => {
  if (maxEmi <= 0 || months <= 0) return 0;
  const r = annualRatePercent / 12 / 100;
  if (r === 0) return maxEmi * months;
  const factor = (1 + r) ** months;
  return (maxEmi * (factor - 1)) / (r * factor);
};

const inr = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

export function checkEligibility(input: EligibilityInput): EligibilityResult {
  const income = Number.isFinite(input.monthlyIncome) ? Math.max(0, input.monthlyIncome) : 0;
  const score = Number.isFinite(input.cibilScore) ? input.cibilScore : 0;
  const requested = Number.isFinite(input.loanAmount) ? Math.max(0, input.loanAmount) : 0;
  const months = Number.isFinite(input.tenureMonths) && input.tenureMonths > 0 ? input.tenureMonths : 60;

  const band = bandFor(score);
  const maxEmi = Math.round(income * band.foir);
  const maxLoan = maxPrincipalFor(maxEmi, band.rate, months);
  const capped = Math.max(0, Math.min(requested, Math.floor(maxLoan / 1000) * 1000));
  const eligible = income > 0 && requested > 0 && capped >= 10000;

  if (!eligible) {
    const maxText = maxLoan >= 10000 ? ` Maximum eligible loan: ${inr(Math.floor(maxLoan / 1000) * 1000)}.` : "";
    return {
      eligible: false,
      approvedAmount: 0,
      rate: band.rate,
      tenureMonths: months,
      emi: 0,
      maxEmi,
      insuranceMonthly: 0,
      totalMonthlyOutflow: 0,
      cibilBand: band.label,
      message: `Not eligible for this loan at your income and CIBIL score.${maxText}`,
      note: ELIGIBILITY_NOTE,
    };
  }

  const emi = Math.round(monthlyEmi(capped, band.rate, months));
  const insuranceMonthly = optionalInsuranceMonthly(capped);
  return {
    eligible: true,
    approvedAmount: capped,
    rate: band.rate,
    tenureMonths: months,
    emi,
    maxEmi,
    insuranceMonthly,
    totalMonthlyOutflow: emi + insuranceMonthly,
    cibilBand: band.label,
    message: `You are eligible for ${inr(capped)} at ${band.rate}% — Estimated EMI: ${inr(emi)}/month.`,
    note: ELIGIBILITY_NOTE,
  };
}

/** Re-exported for the EMI calculator's own breakdown. */
export { emiBreakdown };
