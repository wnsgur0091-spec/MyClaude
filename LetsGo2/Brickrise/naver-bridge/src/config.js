import { existsSync, readFileSync } from "node:fs";

/** .env 파일이 있으면 읽는다 (systemd EnvironmentFile로 넘긴 값이 우선) */
export function loadEnv(file = ".env") {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

export function config() {
  const e = process.env;
  return {
    clientId: e.NAVER_CLIENT_ID, clientSecret: e.NAVER_CLIENT_SECRET,
    brickrizeUrl: e.BRICKRIZE_URL || e.BRICKRISE_URL, bridgeSecret: e.BRIDGE_SECRET,
    pollMinutes: Math.max(1, Number(e.POLL_MINUTES) || 1),
    dryRun: e.DRY_RUN === "1" || e.DRY_RUN === "true",
    startFrom: e.START_FROM || undefined,
    stateFile: e.STATE_FILE || "./state.json",
  };
}
