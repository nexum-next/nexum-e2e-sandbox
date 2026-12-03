import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { linkSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const profilePath = ".harness/github/profile.json";
const shaPattern = /^[a-f0-9]{40}$/;
const taskPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const policyPathPattern = /^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

function git(dir, ...args) {
  try {
    return execFileSync("git", ["--no-replace-objects", "-C", dir, ...args], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    throw new Error("Git operation failed: " + args[0]);
  }
}

function commit(dir, value) {
  if (typeof value !== "string" || !shaPattern.test(value) || git(dir, "cat-file", "-t", value).trim() !== "commit") {
    throw new Error("Expected a full Git commit SHA");
  }
  return value;
}

function defaultBaseline(dir) {
  let ref;
  try { ref = git(dir, "symbolic-ref", "--quiet", "refs/remotes/origin/HEAD").trim(); }
  catch { throw new Error("Set origin/HEAD with git remote set-head origin --auto, or provide a baseline SHA"); }
  if (!ref.startsWith("refs/remotes/origin/")) throw new Error("origin/HEAD must reference an origin branch");
  return git(dir, "rev-parse", "--verify", ref).trim();
}

function loadProfile(dir, baseline) {
  const bytes = git(dir, "show", baseline + ":" + profilePath);
  const profile = JSON.parse(bytes);
  const { checker } = profile;
  if (profile.schemaVersion !== 1 || typeof profile.profile !== "string"
      || !/^\.harness\/skills\/[a-z0-9-]+\/SKILL\.md$/.test(profile.rulesPath)
      || checker?.id !== "local-artifact-boundary"
      || ![checker.deniedPrefixes, checker.deniedBasenames, checker.deniedTaskArtifacts]
        .every((list) => Array.isArray(list) && list.every((name) => typeof name === "string" && /^[a-z0-9._/-]+$/.test(name)))) {
    throw new Error("Unsupported Git Harness profile");
  }
  const rules = checker.requiredChanges ?? [];
  if (!Array.isArray(rules) || !rules.every((rule) => rule && typeof rule.id === "string" && taskPattern.test(rule.id)
      && typeof rule.whenUnder === "string" && policyPathPattern.test(rule.whenUnder)
      && typeof rule.requireFile === "string" && policyPathPattern.test(rule.requireFile)
      && !rule.requireFile.startsWith(rule.whenUnder + "/"))
      || new Set(rules.map((rule) => rule.id)).size !== rules.length) {
    throw new Error("Invalid requiredChanges in Git Harness profile");
  }
  const remote = git(dir, "remote", "get-url", "origin").trim();
  const match = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)\/?$/i.exec(remote);
  if (typeof profile.repository !== "string"
      || match?.[1].replace(/\.git$/i, "").toLowerCase() !== profile.repository.toLowerCase()) {
    throw new Error("origin does not match the GitHub repository in the locked profile");
  }
  return { profile, profileDigest: createHash("sha256").update(bytes).digest("hex") };
}

function checkCandidate(dir, baseline, candidate, profile) {
  const { checker } = profile;
  const changed = git(dir, "diff", "--no-ext-diff", "--no-textconv", "--no-renames",
    "--name-only", "-z", "--diff-filter=ACMRT", baseline, candidate, "--").split("\0").filter(Boolean);
  const violations = changed.filter((name) => {
    const lower = name.toLowerCase();
    const basename = path.posix.basename(lower);
    return checker.deniedPrefixes.some((prefix) => lower === prefix.replace(/\/$/, "") || lower.startsWith(prefix))
      || checker.deniedBasenames.includes(basename)
      || (lower.startsWith(".harness/tasks/") && checker.deniedTaskArtifacts.includes(basename));
  });
  if (checker.requiredChanges?.length) {
    const allChanges = git(dir, "diff", "--no-ext-diff", "--no-textconv", "--no-renames",
      "--name-only", "-z", baseline, candidate, "--").split("\0").filter(Boolean);
    for (const { id, whenUnder, requireFile } of checker.requiredChanges) {
      if (!allChanges.some((name) => name === whenUnder || name.startsWith(whenUnder + "/"))) continue;
      const prior = regularBlob(dir, baseline, requireFile);
      const next = regularBlob(dir, candidate, requireFile);
      if (!next || next === prior || git(dir, "cat-file", "-s", next).trim() === "0") {
        violations.push(`required-change:${id}:${requireFile}`);
      }
    }
  }
  return violations;
}

function regularBlob(dir, revision, file) {
  return /^100(?:644|755) blob ([a-f0-9]{40})\t/.exec(
    git(dir, "ls-tree", "-z", revision, "--", file),
  )?.[1];
}

function taskDirectory(root, id, create) {
  if (!taskPattern.test(id)) throw new Error("Invalid task ID");
  let dir = root;
  for (const part of [".nexum-dev", "github-harness", "tasks", id]) {
    dir = path.join(dir, part);
    if (create) {
      try { mkdirSync(dir, { mode: 0o700 }); } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
    }
    if (!lstatSync(dir).isDirectory()) throw new Error("Task path must be a real directory");
  }
  return dir;
}

function writeTaskFile(dir, filename, content, preserve) {
  const temp = path.join(dir, "." + randomUUID());
  const destination = path.join(dir, filename);
  try {
    writeFileSync(temp, content, { flag: "wx", mode: 0o600 });
    if (preserve) linkSync(temp, destination);
    else renameSync(temp, destination);
  } catch (error) {
    if (!preserve || error.code !== "EEXIST") throw error;
  } finally {
    rmSync(temp, { force: true });
  }
}

function readContract(dir, id) {
  const file = path.join(dir, "contract.json");
  if (!lstatSync(file).isFile()) throw new Error("Invalid task contract file");
  const contract = JSON.parse(readFileSync(file, "utf8"));
  if (contract.schemaVersion !== 1 || contract.taskId !== id) throw new Error("Invalid task contract");
  return contract;
}

function verify(dir, baseline, candidate, source) {
  const { profile, profileDigest } = loadProfile(dir, baseline);
  const violations = checkCandidate(dir, baseline, candidate, profile);
  return {
    schemaVersion: 1, source, repository: profile.repository, baseline, candidate, profileDigest,
    checker: profile.checker.id, ok: violations.length === 0, violations,
  };
}

function main([command, first, second, third, ...rest]) {
  if (!command || command === "--help") {
    console.log("Usage: nexum-harness init <task-id> [baseline-sha] | verify <task-id> | check-pr <base-sha> <head-sha> <merge-sha>");
    return;
  }
  if (rest.length || !first) throw new Error("Invalid arguments. Run with --help.");
  const root = git(".", "rev-parse", "--show-toplevel").trim();

  if (command === "check-pr" && second && third) {
    const baseline = commit(root, first);
    const head = commit(root, second);
    const candidate = commit(root, third);
    if (git(root, "show", "-s", "--format=%P", candidate).trim() !== baseline + " " + head) {
      throw new Error("PR merge commit does not match the requested base and head");
    }
    const receipt = verify(root, baseline, candidate, "git-pr");
    console.log(JSON.stringify(receipt));
    if (!receipt.ok) process.exitCode = 1;
    return;
  }

  if ((command !== "init" && command !== "verify") || third || (command === "verify" && second)) {
    throw new Error("Invalid arguments. Run with --help.");
  }
  const dir = taskDirectory(root, first, command === "init");
  if (command === "init" && !lstatIfPresent(path.join(dir, "contract.json"))) {
    const baseline = commit(root, second ?? defaultBaseline(root));
    const { profile, profileDigest } = loadProfile(root, baseline);
    writeTaskFile(dir, "contract.json", JSON.stringify({
      schemaVersion: 1, taskId: first, baseline, profile: profile.profile, profileDigest,
    }, null, 2) + "\n", true);
  }
  const contract = readContract(dir, first);
  const baseline = commit(root, contract.baseline);
  const { profile, profileDigest } = loadProfile(root, baseline);
  if (contract.profile !== profile.profile || contract.profileDigest !== profileDigest) {
    throw new Error("Task profile does not match the Git baseline");
  }

  const rules = git(root, "show", baseline + ":" + profile.rulesPath);
  if (command === "init") {
    if (second && second !== baseline) throw new Error("Task already uses a different baseline");
    writeTaskFile(dir, "space-rules.md", rules, true);
    writeTaskFile(dir, "requirement-snapshot.md", "# " + first + "\n\n## Outcome\n\n## Acceptance criteria\n", true);
  }
  const rulesFile = path.join(dir, "space-rules.md");
  if (!lstatSync(rulesFile).isFile() || readFileSync(rulesFile, "utf8") !== rules) {
    throw new Error("Task rules do not match the Git baseline");
  }
  if (command === "init") {
    console.log(JSON.stringify({ taskDirectory: dir, ...contract }));
    return;
  }

  const candidate = commit(root, git(root, "rev-parse", "--verify", "HEAD").trim());
  git(root, "merge-base", "--is-ancestor", baseline, candidate);
  const receipt = { taskId: first, ...verify(root, baseline, candidate, "local") };
  writeTaskFile(dir, "verification-pack.json", JSON.stringify(receipt, null, 2) + "\n", false);
  console.log(JSON.stringify(receipt));
  if (!receipt.ok) process.exitCode = 1;
}

function lstatIfPresent(file) {
  try { return lstatSync(file); } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
