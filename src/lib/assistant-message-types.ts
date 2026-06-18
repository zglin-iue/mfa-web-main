export type AssistantImageArtifact = {
  kind: "image";
  url: string;
  alt: string;
  title?: string;
  caption?: string;
  mimeType?: "image/png";
  width?: number;
  height?: number;
  source?: "python" | "markdown";
};

export type AssistantArtifact = AssistantImageArtifact;
