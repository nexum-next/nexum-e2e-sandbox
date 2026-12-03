// Repository verification used by Nexum: runs every test under src/.
import { spawnSync } from "node:child_process";
const result = spawnSync(process.execPath, ["--test", "src/**/*.test.mjs"], { stdio: "inherit" });
process.exit(result.status ?? 1);
