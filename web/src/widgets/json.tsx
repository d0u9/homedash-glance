import { InputStatus } from "./InputStatus";
import { defineWidget, type WidgetProps } from "./types";

function Json({ inputs, text }: WidgetProps<Record<string, never>>) {
  const input = inputs.value;
  if (!input) return null;
  return (
    <div>
      {input.hasValue && <pre>{JSON.stringify(input.value, null, 2)}</pre>}
      <InputStatus input={input} text={text} />
    </div>
  );
}

// json shows a bound value as formatted JSON, for checking sources.
export const json = defineWidget({
  type: "json",
  sizes: ["small", "medium", "large", "xlarge"],
  inputs: { value: null },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Json,
});
