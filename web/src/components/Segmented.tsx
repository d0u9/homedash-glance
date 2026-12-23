interface Props<T extends string> {
  options: readonly T[];
  value: T;
  onPick: (v: T) => void;
  label: (v: T) => string;
  className?: string;
  describe?: (v: T) => string; // an option in words, when its label is a sign
}

// Segmented picks one of a few options, all in sight.
export function Segmented<T extends string>(props: Props<T>) {
  const { options, value, onPick, label, className = "", describe } = props;
  return (
    <div className={`segmented ${className}`}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          className={o === value ? "on" : ""}
          aria-pressed={o === value}
          aria-label={describe?.(o)}
          title={describe?.(o)}
          onClick={() => onPick(o)}
        >
          {label(o)}
        </button>
      ))}
    </div>
  );
}
