#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = process.env.ROYAL_LICENSE_PROJECT_ROOT
  ? path.resolve(process.env.ROYAL_LICENSE_PROJECT_ROOT)
  : path.resolve(__dirname, "..");

const DEFAULT_PATCH_VERSION = "26.0.1000.0";
const DEFAULT_APP_CANDIDATES = [
  "/Applications/Royal TSX.app",
  path.join(os.homedir(), "Applications", "Royal TSX.app"),
];
const ROYAL_DIR = path.join(os.homedir(), "Library", "Application Support", "Royal TSX");
const LICENSED_TO_ELEMENT = "LicensedTo";
const LICENSE_KEY_ELEMENT = "LicenseKey";

const TERMINATIONS = { perpetual: 1, subscription: 2, trial: 3 };
const LICENSE_TYPES = { personal: 1, individual: 2, site: 3, global: 4, enterprise: 5 };
const PRODUCTS = { desktop: 1, server: 2, both: 3 };

function usage() {
  console.log(`Usage: royal_license.sh [options]

Options:
  --app <path>            指定 Royal TSX.app 路径（默认自动识别）
  --version <ver>         指定许可补丁规范版本（默认: ${DEFAULT_PATCH_VERSION}）
  --name <licensed-to>    写入 License.xml 的注册名（默认取规范中的值）
  --from <YYYY-MM-DD>     许可起始日期
  --to <YYYY-MM-DD>       许可结束日期
  --type <type>           personal | individual | site | global | enterprise
  --product <product>     desktop | server | both
  --quantity <number>     许可数量
  --dry-run               只校验并预览，不写入文件、不重签名
  --help                  显示帮助
`);
}

function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    appPath: "",
    version: DEFAULT_PATCH_VERSION,
    name: "",
    from: "",
    to: "",
    type: "",
    product: "",
    quantity: "",
    dryRun: false,
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--app" || arg === "--version" || arg === "--name" || arg === "--from" || arg === "--to" || arg === "--type" || arg === "--product" || arg === "--quantity") {
      const value = args[i + 1];
      if (!value) throw new Error(`Missing value for ${arg}`);
      if (arg === "--app") options.appPath = value;
      if (arg === "--version") options.version = value;
      if (arg === "--name") options.name = value;
      if (arg === "--from") options.from = value;
      if (arg === "--to") options.to = value;
      if (arg === "--type") options.type = value;
      if (arg === "--product") options.product = value;
      if (arg === "--quantity") options.quantity = value;
      i += 1;
      continue;
    }
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    }
    throw new Error(`Unknown option: ${arg}`);
  }
  return options;
}

