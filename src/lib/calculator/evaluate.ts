// Pure calculator math, ported from the old OrderCalculator
// (v18.16.9): standard precedence, fund summary, result formatting.
// No DB or UI here, so every rule is unit-testable on its own.

export type CalcOperator = "+" | "-" | "*" | "/";

export const CALC_OPERATORS: { value: CalcOperator; symbol: string }[] = [
  { value: "+", symbol: "+" },
  { value: "-", symbol: "−" },
  { value: "*", symbol: "×" },
  { value: "/", symbol: "÷" },
];

// Old resultFormat: Rp with a − prefix for negatives, up to 2
// fraction digits (× and ÷ can produce fractions).
export function formatCalcResult(value: number): string {
  const abs = Math.abs(value);
  const formatted = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(abs);
  return (value < 0 ? "−Rp" : "Rp") + formatted;
}

export function safeFormatCalcResult(value: number): string {
  return Number.isFinite(value) ? formatCalcResult(value) : "—";
}

// The expression line: "Rp150.000 + Rp100.000".
export function calcExpression(values: number[], operators: CalcOperator[]): string {
  const symbol: Record<CalcOperator, string> = { "+": "+", "-": "−", "*": "×", "/": "÷" };
  return values
    .map(
      (v, i) =>
        formatCalcResult(v) +
        (i < values.length - 1 ? ` ${symbol[operators[i] ?? "+"]} ` : ""),
    )
    .join("");
}

// Standard precedence: fold × and ÷ into terms first, then + and −.
// Division by zero is an error, like the old app.
export function evaluateCalc(
  values: number[],
  operators: CalcOperator[],
): { result: number } | { error: string } {
  if (!values.length) return { result: 0 };
  const terms = [values[0]];
  const addOps: CalcOperator[] = [];
  for (let i = 0; i < operators.length; i++) {
    const op = operators[i];
    const next = values[i + 1];
    if (op === "*") terms[terms.length - 1] *= next;
    else if (op === "/") {
      if (next === 0) return { error: "Tidak dapat membagi dengan nol." };
      terms[terms.length - 1] /= next;
    } else {
      addOps.push(op);
      terms.push(next);
    }
  }
  let result = terms[0];
  for (let j = 0; j < addOps.length; j++) {
    result = addOps[j] === "-" ? result - terms[j + 1] : result + terms[j + 1];
  }
  if (!Number.isFinite(result)) return { error: "Hasil di luar rentang yang dapat dihitung." };
  return { result };
}

// The fund summary under the result: the fund the customer handed
// over, the remaining balance against the plain sum of the selected
// orders' nominals (not the expression result), and the short-fund
// alert. Mirrors the old renderFundSummary exactly.
export interface CalcFundSummary {
  fundLabel: string;
  remainingLabel: string;
  isNegative: boolean;
  alert: string | null;
}

export function calcFundSummary(
  fundRaw: string,
  selectedTotal: number,
): CalcFundSummary {
  const empty: CalcFundSummary = {
    fundLabel: "—",
    remainingLabel: "—",
    isNegative: false,
    alert: null,
  };
  const raw = fundRaw.trim();
  if (!raw) return empty;
  const fund = Number(raw);
  if (!Number.isFinite(fund) || fund < 0) return empty;
  const remaining = fund - selectedTotal;
  return {
    fundLabel: formatCalcResult(fund),
    remainingLabel: formatCalcResult(remaining),
    isNegative: remaining < 0,
    alert:
      remaining < 0
        ? `Dana tidak cukup. Kekurangan ${formatCalcResult(Math.abs(remaining))}.`
        : null,
  };
}

// The note under the result block, by canvas state.
export function calcResultNote(itemCount: number, mode: "total" | "due"): string {
  if (itemCount === 0)
    return "Hasil diperbarui otomatis. Operasi mengikuti aturan matematika biasa (× dan ÷ lebih dulu).";
  if (itemCount === 1)
    return "Tambahkan pesanan lain dan pilih operasi untuk menghitung gabungan.";
  return `${itemCount} pesanan dihitung sebagai ${
    mode === "due" ? "sisa tagihan" : "tagihan total"
  }.`;
}
