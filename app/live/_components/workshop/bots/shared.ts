import { CanvasTexture, MathUtils, SRGBColorSpace, type Texture } from "three";
import { BOT_AGENT_CONFIG, type BotAgent } from "./config";

export function wrapAngle(angle: number): number {
  return MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI;
}

export function dampAngle(current: number, target: number, lambda: number, delta: number): number {
  return current + wrapAngle(target - current) * (1 - Math.exp(-lambda * delta));
}

/**
 * Name tag: a small paper card with the agent's name, drawn once onto a canvas.
 * Shown as a billboard over each robot so the agents read at a glance.
 */
const tagTextures = new Map<BotAgent, CanvasTexture>();

export function getBotTagTexture(agent: BotAgent): Texture | null {
  if (typeof document === "undefined") return null;
  const cached = tagTextures.get(agent);
  if (cached) return cached;
  const config = BOT_AGENT_CONFIG[agent];
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 88;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const radius = 20;
  ctx.fillStyle = "#f4f2ef";
  ctx.strokeStyle = "#e4e1dd";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, radius);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = config.accent;
  ctx.beginPath();
  ctx.arc(34, canvas.height / 2, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#111111";
  ctx.font = "600 32px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(config.displayName, 58, canvas.height / 2 + 2);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  tagTextures.set(agent, texture);
  return texture;
}
