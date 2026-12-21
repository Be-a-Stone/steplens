// 通过 GitHub REST API 创建/更新 Release 并上传资产。
// 用于没有 gh CLI 的环境：由 publish-release.sh 提供 token（复用 git 凭据）。
//
//   GH_TOKEN_LOCAL=... node publish-release.mjs <version> <installer.exe> <target-commit> [portable.exe] [SHA256SUMS.txt]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildReleaseNotes } from "./release-notes.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "../..");
const REPO = process.env.STEPLENS_REPO || "Be-a-Stone/steplens";
const API = "https://api.github.com";

const [version, setup, targetArg, portableArg, manifestArg] = process.argv.slice(2);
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

async function createOrGet() {
  const body = buildReleaseNotes(version, REPO);
  const r = await fetch(`${API}/repos/${REPO}/releases`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: tag,
      target_commitish: target,
      name: `StepLens ${tag}`,
      body,
      draft: false,
      prerelease: false,
    }),
  });
  if (r.status === 201) {
    const rel = await r.json();
    console.log(`[release] 创建 ${tag}`);
    return { uploadUrl: rel.upload_url, releaseId: rel.id };
  }
  if (r.status === 422) {
    const g = await fetch(`${API}/repos/${REPO}/releases/tags/${tag}`, { headers });
    if (g.status === 200) {
      const rel = await g.json();
      // 已存在时同步更新正文与标题（保留更新内容与 Download 清单）。
      const p = await fetch(`${API}/repos/${REPO}/releases/${rel.id}`, {
        method: "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ name: `StepLens ${tag}`, body }),
      });
      if (p.status === 200) {
        console.log(`[release] ${tag} 已存在，更新说明`);
      } else {
        console.error(`[release] ${tag} 已存在，但更新说明失败 ${p.status}: ${await p.text()}`);
      }
      const updated = p.status === 200 ? await p.json() : rel;
      return { uploadUrl: updated.upload_url, releaseId: updated.id };
    }
  }
  console.error(`[release] 创建 ${tag} 失败 ${r.status}: ${await r.text()}`);
  return null;
}

async function removeExistingAssets(releaseId, names) {
  try {
    const r = await fetch(`${API}/repos/${REPO}/releases/${releaseId}/assets?per_page=100`, { headers });
    if (!r.ok) return;
    const assets = await r.json();
    for (const a of assets) {
      if (!names.includes(a.name)) continue;
      const d = await fetch(`${API}/repos/${REPO}/releases/assets/${a.id}`, {
        method: "DELETE",
        headers,
      });
      if (d.ok || d.status === 204) {
        console.log(`[release]   - 移除已有资产 ${a.name}`);
      } else {
        console.error(`[release]   ! 移除已有资产 ${a.name} 失败 ${d.status}: ${await d.text()}`);
      }
    }
  } catch (e) {
    console.error(`[release]   ! 读取已有资产失败：${e}`);
  }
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
  const release = await createOrGet();
  if (!release?.uploadUrl) {
    process.exitCode = 1;
    return;
  }
  const uploads = [];
  const outDir = path.dirname(setup);
  uploads.push([setup, path.basename(setup)]);
  const portable =
    portableArg && portableArg.trim()
      ? portableArg.trim()
      : path.join(outDir, `StepLens_${version}_x64-portable.exe`);
  const expectedPortableName = `StepLens_${version}_x64-portable.exe`;
  if (fs.existsSync(portable)) {
    if (path.basename(portable) !== expectedPortableName) {
      console.error(`[release]    ! 便携版文件名不符合发布资产命名，跳过：${portable}`);
      process.exitCode = 1;
    } else {
      uploads.push([portable, expectedPortableName]);
    }
  } else {
    console.error(`[release]    ! 未找到便携版，跳过：${portable}`);
  }
  const manifest =
    manifestArg && manifestArg.trim() ? manifestArg.trim() : path.join(outDir, "SHA256SUMS.txt");
  if (fs.existsSync(manifest)) {
    uploads.push([manifest, "SHA256SUMS.txt"]);
  } else {
    console.error(`[release]    ! 未找到 SHA256SUMS.txt，跳过：${manifest}`);
  }
  const apk = path.join(outDir, `StepLens_${version}_android.apk`);
  if (fs.existsSync(apk)) {
    uploads.push([apk, path.basename(apk)]);
  }
  const dmg = path.join(outDir, `StepLens_${version}_universal.dmg`);
  if (fs.existsSync(dmg)) {
    uploads.push([dmg, path.basename(dmg)]);
  }
  await removeExistingAssets(
    release.releaseId,
    uploads.map(([, name]) => name),
  );
  for (const [file, name] of uploads) {
    await upload(release.uploadUrl, file, name);
  }
  console.log(`[release] 完成：https://github.com/${REPO}/releases/tag/${tag}`);
})();