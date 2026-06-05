import { mock } from "bun:test";

mock.module("@earendil-works/pi-coding-agent", () => ({
  getAgentDir() {
    return process.env.PI_CODING_AGENT_DIR ?? "/tmp/pi-agent-selector-test";
  },
  parseFrontmatter(content: string) {
    const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!match) return { frontmatter: {}, body: content };

    const frontmatter: Record<string, unknown> = {};
    for (const line of match[1].split(/\r?\n/)) {
      const separator = line.indexOf(":");
      if (separator < 0) continue;
      frontmatter[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
    }

    return { frontmatter, body: match[2] };
  },
}));
