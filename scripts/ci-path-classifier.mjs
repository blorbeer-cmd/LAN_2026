import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CORE_E2E_DOMAIN_ORDER,
  coreDomainForE2EPath,
  mainPartitionForE2EPath,
} from "./e2e-partitions.mjs";

// Browser owners of the per-view frontend modules. Only a listed view is narrowed; every other
// module under public/js is shared or unknown and therefore falls back to the safety rule below.
export const VIEW_DOMAIN_OWNERS = new Map([
  ["admin.js", "auth,flows"],
  ["adminFeatureUsage.js", "flows"],
  ["adminFeedback.js", "flows"],
  ["analytics.js", "flows"],
  ["arrivals.js", "flows"],
  ["broadcast.js", "flows"],
  ["checklist.js", "checklist"],
  // The event workspace and its date poll are owned by the invitations browser tests and are
  // rendered again by the shell flows, so both domains have to run.
  ["eventPolls.js", "invitations,flows"],
  ["events.js", "invitations,flows"],
  ["foodOrders.js", "flows"],
  ["gameCatalog.js", "flows"],
  ["hallOfFame.js", "flows"],
  ["home.js", "flows"],
  ["infoBoard.js", "flows"],
  ["leaderboard.js", "flows"],
  ["matchmaking.js", "flows"],
  ["more.js", "flows"],
  ["music.js", "flows"],
  ["myStats.js", "flows"],
  ["playerDetail.js", "flows"],
  ["potluck.js", "flows"],
  ["profile.js", "auth,flows"],
  ["seating.js", "flows"],
  ["tournament.js", "flows"],
  ["votes.js", "flows"],
]);

// A co-located unit test cannot change runtime behaviour beyond its module, so it inherits its
// owner instead of counting as an unknown module.
const frontendModuleName = (file) =>
  path.posix.basename(file).replace(/\.test\.js$/, ".js");

const SHARED_SERVER_FILES = new Set([
  "app.ts",
  "auth.ts",
  "communicationRecipients.ts",
  "config.ts",
  "db.ts",
  "eventParticipation.ts",
  "events.ts",
  "groupAuthorization.ts",
  "groupEventScope.ts",
  "groups.ts",
  "index.ts",
  "liveStatus.ts",
  "push.ts",
  "sessions.ts",
  "testUsers.ts",
  "validation.ts",
]);

const SHARED_ROUTE_FILES = new Set([
  "admin.ts",
  "auth.ts",
  "events.ts",
  "groups.ts",
  "players.ts",
  "push.ts",
  "quiz.ts",
]);

const ARCADE_TEST_PATTERN =
  /(?:^|\.)(?:arcade|battleship|blobby|challengeRush|chimp|pong|quiz|scribble|snake|tetris)/i;

