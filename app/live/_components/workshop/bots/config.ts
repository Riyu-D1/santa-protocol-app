export const BOT_AGENT_IDS = ["santa", "interviewer", "giftscout", "matchmaker", "treasurer"] as const;

export type BotAgent = (typeof BOT_AGENT_IDS)[number];

export type BotState = "idle" | "walk" | "work" | "handoff" | "celebrate";

export type BotAccessoryParent = "head" | "torso" | "rightHandSocket";

export interface BotAccessoryMount {
  parent: BotAccessoryParent;
  position: readonly [number, number, number];
  rotation: readonly [number, number, number];
  scale: number;
}

export type BotHat = "santa" | "elf" | "top" | "none";

export interface BotAgentConfig {
  id: BotAgent;
  displayName: string;
  accent: string;
  /** Body tint for the rigged robot's Main material. */
  tint: string;
  hat: BotHat;
  /** Scarf ring colour; null for no scarf. */
  scarf: string | null;
  tagTexture: string;
  accessoryMount: BotAccessoryMount;
}

export const BOT_AGENT_CONFIG: Record<BotAgent, BotAgentConfig> = {
  santa: {
    id: "santa",
    displayName: "Santa",
    accent: "#c8102e",
    tint: "#c8102e",
    hat: "santa",
    scarf: "#c8102e",
    tagTexture: "/agents/tags/santa.jpg",
    accessoryMount: {
      parent: "head",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: 1
    }
  },
  interviewer: {
    id: "interviewer",
    displayName: "Interviewer",
    accent: "#1F7A4D",
    tint: "#1f7a4d",
    hat: "elf",
    scarf: "#c8102e",
    tagTexture: "/agents/tags/interviewer.jpg",
    accessoryMount: {
      parent: "torso",
      position: [0.08, 0.75, 0.29],
      rotation: [-0.16, 0.08, -0.08],
      scale: 1
    }
  },
  giftscout: {
    id: "giftscout",
    displayName: "Gift Scout",
    accent: "#1F8A8A",
    tint: "#2f8f83",
    hat: "elf",
    scarf: "#8e0b20",
    tagTexture: "/agents/tags/giftscout.jpg",
    accessoryMount: {
      parent: "head",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: 1
    }
  },
  matchmaker: {
    id: "matchmaker",
    displayName: "Matchmaker",
    accent: "#6E5AA6",
    tint: "#7d6a9f",
    hat: "none",
    scarf: "#c8102e",
    tagTexture: "/agents/tags/matchmaker.jpg",
    accessoryMount: {
      parent: "torso",
      position: [0.14, 0.82, 0.226],
      rotation: [0, 0, 0.05],
      scale: 0.92
    }
  },
  treasurer: {
    id: "treasurer",
    displayName: "Treasurer",
    accent: "#C4A35A",
    tint: "#c4a35a",
    hat: "top",
    scarf: null,
    tagTexture: "/agents/tags/treasurer.jpg",
    accessoryMount: {
      parent: "rightHandSocket",
      position: [0.045, -0.015, 0.035],
      rotation: [0, 0, 0],
      scale: 0.86
    }
  }
};
