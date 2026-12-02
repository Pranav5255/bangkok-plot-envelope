// Writes dist/version.txt = the commit being deployed, so checks can prove "live == main".
import { execSync } from "child_process"; import fs from "fs";
// GitHub Actions sets GITHUB_SHA; Vercel git deploys set VERCEL_GIT_COMMIT_SHA; local/CLI builds use git.
let sha = process.env.GIT_SHA || process.env.GITHUB_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "";
if (!sha) { try { sha = execSync("git rev-parse HEAD").toString().trim(); } catch { sha = "unknown"; } }
fs.writeFileSync("dist/version.txt", `${sha.slice(0, 7)} ${sha} ${new Date().toISOString()}\n`);
