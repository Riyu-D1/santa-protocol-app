export interface ScoutIdea {
  title: string;
  why: string;
  est_price_minor: number;
  currency: string;
  url: string | null;
  source: "llm" | "search";
  is_mock: boolean;
}

export interface IdeaRequest {
  budgetMinor: number;
  currency: string;
  likes: string[];
  dislikes: string[];
  notes: string | null;
  sizes: Record<string, unknown>;
  visionSummary: string | null;
}

export type IdeaGenerator = (request: IdeaRequest) => Promise<ScoutIdea[]>;
