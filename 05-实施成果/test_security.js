#!/usr/bin/env node
/*
 * A3 教师身份 / M4 防重复作答 的本地 mock 自动化脚本（仅合成数据）
 * 运行：node 05-实施成果/test_security.js
 * 注意：这是 local mock 的流程验证，不是服务端原子/RLS 已生效的证据。
 */
"use strict";
var assert = require("node:assert/strict");
var Cloud = require("./classflow-cloud.js");
var passed = 0;
async function test(name, fn){
  try { await fn(); passed++; console.log("PASS " + name); }
  catch(err){ console.error("FAIL " + name + "\n" + (err && err.stack || err)); process.exitCode = 1; }
}
function expectCode(promise, code){
  return promise.then(function(){ throw new Error("expected rejection " + code); }, function(e){ assert.equal(e.code, code); });
}
(async function(){
  Cloud.__test.resetMock();
  await test("TC-06/08 无固定明文口令字面量；无 grant 的 role=teacher 被管理 API 拒绝", async function(){
    var fs = require("node:fs"), path = require("node:path");
    var src = fs.readFileSync(path.join(__dirname,"classflow-cloud.js"),"utf8");
    assert.equal(src.indexOf("isad-teacher-2026"), -1);
    assert.equal(/CFG\.teacherCode\b/.test(src), false);
    assert.equal(typeof Cloud.checkTeacherCode, "undefined");
    Cloud.setIdentity("teacher","ISAD","自报教师");
    assert.equal(Cloud.hasValidTeacherGrant(), false);
    await assert.rejects(function(){ return Cloud.publishQuestion({stem:"不应发布",options:["A","B"]}); }, /仅教师可发布题目/);
    await assert.rejects(function(){ return Cloud.hideDanmaku(1); }, /仅教师可隐藏弹幕/);
  });
  Cloud.__test.resetMock();
  await test("TC-07 128位随机一次性码：签发只回显一次；首次 granted，重放 used；审计不含原始码", async function(){
    var issued = await Cloud.issueOneTimeTeacherCode("ISAD", 300);
    assert.equal(issued.code.length, 22);
    assert.equal(Date.parse(issued.expiresAt)-Date.now() > 290000, true);
    var dump = JSON.stringify(Cloud.__test.mockState.codes) + JSON.stringify(Cloud.__test.mockState.audit);
    assert.equal(dump.indexOf(issued.code), -1);
    var first = await Cloud.consumeTeacherCode("ISAD", issued.code);
    assert.equal(first.status,"granted");
    assert.equal(first.grant.role,"teacher"); assert.equal(first.grant.classroomId,"ISAD");
    Cloud.setIdentity("teacher","ISAD","测试教师");
    assert.equal(Cloud.hasValidTeacherGrant(), true);
    Cloud.__test.resetMock();
    var issued2 = await Cloud.issueOneTimeTeacherCode("ISAD", 300);
    var first2 = await Cloud.consumeTeacherCode("ISAD", issued2.code);
    assert.equal(first2.status,"granted");
    var again = await Cloud.consumeTeacherCode("ISAD", issued2.code);
    assert.equal(again.status,"used");
    var dump2 = JSON.stringify(Cloud.__test.mockState.codes) + JSON.stringify(Cloud.__test.mockState.audit);
    assert.equal(dump2.indexOf(issued2.code), -1);
  });
  Cloud.__test.resetMock();
  await test("TC-08 错误码 invalid、过期 expired、TTL 越界拒绝；过期码不授予", async function(){
    assert.equal((await Cloud.consumeTeacherCode("ISAD", "not-a-real-code")).status, "invalid");
    await expectCode(Cloud.issueOneTimeTeacherCode("ISAD", 59), "INVALID_TTL");
    await expectCode(Cloud.issueOneTimeTeacherCode("bad room!", 300), "INVALID_CLASSROOM");
    var issued = await Cloud.issueOneTimeTeacherCode("ISAD", 60);
    var rec = Cloud.__test.mockState.codes[Object.keys(Cloud.__test.mockState.codes)[0]];
    rec.expires_at = new Date(Date.now()-1000).toISOString();
    assert.equal((await Cloud.consumeTeacherCode("ISAD", issued.code)).status, "expired");
    assert.equal(Cloud.hasValidTeacherGrant(), false);
  });
  Cloud.__test.resetMock();
  await test("TC-07 并发使用同码：最多一个 granted，其余 used", async function(){
    var issued = await Cloud.issueOneTimeTeacherCode("ISAD", 300);
    // 同一内存事件循环内原子条件判断；Promise.all 仅验证结果
    var results = await Promise.all([1,2,3,4,5].map(function(){ return Cloud.consumeTeacherCode("ISAD", issued.code); }));
    assert.equal(results.filter(function(r){ return r.status === "granted"; }).length, 1);
    assert.equal(results.filter(function(r){ return r.status === "used"; }).length, 4);
  });
  Cloud.__test.resetMock();
  await test("直接 setIdentity 切房间/非教师不能保留原 grant；clearIdentity 清除授权", async function(){
    Cloud.setIdentity("student","ISAD","学生甲");
    var issued = await Cloud.issueOneTimeTeacherCode("ISAD", 300);
    assert.equal((await Cloud.consumeTeacherCode("ISAD", issued.code)).status,"granted");
    Cloud.setIdentity("teacher","ISAD","教师");
    assert.equal(Cloud.hasValidTeacherGrant(), true);
    Cloud.setIdentity("student","ISAD","学生甲");
    assert.equal(Cloud.hasValidTeacherGrant(), false);
    Cloud.clearIdentity();
    assert.equal(Cloud.hasValidTeacherGrant(), false);
  });
  Cloud.__test.resetMock();
  await test("TC-09 created/duplicate：同一课堂+学号+题目有效记录仅 1；不同题/学号允许", async function(){
    Cloud.setIdentity("student","ISAD","昵称甲");
    var a = await Cloud.submitAnswerOnce({classroomId:"ISAD",studentId:"20260001",questionId:10,choice:1});
    assert.equal(a.status,"created"); assert.equal(a.studentId,"20260001"); assert.equal(a.questionId,10); assert.ok(a.answerId);
    var b = await Cloud.submitAnswerOnce({classroomId:"ISAD",studentId:"20260001",questionId:10,choice:3});
    assert.equal(b.status,"duplicate"); assert.equal(b.answerId,a.answerId);
    var c = await Cloud.submitAnswerOnce({classroomId:"ISAD",studentId:"20260001",questionId:11,choice:2});
    var d = await Cloud.submitAnswerOnce({classroomId:"ISAD",studentId:"20260002",questionId:10,choice:2});
    assert.equal(c.status,"created"); assert.equal(d.status,"created");
    var rows = Cloud.__test.mockAnswerRows(10);
    assert.equal(rows.length,2);
    assert.equal(rows.every(function(r){return /^sid_[0-9a-f]{8}$/.test(r.display_name);}),true);
    var dump = JSON.stringify(Cloud.__test.mockState.answers);
    assert.equal(dump.indexOf("20260001"),-1); assert.equal(dump.indexOf("昵称甲"),-1);
  });
  Cloud.__test.resetMock();
  await test("TC-10 统计源：重复请求不新增；旧昵称行保留但新口径应排除；API-07 直连写被停用", async function(){
    Cloud.setIdentity("student","ISAD","昵称甲");
    await Cloud.submitAnswerOnce({classroomId:"ISAD",studentId:"20260001",questionId:20,choice:0});
    await Cloud.submitAnswerOnce({classroomId:"ISAD",studentId:"20260001",questionId:20,choice:0});
    var rows = Cloud.__test.mockAnswerRows(20).concat([{id:"legacy-1",question_id:20,display_name:"昵称甲",choice:1}]);
    var valid = {}, excluded=0;
    rows.forEach(function(r){ if(/^sid_[0-9a-f]{8}$/.test(r.display_name)){ if(!valid[r.display_name]) valid[r.display_name]=r.choice; } else excluded++; });
    assert.equal(Object.keys(valid).length,1); assert.equal(excluded,1);
    await assert.rejects(function(){ return Cloud.submitAnswer(20,0); }, /旧作答接口已停用/);
    assert.equal(Cloud.config.teacherCode, undefined);
  });
  console.log("\nA3/M4 test_security summary: " + passed + " passed; exitCode=" + (process.exitCode || 0));
})();
