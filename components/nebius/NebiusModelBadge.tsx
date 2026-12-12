import { formatNebiusBadgeText, type NebiusBadgeTelemetry } from "./format";

export interface NebiusModelBadgeProps {
  telemetry: NebiusBadgeTelemetry | null | undefined;
  className?: string;
}

export function NebiusModelBadge({ telemetry, className }: NebiusModelBadgeProps) {
  const text = formatNebiusBadgeText(telemetry);
  if (!text || !telemetry) return null;
  const fallback = telemetry.provider === "openai-fallback";
  const classes = [
    "inline-flex items-center gap-2 rounded-full border border-[#2A2A2A] bg-[#161616] px-3 py-1 font-mono text-xs text-[#A3A3A3]",
    className
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={classes} data-testid="nebius-model-badge" data-provider={telemetry.provider ?? "nebius"}>
      <span className="h-1.5 w-1.5 rounded-full bg-[#C8102E]" aria-hidden="true" />
      <span className="text-white">{text}</span>
      <span>{fallback ? "OpenAI fallback" : "open model on Nebius"}</span>
    </span>
  );
}
