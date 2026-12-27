import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { pathToFileURL } from "node:url";

const examples = new Set([
  ".env.example",
  ".env.test.example",
  "deploy.env.example",
]);
const localFiles = [
  /(^|\/)(?:\.env(?:\..*)?|[^/]+\.env|[^/]+\.local\.[^/]+)$/i,
  /(^|\/)(?:\.local|\.git-backup|\.pgdata|\.venv|\.impeccable|node_modules|dist|coverage|playwright-report|test-results|__pycache__|\.[^/]*cache)\//i,
  /^(?:data|evals\/runs|evidence)\//i,
  /\.(?:log|zip|pem|key|pyc)$/i,
];

// Resolve links against the tracked paths. Local files and Windows' case
// insensitivity can otherwise hide broken links until a reviewer clones.
export function checkRepository(
  files: string[],
  read: (file: string) => string,
) {
  const problems: string[] = [];
  const paths = new Set(files);
  for (const file of files) {
    if (!examples.has(file) && localFiles.some((pattern) => pattern.test(file)))
      problems.push("Local or generated file tracked: " + file);
    if (!file.endsWith(".md")) continue;
    for (const [, url] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(?:[a-z]+:|#|\/\/)/i.test(url)) continue;
      const [relative] = url.split(/[?#]/);
      const target = posix
        .join(posix.dirname(file), decodeURIComponent(relative))
        .replace(/\/$/, "");
      if (
        !paths.has(target) &&
        !files.some((path) => path.startsWith(target + "/"))
      )
        problems.push(file + " links to an untracked path: " + url);
    }
  }
  return problems;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  const problems = checkRepository(files, (file) => readFileSync(file, "utf8"));
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
  } else
    console.log(
      "Checked " + files.length + " tracked files and local Markdown links.",
    );
}