function normalize(file) {
  return file.replaceAll("\\", "/").replace(/^\.\//, "");
}

function allSelected() {
  return {
    server: true,
    e2eCore: true,
    e2eCoreScope: "all",
    e2eArcade: true,
    e2eArcadeSmoke: false,
    agent: true,
    image: true,
    deploy: true,
  };
}

function emptySelection() {
  return {
    server: false,
    e2eCore: false,
    e2eCoreScope: "none",
    e2eArcade: false,
    e2eArcadeSmoke: false,
    agent: false,
    image: false,
    deploy: false,
  };
}

function mergeCoreScope(current, next) {
  if (!next || next === "none") return current;
  if (current === "all" || next === "all") return "all";
  const domains = new Set(
    [...(current === "none" ? [] : current.split(",")), ...next.split(",")],
  );
  return CORE_E2E_DOMAIN_ORDER.filter((domain) => domains.has(domain)).join(",");
}

function e2eImpactForServerPath(file) {
  if (file.startsWith("server/src/test/e2e/")) {
    const partition = mainPartitionForE2EPath(file);
    if (partition === "arcade")
      return { coreScope: "none", arcade: true, arcadeSmoke: false };
    if (partition === "core")
      return {
        coreScope: coreDomainForE2EPath(file) ?? "all",
        arcade: false,
        arcadeSmoke: false,
      };
    // The manifest validator will name the missing file. Until then, never guess one partition.
    return { coreScope: "all", arcade: true, arcadeSmoke: false };
  }

  if (file.startsWith("server/src/arcade/"))
    return { coreScope: "none", arcade: true, arcadeSmoke: false };
  if (file === "server/src/routes/arcade.ts")
    return { coreScope: "none", arcade: true, arcadeSmoke: false };
  if (file === "server/src/realtime.ts")
    return { coreScope: "all", arcade: false, arcadeSmoke: true };

  if (
    file === "server/public/js/authGate.js" ||
    file === "server/src/routes/auth.ts" ||
    file === "server/src/invites.ts"
  )
    return { coreScope: "auth", arcade: false, arcadeSmoke: true };

  if (
    file === "server/src/routes/checklist.ts" ||
    file === "server/public/js/checklistDue.js" ||
    file === "server/src/checklistDefaults.ts"
  )
    return { coreScope: "checklist", arcade: false, arcadeSmoke: false };

  if (file.startsWith("server/public/js/arcade/"))
    return { coreScope: "none", arcade: true, arcadeSmoke: false };

  if (file.startsWith("server/public/js/views/")) {
    const owner = VIEW_DOMAIN_OWNERS.get(frontendModuleName(file));
    if (owner) return { coreScope: owner, arcade: false, arcadeSmoke: false };
    // A view without a recorded owner is a new production module and fails closed.
    return { coreScope: "all", arcade: false, arcadeSmoke: true };
  }

  // Shared helpers, design-system modules and new files below public/js can reach every view
  // including the Arcade shell, so they select Core plus the bounded Arcade smoke suite.
  if (file.startsWith("server/public/js/"))
    return { coreScope: "all", arcade: false, arcadeSmoke: true };

  // Arcade presentation rules are loaded on demand by app.js. The kiosk loads
  // the same stylesheet statically, but its Arcade scenarios stay in the
  // dedicated Arcade partition. Keep direct CSS changes out of Core coverage.
  if (file === "server/public/css/arcade.css")
    return { coreScope: "none", arcade: true, arcadeSmoke: false };

  if (file.startsWith("server/public/"))
    return { coreScope: "all", arcade: false, arcadeSmoke: true };

  if (file.startsWith("server/src/routes/")) {
    return SHARED_ROUTE_FILES.has(path.posix.basename(file))
      ? { coreScope: "all", arcade: false, arcadeSmoke: true }
      : { coreScope: "flows", arcade: false, arcadeSmoke: false };
  }

  if (file.startsWith("server/src/test/") || file.endsWith(".test.ts")) {
    return ARCADE_TEST_PATTERN.test(path.posix.basename(file))
      ? { coreScope: "none", arcade: true, arcadeSmoke: false }
      : { coreScope: "all", arcade: false, arcadeSmoke: false };
  }

  if (file.startsWith("server/src/")) {
    const name = path.posix.basename(file);
    if (SHARED_SERVER_FILES.has(name))
      return { coreScope: "all", arcade: false, arcadeSmoke: true };
    // New or unclassified production modules fail closed until their impact
    // is deliberately added above.
    return { coreScope: "all", arcade: false, arcadeSmoke: true };
  }

  // Package, compiler, lint, Docker and test-infrastructure changes can alter
  // either suite and therefore deliberately select both.
  return { coreScope: "all", arcade: true, arcadeSmoke: false };
}

export function classifyChangedPaths(
  files,
  { eventName = "pull_request" } = {},
) {
  if (eventName === "workflow_dispatch" || eventName === "schedule")
    return allSelected();

  const selected = emptySelection();
  for (const rawFile of files) {
    const file = normalize(rawFile);
    if (!file) continue;

    if (file.startsWith("server/")) {
      selected.server = true;
      selected.agent = true;
      selected.image = true;
      selected.deploy = true;
      const impact = e2eImpactForServerPath(file);
      selected.e2eCoreScope = mergeCoreScope(selected.e2eCoreScope, impact.coreScope);
      selected.e2eCore = selected.e2eCoreScope !== "none";
      selected.e2eArcade ||= impact.arcade;
      selected.e2eArcadeSmoke ||= impact.arcadeSmoke;
      continue;
    }

    if (file.startsWith("agent/")) {
      selected.agent = true;
      continue;
    }

    if (file === "docker-compose.yml") {
      selected.image = true;
      selected.deploy = true;
      continue;
    }

    if (file.startsWith("docs/") || file.endsWith(".md")) continue;
    if (file === ".nvmrc" || file.startsWith(".github/workflows/"))
      return allSelected();

    // New root and infrastructure paths remain safety-sensitive.
    return allSelected();
  }
  if (selected.e2eArcade) selected.e2eArcadeSmoke = false;
  return selected;
}

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]?.replace(/^--/, "");
    if (!key || argv[index + 1] === undefined)
      throw new Error(`Ungültiges Argument: ${argv[index] ?? ""}`);
    result[key] = argv[index + 1];
  }
  return result;
}

function resolveDiff(base, head) {
  const valid = (ref) =>
    ref &&
    !/^0+$/.test(ref) &&
    spawnSync("git", ["cat-file", "-e", `${ref}^{commit}`]).status === 0;
  let resolvedBase = base;
  if (!valid(resolvedBase)) {
    const fallback = spawnSync("git", ["rev-parse", `${head}^`], {
      encoding: "utf8",
    });
    resolvedBase = fallback.status === 0 ? fallback.stdout.trim() : "";
  }
  if (!valid(resolvedBase) || !valid(head)) return null;
  const diff = spawnSync(
    "git",
    ["diff", "--no-renames", "--name-only", "-z", resolvedBase, head],
    {
      encoding: "utf8",
    },
  );
  if (diff.status !== 0) return null;
  return diff.stdout.split("\0").filter(Boolean);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const eventName = args.event;
  let selected;
  if (eventName === "workflow_dispatch" || eventName === "schedule") {
    selected = allSelected();
  } else {
    const files = resolveDiff(args.base, args.head);
    if (!files) {
      console.error("Unable to resolve diff range; selecting all work.");
      selected = allSelected();
    } else {
      selected = classifyChangedPaths(files, { eventName });
    }
  }

  const lines = [
    `server=${selected.server}`,
    `e2e_core=${selected.e2eCore}`,
    `e2e_core_scope=${selected.e2eCoreScope}`,
    `e2e_arcade=${selected.e2eArcade}`,
    `e2e_arcade_smoke=${selected.e2eArcadeSmoke}`,
    `agent=${selected.agent}`,
    `image=${selected.image}`,
    `deploy=${selected.deploy}`,
  ];
  if (args["github-output"])
    appendFileSync(args["github-output"], `${lines.join("\n")}\n`);
  console.log(`Selected work: ${lines.join(" ")}`);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
