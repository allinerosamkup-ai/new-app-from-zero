import NumberFlow from "@number-flow/react";
import { resolveIntlLocale } from "../../i18n";

/**
 * Número que rola dígito a dígito quando o valor real muda (NumberFlow,
 * MIT). Usado na frequência e nas médias — o número é dado de verdade,
 * a animação só mostra a mudança. Respeita prefers-reduced-motion por
 * padrão da biblioteca; tabular-nums evita o sufixo dançando.
 * Em pt-BR o decimal sai com vírgula (7,5), como se escreve aqui.
 */
export function AnimatedScore({
  value,
  decimals = 1,
  suffix,
  ariaLabel,
}: {
  value: number | null | undefined;
  decimals?: number;
  suffix?: string;
  ariaLabel?: string;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span aria-label={ariaLabel}>—</span>;
  }
  return (
    <NumberFlow
      value={value}
      locales={resolveIntlLocale()}
      format={{ minimumFractionDigits: decimals, maximumFractionDigits: decimals }}
      suffix={suffix}
      aria-label={ariaLabel}
      style={{ fontVariantNumeric: "tabular-nums" }}
    />
  );
}
