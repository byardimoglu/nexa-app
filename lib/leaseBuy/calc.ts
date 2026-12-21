export type RateMode = "annual" | "monthly";

export type BuyInputs = {
  unitPrice: number; // TRY
  vehicleCount: number;
  downPayment: number; // TRY
  creditAmount: number; // TRY
  termMonths: number;
  interestRatePercent: number; // annual nominal %
  annualDepreciationPercent: number; // %
  saleAfterMonths: number;
};

export type LeaseInputs = {
  monthlyLease: number; // TRY
  termMonths: number;
  upfrontPayment: number; // TRY
  includedServices?: string;
  taxAdvantageTotal?: number; // TRY, optional (reduces cost)
};

export type AltInvestment = {
  ratePercent: number;
  rateMode: RateMode;

  // Prevent hidden assumptions about what "capital" means.
  // This basis is explicitly chosen by the user.
  capitalBasis: "downPayment" | "creditAmount" | "totalCashOut";
};

export type LeaseBuyInputs = {
  vehicleId: string;
  vehicleLabel?: string;
  createdAtIso?: string;
  reportNo?: string;

  buy: BuyInputs;
  lease: LeaseInputs;
  altInvestment: AltInvestment;
};

export type BuyMetrics = {
  monthlyPayment: number;
  totalLoanRepayment: number;
  estimatedSalePrice: number;
  netBuyCost: number;
  investmentReturn: number;
  realBuyCost: number;
};

export type LeaseMetrics = {
  totalLeasePayments: number;
  netLeaseCost: number;
};

export type LeaseStrategyMetrics = {
  capitalBase: number;
  futureValueAtLeaseEnd: number;
  investmentGainAtLeaseEnd: number;
  estimatedMonthlyInvestmentIncome: number;
  leaseCoverageRatio: number;
  netLeaseCostAfterInvestment: number;
  canInvestmentIncomeCoverLease: boolean;
};

export type KsoVerdict = {
  kso: number;
  verdict: "BUY_STRONG" | "NEUTRAL" | "LEASE";
  verdictText: string;
  recommended: "SATIN_ALMA" | "KIRALAMA" | "NOTR";
};

export type LeaseBuyResult = {
  ok: true;
  buy: BuyMetrics;
  lease: LeaseMetrics;
  leaseStrategy: LeaseStrategyMetrics;
  kso: KsoVerdict;
  executiveSummary: string;
};

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

export function validateLeaseBuyInputs(input: LeaseBuyInputs): string[] {
  const e: string[] = [];

  const b = input.buy;
  const l = input.lease;
  const a = input.altInvestment;

  // Vehicle selection is optional at this stage; user may not have a vehicle list ready.
  // We still persist vehicle_id when provided.

  if (!isFiniteNumber(b.unitPrice) || b.unitPrice < 0) e.push("Araç birim fiyatı geçersiz.");
  if (!Number.isFinite(b.vehicleCount) || b.vehicleCount < 1) e.push("Araç adedi en az 1 olmalı.");

  if (!isFiniteNumber(b.downPayment) || b.downPayment < 0) e.push("Peşinat geçersiz.");
  if (!isFiniteNumber(b.creditAmount) || b.creditAmount < 0) e.push("Kredi tutarı geçersiz.");
  if (!Number.isFinite(b.termMonths) || b.termMonths < 1 || b.termMonths > 120) e.push("Vade (ay) 1-120 arasında olmalı.");
  if (!isFiniteNumber(b.interestRatePercent) || b.interestRatePercent < 0 || b.interestRatePercent > 300) e.push("Faiz oranı geçersiz.");

  if (!isFiniteNumber(b.annualDepreciationPercent) || b.annualDepreciationPercent < 0 || b.annualDepreciationPercent > 100) {
    e.push("Yıllık değer kaybı %0-%100 arasında olmalı.");
  }
  if (!Number.isFinite(b.saleAfterMonths) || b.saleAfterMonths < 1 || b.saleAfterMonths > 240) {
    e.push("Satış süresi (ay) 1-240 arasında olmalı.");
  }

  if (!isFiniteNumber(l.monthlyLease) || l.monthlyLease < 0) e.push("Aylık kira bedeli geçersiz.");
  if (!Number.isFinite(l.termMonths) || l.termMonths < 1 || l.termMonths > 240) e.push("Kira süresi (ay) 1-240 arasında olmalı.");
  if (!isFiniteNumber(l.upfrontPayment) || l.upfrontPayment < 0) e.push("İlk ödeme / peşinat geçersiz.");
  if (l.taxAdvantageTotal != null && (!isFiniteNumber(l.taxAdvantageTotal) || l.taxAdvantageTotal < 0)) {
    e.push("Vergi avantajı toplamı geçersiz.");
  }

  if (!isFiniteNumber(a.ratePercent) || a.ratePercent < 0 || a.ratePercent > 300) e.push("Alternatif yatırım getirisi geçersiz.");

  return e;
}

