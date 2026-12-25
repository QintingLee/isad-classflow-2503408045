#!/usr/bin/env node
/*
 * A1 名单导入健壮性 · 纯 Node 自动化脚本（不使用浏览器/DOM、无第三方依赖）
 * 运行：node 05-实施成果/test_parse.js
 * 对应：FR-01、FR-02；A1 名单管理—学号校验与预览 / 默认值与汇总；TC-01–TC-05。
 * 本文件只含合成测试数据；是否通过以运行者本机真实输出为准。
 */
"use strict";
var assert = require("node:assert/strict");
var CF = require("./classflow.js");
var passed = 0;
function test(name, fn){
  try { fn(); passed++; console.log("PASS " + name); }
  catch(err){ console.error("FAIL " + name + "\n" + (err && err.stack || err)); process.exitCode = 1; }
}
function first(obj, key){ return obj.find(function(x){ return x[key]; }); }

test("TC-01 正常合法名单不误报，全部成功且不改学号前导零", function(){
  var p = CF.parseRosterText("学号,姓名,专业\n00123456,合成甲,信息资源管理\n20260002,合成乙,档案学");
  assert.equal(p.lineNumbers[0], 2);
  assert.equal(p.analysis.summary.total, 2);
  assert.equal(p.analysis.summary.success, 2);
  assert.equal(p.analysis.summary.skipped, 0);
  assert.equal(p.analysis.accepted[0].sid, "00123456");
  assert.equal(p.analysis.rows.filter(function(r){ return r.status !== "ok"; }).length, 0);
});

test("TC-02 同批重复学号：两侧高亮定位原行，仅首次保留，后续跳过", function(){
  var p = CF.parseRosterText("学号,姓名,专业\n20260001,合成甲,信息资源管理\n20269999,合成丙,档案学\n20260001,合成乙,图书馆学");
  var rows = p.analysis.rows;
  assert.equal(rows[0].status, "ok");
  assert.equal(rows[0].duplicateHighlight, true);
  assert.equal(rows[0].lineLabel, "第 2 行");
  assert.equal(rows[2].status, "skip");
  assert.equal(rows[2].duplicateHighlight, true);
  assert.equal(rows[2].reason, "重复学号");
  assert.equal(rows[2].lineLabel, "第 4 行");
  assert.equal(p.analysis.summary.success, 2);
  assert.equal(p.analysis.summary.skipped, 1);
});

test("TC-02b 追加模式与已有名单重复：新行跳过并标出与已有名单重复", function(){
  var p = CF.parseRosterText("学号,姓名,专业\n20260001,合成甲,信息资源管理\n20260003,合成丁,档案学");
  var a = CF.analyzeRosterRows(p, {学号:0,姓名:1,专业:2}, [{学号:"20260001"}]);
  assert.equal(a.rows[0].status, "skip");
  assert.equal(a.rows[0].reason, "与已有名单重复");
  assert.equal(a.rows[1].status, "ok");
  assert.deepEqual(a.summary, {total:2, success:1, skipped:1});
});

test("TC-03 缺失与非 8–12 位数字学号给原行号原因且不导入；非法不占首次名额", function(){
  var p = CF.parseRosterText("学号,姓名,专业\n1234567,合成甲,档案学\n20260001,合成乙,信息资源管理\n2026000123456,合成丙,信息资源管理\n2026ABCD,合成丁,信息资源管理\n,合成戊,信息资源管理");
  var rows = p.analysis.rows;
  assert.equal(rows[0].status, "skip"); assert.equal(rows[0].reason.indexOf("学号格式非法") >= 0, true);
  assert.equal(rows[1].status, "ok");
  assert.equal(rows[2].status, "skip"); assert.equal(rows[3].status, "skip"); assert.equal(rows[4].reason, "学号缺失");
  assert.equal(rows[0].lineLabel, "第 2 行"); assert.equal(rows[4].lineLabel, "第 6 行");
  assert.deepEqual(p.analysis.summary, {total:5, success:1, skipped:4});
});

test("TC-03b 8 位与 12 位为合法边界，内部空格不是合法数字串", function(){
  var p = CF.parseRosterText("学号,姓名,专业\n20260001,合成甲,档案学\n202600012345,合成乙,档案学\n2026 0003,合成丙,档案学");
  assert.equal(p.analysis.rows[0].status, "ok");
  assert.equal(p.analysis.rows[1].status, "ok");
  assert.equal(p.analysis.rows[2].status, "skip");
});

test("TC-04 空专业/未映射专业：预览分析标缺省并规范为未填写，该行仍成功", function(){
  var p = CF.parseRosterText("学号,姓名,专业\n20260001,合成甲,\n20260002,合成乙,图书馆学");
  assert.equal(p.analysis.rows[0].status, "ok");
  assert.equal(p.analysis.rows[0].majorDefault, true);
  assert.equal(p.analysis.rows[0].major, "未填写");
  assert.equal(p.analysis.rows[1].majorDefault, false);
  var p2 = CF.parseRosterText("学号,姓名\n20260001,合成甲");
  assert.equal(p2.analysis.accepted[0].major, "未填写");
});

test("TC-05 混合名单成功 N + 跳过 M = K，跳过逐项给行号原因；空行占物理行号但不计 K", function(){
  var text = "学号,姓名,专业\n\n20260001,合成甲,信息资源管理\n20260001,合成乙,图书馆学\n12345,合成丙,\n20260004,合成丁,";
  var p = CF.parseRosterText(text);
  assert.equal(p.analysis.summary.total, 4);
  assert.equal(p.analysis.summary.success, 2);
  assert.equal(p.analysis.summary.skipped, 2);
  assert.equal(p.analysis.rows[1].lineLabel, "第 4 行");
  assert.equal(p.analysis.rows[2].lineLabel, "第 5 行");
  assert.equal(p.analysis.accepted[0].major, "信息资源管理");
  assert.equal(p.analysis.rows[1].reason, "重复学号");
  assert.equal(p.analysis.rows[3].major, "未填写");
  assert.equal(p.analysis.skipped.every(function(s){ return !!s.lineLabel && !!s.reason; }), true);
});

test("JSON 输入：无物理行时使用第 n 条记录，并可检测批内重复", function(){
  var p = CF.parseRosterText(JSON.stringify([{学号:"20260001",姓名:"合成甲",专业:""},{学号:"20260001",姓名:"合成乙",专业:"档案学"}]));
  assert.equal(p.json, true);
  assert.equal(p.analysis.rows[0].lineLabel, "第 1 条记录");
  assert.equal(p.analysis.rows[1].lineLabel, "第 2 条记录");
  assert.equal(p.analysis.rows[0].major, "未填写");
  assert.equal(p.analysis.rows[1].reason, "重复学号");
});

test("纯函数输出稳定：同一输入两次分析一致，不会修改传入 mapping/已有数组", function(){
  var p = CF.parseRosterText("学号,姓名,专业\n20260001,合成甲,");
  var mapping = {学号:0,姓名:1,专业:2};
  var before = JSON.stringify(mapping);
  var a = CF.analyzeRosterRows(p, mapping, []);
  var b = CF.analyzeRosterRows(p, mapping, []);
  assert.equal(a.summary.success, 1);
  assert.deepEqual(a.rows[0].major, b.rows[0].major);
  assert.equal(JSON.stringify(mapping), before);
});

console.log("\nA1 test_parse summary: " + passed + " passed; exitCode=" + (process.exitCode || 0));
