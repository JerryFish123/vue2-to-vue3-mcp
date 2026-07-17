import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type { Verdict } from "../types.js";

export type VerifyScripts = {
  typecheck?: string;
  build?: string;
  test?: string;
};

function detectScripts(projectRoot: string): VerifyScripts {
  const pkgPath = path.join(projectRoot, "package.json");
  if (!fs.existsSync(pkgPath)) return {};
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
    scripts?: Record<string, string>;
  };
  const scripts = pkg.scripts ?? {};
  const out: VerifyScripts = {};
  if (scripts.typecheck) out.typecheck = "npm run typecheck";
  else if (scripts["type-check"]) out.typecheck = "npm run type-check";
  if (scripts.build) out.build = "npm run build";
  if (scripts.test) out.test = "npm test";
  else if (scripts["test:unit"]) out.test = "npm run test:unit";
  return out;
}

function runCmd(
  projectRoot: string,
  cmd: string,
): { ok: boolean; output: string } {
  const result = spawnSync(cmd, {
    cwd: projectRoot,
    shell: true,
    encoding: "utf8",
    env: process.env,
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  return { ok: result.status === 0, output: output.slice(0, 8000) };
}

export function verifyMigration(
  projectRoot: string,
  scripts?: VerifyScripts,
): Verdict {
  const detected = detectScripts(projectRoot);
  const merged: VerifyScripts = {
    typecheck: scripts?.typecheck ?? detected.typecheck,
    build: scripts?.build ?? detected.build,
    test: scripts?.test ?? detected.test,
  };

  const details: Verdict["verify"] extends infer V
    ? V extends { details: infer D }
      ? D
      : never
    : never = {} as Record<string, { ok: boolean; output?: string }>;

  const keys = Object.entries(merged).filter(([, v]) => Boolean(v)) as Array<
    [string, string]
  >;

  if (keys.length === 0) {
    return {
      code_ok: false,
      uiux_proven: false,
      uiux_note: "UI 门禁未启用",
      verify: {
        complete: false,
        passed: false,
        details: {
          detect: {
            ok: false,
            output: "No typecheck/build/test scripts found in package.json",
          },
        },
      },
    };
  }

  let passed = true;
  for (const [name, cmd] of keys) {
    const r = runCmd(projectRoot, cmd);
    details[name] = r;
    if (!r.ok) passed = false;
  }

  return {
    code_ok: passed,
    uiux_proven: false,
    uiux_note: "UI 门禁未启用；不得宣称 UIUX 已证明不变",
    verify: {
      complete: true,
      passed,
      details,
    },
  };
}

export function compareUiSkipped(): Verdict {
  return {
    code_ok: false,
    uiux_proven: false,
    uiux_note:
      "compare_ui skipped: no routes/threshold configured. UIUX not proven.",
  };
}