function exists(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function getTimestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function resolveAppPath(inputPath) {
  if (inputPath) return path.resolve(inputPath);
  for (const candidate of DEFAULT_APP_CANDIDATES) {
    if (exists(candidate)) return candidate;
  }
  throw new Error(`Royal TSX.app not found. Please pass --app <path>. Tried:\n${DEFAULT_APP_CANDIDATES.map((item) => `  - ${item}`).join("\n")}`);
}

function readPlistValue(appPath, key) {
  try {
    const infoPlist = path.join(appPath, "Contents", "Info.plist");
    return execFileSync("/usr/libexec/PlistBuddy", ["-c", `Print :${key}`, infoPlist], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function backupIfExists(targetPath, backupRoot) {
  if (!exists(targetPath)) return false;
  const relative = path.relative("/", targetPath);
  const backupPath = path.join(backupRoot, relative);
  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  fs.copyFileSync(targetPath, backupPath);
  return true;
}

function isAppRunning(appPath) {
  const executable = path.join(appPath, "Contents", "MacOS", "Royal TSX");
  const pattern = executable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const result = spawnSync("/usr/bin/pgrep", ["-f", pattern], { stdio: "ignore" });
  return result.status === 0;
}

function encodeCborUint(value) {
  const number = BigInt(value);
  if (number < 0n) throw new Error("CBOR unsigned integer must be non-negative");
  if (number < 24n) return Buffer.from([Number(number)]);
  if (number <= 0xffn) return Buffer.concat([Buffer.from([0x18]), Buffer.from([Number(number)])]);
  if (number <= 0xffffn) {
    const b = Buffer.alloc(2);
    b.writeUInt16BE(Number(number));
    return Buffer.concat([Buffer.from([0x19]), b]);
  }
  if (number <= 0xffffffffn) {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(Number(number));
    return Buffer.concat([Buffer.from([0x1a]), b]);
  }
  if (number <= 0xffffffffffffffffn) {
    const b = Buffer.alloc(8);
    b.writeBigUInt64BE(number);
    return Buffer.concat([Buffer.from([0x1b]), b]);
  }
  throw new Error("CBOR integer is too large");
}

function parseIsoDate(value, label) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) throw new Error(`${label} must be YYYY-MM-DD`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`${label} is not a valid date: ${value}`);
  }
  return date;
}

function dateToLicenseDay(date) {
  const epoch = Date.UTC(2015, 0, 1);
  return Math.trunc((date.getTime() - epoch) / 86400000);
}

function buildLicenseKey(options) {
  const from = parseIsoDate(options.from, "--from");
  const to = parseIsoDate(options.to, "--to");
  const fromDay = dateToLicenseDay(from);
  const toDay = dateToLicenseDay(to);
  if (fromDay < 0 || toDay <= fromDay) {
    throw new Error("License period is invalid: start must be on/after 2015-01-01 and end must be after start");
  }
  const termination = TERMINATIONS[options.termination];
  const licenseType = LICENSE_TYPES[options.type];
  const product = PRODUCTS[options.product] ?? Number(options.product);
  const quantity = Number(options.quantity);
  if (!termination) throw new Error(`Unsupported termination: ${options.termination}`);
  if (!licenseType) throw new Error(`Unsupported license type: ${options.type}`);
  if (!Number.isInteger(product) || product < 1 || product > 3) throw new Error(`Unsupported product: ${options.product}`);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 4294967295) throw new Error("Quantity must be an integer from 1 to 4294967295");

  const payload = Buffer.concat([
    Buffer.from([0x87]),
    encodeCborUint(1),
    encodeCborUint(fromDay),
    encodeCborUint(toDay),
    encodeCborUint(termination),
    encodeCborUint(licenseType),
    encodeCborUint(product),
    encodeCborUint(quantity),
  ]);
  // The patched Licensing.dll skips ECDSA verification, so a 132-byte placeholder is enough.
  const signature = Buffer.alloc(132);
  const key = Buffer.concat([payload, signature]).toString("base64url");
  return { key, fromDay, toDay, product, termination, licenseType, quantity, payloadLength: payload.length };
}

function xmlEscape(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[char]));
}

function licenseXml(name, key) {
  return `\uFEFF<?xml version="1.0" encoding="utf-8"?>\n<LicenseSettings>\n  <LicensedTo>${xmlEscape(name)}</LicensedTo>\n  <LicenseKey>${xmlEscape(key)}</LicenseKey>\n</LicenseSettings>\n`;
}

function readLicenseXml(filePath) {
  const text = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  const get = (tag) => {
    const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text);
    return match ? match[1].trim() : "";
  };
  return { name: get(LICENSED_TO_ELEMENT), key: get(LICENSE_KEY_ELEMENT) };
}

function plistBuddyHas(infoPlist, expr) {
  const result = spawnSync("/usr/libexec/PlistBuddy", ["-c", `Print ${expr}`, infoPlist], { stdio: "ignore" });
  return result.status === 0;
}

function plistBuddyRun(infoPlist, command) {
  execFileSync("/usr/libexec/PlistBuddy", ["-c", command, infoPlist], { stdio: "ignore" });
}

