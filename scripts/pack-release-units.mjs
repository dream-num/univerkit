import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const STABLE_OR_PRERELEASE_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.[0-9A-Za-z.-]+)?$/u;
const INSIDERS_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-insiders\.[0-9A-Za-z.-]+$/u;
const DEV_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-dev\.[0-9A-Za-z.-]+$/u;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function sanitizeSegment(raw) {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^0-9a-z-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 24);
  return cleaned || "branch";
}

function deriveVersion(baseVersion, channel, refName, sha) {
  const core = baseVersion.replace(/-.+$/u, "");
  const shortSha = (sha || "0000000").slice(0, 7);
  if (channel === "insiders") {
    const now = new Date();
    const ymd = [
      now.getUTCFullYear(),
      String(now.getUTCMonth() + 1).padStart(2, "0"),
      String(now.getUTCDate()).padStart(2, "0"),
    ].join("");
    return `${core}-insiders.${ymd}-${shortSha}`;
  }
  const branchSlug = sanitizeSegment(refName);
  return `${core}-dev.${branchSlug}-${shortSha}`;
}

function resolveTargetVersion(unitKey, dirs, channel, override, refName, sha) {
  const versions = dirs.map((dir) => {
    const pkg = readJson(resolve(dir, "package.json"));
    if (typeof pkg.version !== "string" || !pkg.version) {
      fail(`Package in ${dir} is missing a valid version.`);
    }
    return pkg.version;
  });
  const unique = new Set(versions);
  if (unique.size !== 1) {
    fail(`Release unit "${unitKey}" has mismatched package versions: ${[...unique].join(", ")}.`);
  }
  const currentVersion = versions[0];
  const trimmedOverride = (override || "").trim();

  if (channel === "candidate") {
    if (trimmedOverride) {
      fail(`Version override for "${unitKey}" is not allowed in candidate channel.`);
    }
    if (!STABLE_OR_PRERELEASE_RE.test(currentVersion)) {
      fail(
        `Release unit "${unitKey}" version "${currentVersion}" is not a promotable candidate SemVer.`,
      );
    }
    return currentVersion;
  }

  if (channel === "insiders") {
    const target = trimmedOverride || deriveVersion(currentVersion, "insiders", refName, sha);
    if (!INSIDERS_RE.test(target)) {
      fail(
        `Insiders version for "${unitKey}" must match X.Y.Z-insiders.<suffix>, got "${target}".`,
      );
    }
    return target;
  }

  if (channel === "dev") {
    const target = trimmedOverride || deriveVersion(currentVersion, "dev", refName, sha);
    if (!DEV_RE.test(target)) {
      fail(`Dev version for "${unitKey}" must match X.Y.Z-dev.<suffix>, got "${target}".`);
    }
    return target;
  }

  fail(`Unsupported channel "${channel}".`);
}

function main() {
  const configPath = process.env.RELEASE_UNITS_CONFIG || ".github/release-units.json";
  const inputs = JSON.parse(process.env.RELEASE_INPUTS || "{}");
  const channel = String(inputs.channel || "").trim();
  const baseBranch = process.env.BASE_BRANCH || "main";
  const refName = process.env.GITHUB_REF_NAME || "";
  const sha = process.env.GITHUB_SHA || "";
  const outputFile = process.env.GITHUB_OUTPUT || "";

  if (!["candidate", "insiders", "dev"].includes(channel)) {
    fail(`Unsupported release channel: "${channel}".`);
  }
  if (refName) {
    if (channel === "candidate" && refName !== baseBranch && !refName.startsWith("release/")) {
      fail(`candidate channel must run from ${baseBranch} or release/*, got ${refName}.`);
    }
    if (channel === "insiders" && refName !== baseBranch) {
      fail(`insiders channel must run from ${baseBranch}, got ${refName}.`);
    }
    if (channel === "dev" && refName === baseBranch) {
      fail(`dev channel must run from a non-${baseBranch} branch.`);
    }
  }

  const units = readJson(resolve(configPath));
  const selectedUnits = Object.entries(units).filter(([key]) => Boolean(inputs[key]));
  if (selectedUnits.length === 0) {
    fail("Select at least one release unit to publish.");
  }

  const releaseRoot = resolve(".release");
  rmSync(releaseRoot, { recursive: true, force: true });
  mkdirSync(releaseRoot, { recursive: true });

  const outputs = {};
  for (const key of Object.keys(units)) {
    outputs[`${key}_version`] = "";
  }

  for (const [unitKey, dirs] of selectedUnits) {
    const unitSlug = unitKey.replace(/_/gu, "-");
    const override = inputs[`${unitKey}_override`];
    const targetVersion = resolveTargetVersion(unitKey, dirs, channel, override, refName, sha);
    const outDir = join(releaseRoot, unitSlug);
    mkdirSync(outDir, { recursive: true });

    const originals = new Map();
    try {
      if (channel !== "candidate") {
        for (const dir of dirs) {
          const pkgPath = resolve(dir, "package.json");
          const raw = readFileSync(pkgPath, "utf8");
          originals.set(pkgPath, raw);
          const pkg = JSON.parse(raw);
          pkg.version = targetVersion;
          writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
        }
      }

      for (const dir of dirs) {
        execFileSync("pnpm", ["pack", "--pack-destination", outDir], {
          cwd: resolve(dir),
          stdio: "inherit",
        });
      }
    } finally {
      for (const [pkgPath, raw] of originals.entries()) {
        writeFileSync(pkgPath, raw, "utf8");
      }
    }

    outputs[`${unitKey}_version`] = targetVersion;
  }

  if (outputFile) {
    const lines = Object.entries(outputs).map(([k, v]) => `${k}=${v}`);
    appendFileSync(outputFile, `${lines.join("\n")}\n`, "utf8");
  }
}

main();
