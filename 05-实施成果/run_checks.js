#!/usr/bin/env node
/*
 * FR-11 / S2 可重复自动化检查入口（无第三方依赖，只读源码和合成数据，不联网）。
 * 运行：node 05-实施成果/run_checks.js
 * 输出为检查器的实际运行结果；是否通过以运行者本机真实输出为准。
 */
"use strict";
var fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
var dir = __dirname, root = path.resolve(dir, "..");
var failures = [];
function ok(cond, name, detail){ console.log((cond ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if(!cond) failures.push(name); }
var mainFile = path.join(dir,"classflow.js"), cloudFile = path.join(dir,"classflow-cloud.js");
var main = fs.readFileSync(mainFile,"utf8"), cloud = fs.readFileSync(cloudFile,"utf8");
ok(fs.existsSync(mainFile)&&fs.existsSync(cloudFile), "交付双文件存在");
ok(main.indexOf("data-cf=\"archive\"")>=0 && main.indexOf("writeArchiveSnapshot")>=0, "A5 归档入口与 API-14 存在");
ok(/async function writeArchiveSnapshot/.test(main), "API-14 本地编排函数存在");
ok(/function guardWriteTarget/.test(main) && /code:"DENIED_PRODUCTION"/.test(main), "API-15 本地 fail-closed 门存在");
ok(!/GH_API\s*=\s*["']https:\/\/api\.github\.com\/repos\/DSDH-Python\/ISAD/.test(main), "旧生产 GH_API 硬编码已移除");
ok(!/teacherCode\s*:/.test(cloud) && cloud.indexOf("isad-teacher-2026")<0 && !/===\s*CFG\.teacherCode\b/.test(cloud), "云端无固定明文口令/明文比较");
ok(!/function submitAnswer\([^)]*\)\{[\s\S]{0,400}database\.from\("cf_answers"\)\.insert/.test(cloud), "旧 API-07 直连 insert 已停用");
ok(/function submitAnswerOnce/.test(cloud) && /status:"duplicate"/.test(cloud), "API-13 created/duplicate 客户端契约存在");
ok(!/console\.(log|debug|info|warn|error)\s*\(/.test(main) && !/console\.(log|debug|info|warn|error)\s*\(/.test(cloud), "可执行双文件无 console 调试输出");
ok(!/localStorage\.setItem\([^\n]*token/i.test(main), "PAT 未写入 localStorage");
ok(/sessionStorage\.setItem\(GH_TOKEN_KEY, token\)/.test(main), "PAT 仅保留原可选 sessionStorage 分支");
ok(/pendingArchives/.test(main) && /pendingId/.test(main) && /snapshotKey/.test(main), "pendingArchives 本地待同步载体存在");
ok(/payload\s*:JSON\.parse\(JSON\.stringify\(payload\)\)/.test(main) && !/pending:[\s\S]{0,500}token/.test(main), "pending 结构不包含 token（静态审查）");
ok(/buildArchiveCsvs/.test(main) && !/api\.github\.com[^\n]*csv/i.test(main), "FR-10 CSV 为客户端派生、无新增网络路径");
ok(/reproducibleRollCall/.test(main) && /Fisher/.test(main), "FR-12 独立可复算随机点名函数存在");
// 编号一致性：D1–D4 若与脚本同仓则检查冻结编号是否齐全；缺失文档作为提示不算运行失败。
var d2 = path.join(root,"02-需求分析.md"), d3 = path.join(root,"03-总体设计.md"), d4 = path.join(root,"04-详细设计.md");
if(fs.existsSync(d2)&&fs.existsSync(d3)&&fs.existsSync(d4)){
  var a=fs.readFileSync(d2,"utf8"),b=fs.readFileSync(d3,"utf8"),c=fs.readFileSync(d4,"utf8");
  var missingFR=[]; for(var i=1;i<=12;i++){var id="FR-"+(i<10?"0":"")+i; if(a.indexOf(id)<0||b.indexOf(id)<0||c.indexOf(id)<0) missingFR.push(id);}
  ok(missingFR.length===0,"D2/D3/D4 FR-01–FR-12 编号一致性",missingFR.join(",")||"12/12");
  var missingAPI=[]; for(var j=1;j<=15;j++){var api="API-"+(j<10?"0":"")+j; if(b.indexOf(api)<0) missingAPI.push(api);}
  ok(missingAPI.length===0,"D3 API-01–API-15 接口编号完整性",missingAPI.join(",")||"15/15");
} else console.log("SKIP 编号跨文档检查（未同时找到 D2–D4；本地提交仓库请保持同一根目录）");
// 运行三组纯本地/模拟测试；这是真实的本机子进程执行，不写仓库、不联网、不写生产。
["test_parse.js","test_archive.js","test_security.js"].forEach(function(file){
  var r=cp.spawnSync(process.execPath,[path.join(dir,file)],{encoding:"utf8",timeout:30000});
  var tail=(r.stdout||"").trim().split(/\r?\n/).slice(-1)[0]||"";
  ok(r.status===0,file+" 脚本",tail||(r.stderr||"").split(/\r?\n/)[0]);
  if(r.status!==0 && r.stderr) console.error(r.stderr.split(/\r?\n/).slice(0,8).join("\n"));
});
console.log("\nSUMMARY: " + (failures.length ? ("FAILED " + failures.length + " 项：" + failures.join("；")) : "全部检查通过"));
process.exit(failures.length ? 1 : 0);
