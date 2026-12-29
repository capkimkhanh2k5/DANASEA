import { formatVnd } from '../../utils/formatVnd';
import './money.css';

interface MoneyAmountProps {
  amount: number | null | undefined;
  className?: string;
  fit?: boolean;
  whole?: boolean;
}

export function MoneyAmount({ amount, className, fit = false, whole = false }: MoneyAmountProps) {
  const value = formatVnd(amount, whole);
  return fit ? (
    <span className={`money-fit ${className ?? ''}`}>
      <span className="money-amount">{value}</span>
    </span>
  ) : <span className={`money-amount ${className ?? ''}`}>{value}</span>;
}
