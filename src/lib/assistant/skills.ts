import "server-only";

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const SKILLS_ROOT = path.join(process.cwd(), "skills");
const SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_SKILL_LENGTH = 16_000;

export type AssistantSkillSummary = {
  name: string;
  description: string;
};

function parseSkillFrontmatter(markdown: string) {
  const match = markdown.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
  if (!match) {
    return { description: markdown.split(/\r?\n/).find((line) => line.trim())?.replace(/^#\s*/, "").trim() || "" };
  }

  const fields = match[1];
  const description = fields.match(/^description:\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, "") || "";
  return { description };
}

function getSkillFilePath(name: string) {
  if (!SKILL_NAME_PATTERN.test(name)) {
    throw new Error("Skill 名称格式无效。");
  }

  const skillPath = path.resolve(SKILLS_ROOT, name, "SKILL.md");
  if (!skillPath.startsWith(`${SKILLS_ROOT}${path.sep}`)) {
    throw new Error("Skill 路径无效。");
  }
  return skillPath;
}

export async function listAssistantSkills(): Promise<AssistantSkillSummary[]> {
  try {
    const entries = await readdir(SKILLS_ROOT, { withFileTypes: true });
    const summaries = await Promise.all(entries
      .filter((entry) => entry.isDirectory() && SKILL_NAME_PATTERN.test(entry.name))
      .map(async (entry) => {
        try {
          const markdown = await readFile(getSkillFilePath(entry.name), "utf8");
          return {
            name: entry.name,
            description: parseSkillFrontmatter(markdown).description,
          };
        } catch {
          return null;
        }
      }));

    return summaries.filter((item): item is AssistantSkillSummary => item !== null).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function readAssistantSkill(name: string) {
  const markdown = await readFile(getSkillFilePath(name), "utf8");
  return markdown.slice(0, MAX_SKILL_LENGTH);
}
