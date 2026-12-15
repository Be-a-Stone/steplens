// 通过 GitHub REST API 创建/更新 Release 并上传资产。
// 用于没有 gh CLI 的环境：由 publish-release.sh 提供 token（复用 git 凭据）。
//
//   GH_TOKEN_LOCAL=... node publish-release.mjs <version> <installer.exe> <target-commit>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "../..");
const REPO = process.env.STEPLENS_REPO || "Be-a-Stone/steplens";
const API = "https://api.github.com";

const [version, setup, targetArg] = process.argv.slice(2);
const TOKEN = process.env.GH_TOKEN_LOCAL;
if (!TOKEN || !version || !setup) {
  console.error("缺少参数或 token");
  process.exit(2);
}

const tag = `v${version}`;
const target = targetArg && targetArg.trim() ? targetArg.trim() : "main";

const headers = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "steplens-release",
};

function notes() {
  try {
    const md = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
    const esc = version.replace(/\./g, "\\.");
    const m = md.match(new RegExp(`## \\[${esc}\\][^\\n]*\\n([\\s\\S]*?)(?=\\n## \\[|$)`));
    if (m && m[1].trim()) return m[1].trim();
  } catch {
    /* 忽略 */
  }
  return `StepLens ${tag}`;
}

async function createOrGet() {
  const r = await fetch(`${API}/repos/${REPO}/releases`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: tag,
      target_commitish: target,
      name: `StepLens ${tag}`,
      body: notes(),
      draft: false,
      prerelease: false,
    }),
  });
  if (r.status === 201) {
    console.log(`[release] 创建 ${tag}`);
    return (await r.json()).upload_url;
  }
  if (r.status === 422) {
    const g = await fetch(`${API}/repos/${REPO}/releases/tags/${tag}`, { headers });
    if (g.status === 200) {
      console.log(`[release] ${tag} 已存在，复用`);
      return (await g.json()).upload_url;
    }
  }
  console.error(`[release] 创建 ${tag} 失败 ${r.status}: ${await r.text()}`);
  return null;
}

async function upload(uploadUrl, file, name) {
  const url = uploadUrl.replace("{?name,label}", `?name=${encodeURIComponent(name)}`);
  const data = fs.readFileSync(file);
  const r = await fetch(url, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/octet-stream" },
    body: data,
  });
  if (r.status === 201) {
    console.log(`[release]   ↑ ${name} (${(data.length / 1048576).toFixed(2)} MB)`);
  } else {
    console.error(`[release]   ! ${name} 上传失败 ${r.status}: ${await r.text()}`);
    process.exitCode = 1;
  }
}

(async () => {
  const uploadUrl = await createOrGet();
  if (!uploadUrl) {
    process.exitCode = 1;
    return;
  }
  await upload(uploadUrl, setup, path.basename(setup));
  const portable = path.join(ROOT, "target/release/steplens-desktop.exe");
  if (fs.existsSync(portable)) {
    await upload(uploadUrl, portable, `StepLens_${version}_x64-portable.exe`);
  }
  const apk = path.join(path.dirname(setup), `StepLens_${version}_android.apk`);
  if (fs.existsSync(apk)) {
    await upload(uploadUrl, apk, path.basename(apk));
  }
  console.log(`[release] 完成：https://github.com/${REPO}/releases/tag/${tag}`);
})();