function setLicenseEnvironment(infoPlist, environment, dryRun) {
  if (dryRun) return;
  if (!plistBuddyHas(infoPlist, ":LSEnvironment")) {
    plistBuddyRun(infoPlist, "Add :LSEnvironment dict");
  }
  for (const [key, value] of Object.entries(environment)) {
    const expr = `:LSEnvironment:${key}`;
    const safeValue = /[\s]/.test(value) ? `"${value}"` : value;
    if (plistBuddyHas(infoPlist, expr)) {
      plistBuddyRun(infoPlist, `Set ${expr} ${safeValue}`);
    } else {
      plistBuddyRun(infoPlist, `Add ${expr} string ${safeValue}`);
    }
  }
}

function applyArtifactPatches(appPath, spec, backupRoot, dryRun) {
  const results = [];
  for (const artifact of spec.artifacts) {
    const targetPath = path.join(appPath, artifact.path);
    if (!exists(targetPath)) throw new Error(`Artifact not found: ${targetPath}`);
    const original = fs.readFileSync(targetPath);
    const currentHash = sha256(original);

    if (currentHash === artifact.patchedSha256) {
      results.push({ path: artifact.path, status: "already patched" });
      continue;
    }
    if (currentHash !== artifact.originalSha256) {
      throw new Error(`Unsupported RoyalApps.Licensing.dll build (sha256 ${currentHash})`);
    }
    for (const patch of artifact.patches) {
      const before = Buffer.from(patch.before, "hex");
      const after = Buffer.from(patch.after, "hex");
      if (before.length !== after.length) throw new Error("Patch before/after length mismatch");
      const current = Buffer.from(original.subarray(patch.offset, patch.offset + before.length));
      if (!current.equals(before)) throw new Error(`Patch source bytes mismatch at offset ${patch.offset}`);
    }
    if (!dryRun) {
      backupIfExists(targetPath, backupRoot);
      const patched = Buffer.from(original);
      for (const patch of artifact.patches) {
        Buffer.from(patch.after, "hex").copy(patched, patch.offset);
      }
      if (sha256(patched) !== artifact.patchedSha256) {
        throw new Error("Patched artifact checksum does not match the expected value");
      }
      fs.writeFileSync(targetPath, patched, { mode: 0o755 });
    }
    results.push({ path: artifact.path, status: dryRun ? "would patch" : "patched" });
  }
  return results;
}

function signAppBundle(appPath) {
  try {
    execFileSync("/usr/bin/xattr", ["-cr", appPath], { stdio: "ignore" });
    execFileSync("/usr/bin/codesign", [
      "--force", "--deep", "--sign", "-",
      "--preserve-metadata=entitlements,flags,runtime",
      appPath,
    ], { stdio: "ignore" });
    execFileSync("/usr/bin/xattr", ["-cr", appPath], { stdio: "ignore" });
    execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", appPath], { stdio: "ignore" });
  } catch {
    throw new Error("Failed to apply and verify the local code signature");
  }
}

