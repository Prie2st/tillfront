import { useEffect, useState } from "react";
import { formatLocal, usdPer, type Currency } from "../lib/fx";

/** "≈ R$ 11.20" for a USDC amount, from Reflector's on-chain rate. Renders nothing if no rate. */
export function Local({
  units,
  cur,
  prefix = "≈ ",
  suffix = "",
}: {
  units: bigint;
  cur: Currency | null;
  prefix?: string;
  suffix?: string;
}) {
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setRate(null);
    if (cur) void usdPer(cur).then((r) => alive && setRate(r?.usdPer ?? null));
    return () => {
      alive = false;
    };
  }, [cur]);
  if (!cur || rate === null) return null;
  return (
    <span title={`Reflector oracle rate: 1 ${cur} = ${rate.toFixed(4)} USD`}>
      {prefix}
      {formatLocal(units, cur, rate)}
      {suffix}
    </span>
  );
}