function monthlyRateFrom(input: AltInvestment): number {
  const r = Math.max(0, input.ratePercent) / 100;
  if (input.rateMode === "monthly") return r;
  // Convert annual effective to monthly effective
  return Math.pow(1 + r, 1 / 12) - 1;
}

function amortizedPayment(principal: number, monthlyRate: number, months: number): number {
  const P = Math.max(0, principal);
  const n = Math.max(1, Math.trunc(months));
  const r = Math.max(0, monthlyRate);
  if (P === 0) return 0;
  if (r === 0) return P / n;
  const factor = Math.pow(1 + r, n);
  return (P * r * factor) / (factor - 1);
}

function futureValue(principal: number, monthlyRate: number, months: number): number {
  const P = Math.max(0, principal);
  const r = Math.max(0, monthlyRate);
  const n = Math.max(0, Math.trunc(months));
  return P * Math.pow(1 + r, n);
}

export function calcLeaseBuy(input: LeaseBuyInputs): LeaseBuyResult {
  const errors = validateLeaseBuyInputs(input);
  if (errors.length) {
    throw new Error(errors[0]);
  }

  const b = input.buy;
  const l = input.lease;
  const a = input.altInvestment;

  const totalAssetPrice = Math.max(0, b.unitPrice) * Math.max(1, Math.trunc(b.vehicleCount));

  // Loan amortization uses annual nominal interest rate as provided.
  const loanMonthlyRate = Math.max(0, b.interestRatePercent) / 100 / 12;
  const monthlyPayment = amortizedPayment(b.creditAmount, loanMonthlyRate, b.termMonths);
  const totalLoanRepayment = monthlyPayment * Math.max(1, Math.trunc(b.termMonths));

  // Depreciation: compound annual, prorated by months.
  const depAnnual = clamp(b.annualDepreciationPercent, 0, 100) / 100;
  const depMonthly = Math.pow(1 - depAnnual, 1 / 12);
  const monthsToSale = Math.max(1, Math.trunc(b.saleAfterMonths));
  const estimatedSalePrice = totalAssetPrice * Math.pow(depMonthly, monthsToSale);

  const netBuyCost = Math.max(0, b.downPayment) + totalLoanRepayment - estimatedSalePrice;

  // Alternative investment return depends on user-selected capital basis.
  const altMonthlyRate = monthlyRateFrom(a);
  const capitalBase = (() => {
    if (a.capitalBasis === "downPayment") return Math.max(0, b.downPayment);
    if (a.capitalBasis === "creditAmount") return Math.max(0, b.creditAmount);
    // totalCashOut: down payment + total installments (ignores resale inflow by design)
    return Math.max(0, b.downPayment) + totalLoanRepayment;
  })();
  const investmentReturn = Math.max(0, futureValue(capitalBase, altMonthlyRate, monthsToSale) - capitalBase);

  // As required by spec: Real Buy = Net Buy - Investment Return
  const realBuyCost = netBuyCost - investmentReturn;

  const totalLeasePayments = Math.max(0, l.monthlyLease) * Math.max(1, Math.trunc(l.termMonths));
  const taxAdvantage = Math.max(0, l.taxAdvantageTotal ?? 0);
  const netLeaseCost = Math.max(0, l.upfrontPayment) + totalLeasePayments - taxAdvantage;
  const leaseFutureValue = futureValue(capitalBase, altMonthlyRate, Math.max(1, Math.trunc(l.termMonths)));
  const leaseInvestmentGain = Math.max(0, leaseFutureValue - capitalBase);
  const estimatedMonthlyInvestmentIncome = capitalBase * altMonthlyRate;
  const leaseCoverageRatio = l.monthlyLease > 0 ? estimatedMonthlyInvestmentIncome / l.monthlyLease : 0;
  const netLeaseCostAfterInvestment = netLeaseCost - leaseInvestmentGain;
  const canInvestmentIncomeCoverLease = l.monthlyLease <= 0 ? true : estimatedMonthlyInvestmentIncome >= l.monthlyLease;

  const ksoRaw = netLeaseCost === 0 ? Number.POSITIVE_INFINITY : netBuyCost / netLeaseCost;
  const kso = Number.isFinite(ksoRaw) ? ksoRaw : Number.POSITIVE_INFINITY;

  const verdict: KsoVerdict = (() => {
    if (kso < 0.9) {
      return {
        kso,
        verdict: "BUY_STRONG",
        recommended: "SATIN_ALMA",
        verdictText:
          "KSO < 0.9 → Satın alma güçlü şekilde avantajlı. Bu eşikler yatırım kararlarında kullanılan anlamlılık aralıkları olarak analitik bir referans sunar.",
      };
    }
    if (kso <= 1.1) {
      return {
        kso,
        verdict: "NEUTRAL",
        recommended: "NOTR",
        verdictText:
          "0.9 – 1.1 → Kararsız / nötr bölge. Bu eşikler yatırım kararlarında kullanılan anlamlılık aralıkları olarak analitik bir referans sunar.",
      };
    }
    return {
      kso,
      verdict: "LEASE",
      recommended: "KIRALAMA",
      verdictText:
        "> 1.1 → Kiralama avantajlı. Bu eşikler yatırım kararlarında kullanılan anlamlılık aralıkları olarak analitik bir referans sunar.",
    };
  })();

  const recommendedLabel = verdict.recommended === "SATIN_ALMA" ? "SATIN ALMA" : verdict.recommended === "KIRALAMA" ? "KİRALAMA" : "KARARSIZ / NÖTR";
  const coverageText = l.monthlyLease <= 0
    ? "Kira ödemesi tanımlanmadığı için yatırım getirisi ile kira karşılama hesabı nötr kalmıştır."
    : canInvestmentIncomeCoverLease
      ? "Satın almaya ayrılacak sermayenin yatırıma yönlendirilmesi halinde tahmini aylık getiri kira ödemesini karşılayabilecek seviyededir."
      : "Satın almaya ayrılacak sermayenin yatırıma yönlendirilmesi halinde oluşan tahmini aylık getiri kira ödemesini tek başına tam karşılamamaktadır."
      ;
  const adjustedComparisonText = netLeaseCostAfterInvestment < realBuyCost
    ? "Yatırım etkisi dahil edildiğinde kiralama stratejisinin düzeltilmiş toplam maliyeti satın almadan daha avantajlı görünmektedir."
    : netLeaseCostAfterInvestment > realBuyCost
      ? "Yatırım etkisi dahil edildiğinde satın alma stratejisinin düzeltilmiş toplam maliyeti daha avantajlı görünmektedir."
      : "Yatırım etkisi dahil edildiğinde iki strateji birbirine oldukça yakın görünmektedir."
      ;

  const executiveSummary =
    "Bu rapor, araç edinim yöntemlerinin operasyonel ihtiyaçtan bağımsız olarak\n" +
    "sermaye verimliliği açısından karşılaştırılması amacıyla hazırlanmıştır.\n\n" +
    "Yapılan analiz sonucunda, mevcut varsayımlar altında\n" +
    `[${recommendedLabel}] seçeneğinin toplam ekonomik maliyet açısından\n` +
    "daha avantajlı olduğu görülmektedir.\n\n" +
    "Değerlendirme; yalnızca görünen nakit çıkışlarını değil,\n" +
    "alternatif yatırım getirisi, fırsat maliyeti ve sermayenin\n" +
    "kullanım etkinliğini birlikte ele alan bütüncül bir finansal yaklaşım sunmaktadır.\n\n" +
    `${coverageText}\n` +
    `${adjustedComparisonText}`;

  return {
    ok: true,
    buy: {
      monthlyPayment,
      totalLoanRepayment,
      estimatedSalePrice,
      netBuyCost,
      investmentReturn,
      realBuyCost,
    },
    lease: {
      totalLeasePayments,
      netLeaseCost,
    },
    leaseStrategy: {
      capitalBase,
      futureValueAtLeaseEnd: leaseFutureValue,
      investmentGainAtLeaseEnd: leaseInvestmentGain,
      estimatedMonthlyInvestmentIncome,
      leaseCoverageRatio,
      netLeaseCostAfterInvestment,
      canInvestmentIncomeCoverLease,
    },
    kso: verdict,
    executiveSummary,
  };
}