function main() {
  const cli = parseArgs();
  const specPath = path.join(projectRoot, "license", `${cli.version}.json`);
  if (!exists(specPath)) throw new Error(`License patch spec not found: ${specPath}`);
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  if (spec.version !== cli.version) throw new Error(`Spec version mismatch: ${spec.version} != ${cli.version}`);

  const appPath = resolveAppPath(cli.appPath);
  const infoPlist = path.join(appPath, "Contents", "Info.plist");
  if (!exists(infoPlist)) throw new Error(`Invalid app bundle: ${appPath}`);

  const appShortVersion = readPlistValue(appPath, "CFBundleShortVersionString");
  const appBuildVersion = readPlistValue(appPath, "CFBundleVersion");
  if (appBuildVersion !== spec.version) {
    throw new Error(`Unsupported app build: ${appBuildVersion || "unknown"} (expected ${spec.version})`);
  }
  if (!cli.dryRun && isAppRunning(appPath)) {
    throw new Error("Royal TSX is running. Quit it before applying the license patch.");
  }

  const defaults = spec.license;
  const licenseOptions = {
    name: cli.name || defaults.name,
    from: cli.from || defaults.from,
    to: cli.to || defaults.to,
    termination: defaults.termination,
    type: cli.type || (typeof defaults.type === "number" ? Object.keys(LICENSE_TYPES).find((k) => LICENSE_TYPES[k] === defaults.type) : defaults.type),
    product: cli.product || (typeof defaults.product === "number" ? Object.keys(PRODUCTS).find((k) => PRODUCTS[k] === defaults.product) : String(defaults.product)),
    quantity: cli.quantity || String(defaults.quantity),
  };
  if (!licenseOptions.name.trim()) throw new Error("--name must not be empty");

  const built = buildLicenseKey(licenseOptions);
  const licensePath = path.join(ROYAL_DIR, "License.xml");
  const globalLicensePath = "/Library/Application Support/Royal TSX/License.xml";
  if (exists(globalLicensePath)) {
    try {
      const globalLicense = readLicenseXml(globalLicensePath);
      if (globalLicense.name || globalLicense.key) {
        throw new Error(`A global license exists at ${globalLicensePath}; it takes precedence over the user license.`);
      }
    } catch (error) {
      if (String(error.message).startsWith("A global license exists")) throw error;
    }
  }

  const backupRoot = path.join(projectRoot, "backups", getTimestamp());
  const artifactResults = applyArtifactPatches(appPath, spec, backupRoot, cli.dryRun);

  if (!cli.dryRun) {
    const previous = exists(licensePath) ? readLicenseXml(licensePath) : null;
    if (previous && previous.name === licenseOptions.name && previous.key === built.key) {
      // no change needed; still ensure backups are not polluted
    } else {
      backupIfExists(licensePath, backupRoot);
      fs.mkdirSync(path.dirname(licensePath), { recursive: true });
      fs.writeFileSync(licensePath, licenseXml(licenseOptions.name, built.key), { encoding: "utf8" });
    }

    backupIfExists(infoPlist, backupRoot);
    setLicenseEnvironment(infoPlist, spec.environment, false);
    signAppBundle(appPath);
  }

  console.log("\nRoyal TSX 许可补丁结果:");
  console.log(`- App 路径: ${appPath}`);
  console.log(`- App 版本: ${appShortVersion || "unknown"} (${appBuildVersion || "unknown"})`);
  console.log(`- 规范版本: ${spec.version}`);
  console.log(`- 模式: ${cli.dryRun ? "dry-run" : "apply"}`);
  console.log(`- 注册名: ${licenseOptions.name}`);
  console.log(`- 许可期限: ${licenseOptions.from} .. ${licenseOptions.to}`);
  console.log(`- 许可类型: ${licenseOptions.type} / 产品: ${licenseOptions.product} / 数量: ${licenseOptions.quantity}`);
  console.log(`- LicenseKey 长度: ${built.key.length}`);
  for (const result of artifactResults) {
    console.log(`- 程序集: ${result.path} (${result.status})`);
  }
  if (!cli.dryRun) {
    console.log(`- 许可证文件: ${licensePath}`);
    console.log(`- 环境变量: ${Object.entries(spec.environment).map(([k, v]) => `${k}=${v}`).join(", ")}`);
    console.log(`- 备份目录: ${backupRoot}`);
    console.log("- 代码签名: 已完成本机 ad-hoc 重签名并校验");
    console.log("\n已完成。请启动 Royal TSX，在 Licensing... 面板确认许可状态。");
  } else {
    console.log("- 许可证文件: 未写入 (dry-run)");
    console.log("\nDry-run 未改动任何文件。");
  }
}

try {
  main();
} catch (error) {
  console.error(`\n执行失败: ${error.message}`);
  process.exit(1);
}
