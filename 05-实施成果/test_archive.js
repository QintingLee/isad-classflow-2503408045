#!/usr/bin/env node
/*
 * A5 归档/脱敏/幂等/白名单的本地自动化脚本（不联网；仅合成数据）
 * 运行：node 05-实施成果/test_archive.js
 * 对应：FR-06/07/08/09/10/12；A5 三模块、M5、S1、C1；TC-11–TC-16、TC-18、TC-20。
 */
"use strict";
var assert = require("node:assert/strict");
var CF = require("./classflow.js");
var passed = 0;
function test(name, fn){
  try { fn(); passed++; console.log("PASS " + name); }
  catch(err){ console.error("FAIL " + name + "\n" + (err && err.stack || err)); process.exitCode = 1; }
}
async function atest(name, fn){
  try { await fn(); passed++; console.log("PASS " + name); }
  catch(err){ console.error("FAIL " + name + "\n" + (err && err.stack || err)); process.exitCode = 1; }
}
function clone(x){ return JSON.parse(JSON.stringify(x)); }
function fixture(){
  return {
    classroomId:"ISAD", sessionDate:"2026-12-23", sessionSeq:1, nowDate:"2026-12-23T10:00:00.000Z",
    roster:[
      {学号:"20260001",姓名:"合成甲",专业:"信息资源管理",状态:"请假",备注:"私密备注不应入仓"},
      {学号:"20260002",姓名:"合成乙",专业:"",状态:"正常",备注:""}
    ],
    danmaku:[
      {id:2,content:"第二条弹幕",nickname:"不应公开的昵称",visible:true,created_at:"2026-12-23T09:00:00Z"},
      {id:1,content:"第一条弹幕",nickname:"也不公开",visible:false,created_at:"2026-12-23T08:00:00Z"}
    ],
    questions:[{id:10,stem:"合成题干",options:"[\"选项A\",\"选项B\"]",answer_index:1,explanation:"合成解析",published:true,created_at:"2026-12-23T08:00:00Z",updated_at:null}],
    answers:[
      {id:1,question_id:10,display_name:"sid_c6f4841c",choice:1},
      {id:2,question_id:10,display_name:"sid_c6f4841c",choice:0},
      {id:3,question_id:10,display_name:"张三",choice:0},
      {id:4,question_id:10,display_name:"sid_f44cb6dd",choice:2}
    ]
  };
}
var snap = CF.buildArchiveSnapshot(fixture());
test("TC-11 五类文件齐全、UTF-8 JSON 可解析、6字段信封、空数据仍存在", function(){
  assert.deepEqual(Object.keys(snap.files), ["roster.json","attendance.json","danmaku.json","questions.json","answers_summary.json"]);
  assert.equal(snap.snapshotKey, "v1--ISAD--20261223--01");
  ["roster","attendance","danmaku","questions","answers_summary"].forEach(function(kind){
    var env = JSON.parse(snap.files[kind+".json"]);
    assert.deepEqual(Object.keys(env), ["schemaVersion","kind","classroomId","snapshotKey","generatedAt","records"]);
    assert.equal(env.kind, kind); assert.equal(env.snapshotKey, snap.snapshotKey);
    assert.equal(env.schemaVersion, "1.0"); assert.equal(Array.isArray(env.records), true);
  });
  var empty = CF.buildArchiveSnapshot({classroomId:"ISAD",sessionDate:"2026-12-23",nowDate:"2026-12-23T10:00:00Z",roster:[],danmaku:[],questions:[],answers:[]});
  assert.deepEqual(JSON.parse(empty.files["danmaku.json"]).records, []);
  assert.deepEqual(JSON.parse(empty.files["answers_summary.json"]).records, []);
});
test("TC-12 公开快照脱敏：学号只 8hex 假名、姓名首字掩码、备注/昵称不进公开记录", function(){
  assert.equal(snap.payload.roster.records[0].studentPseudonym, CF.sha256Hex("20260001").slice(0,8));
  assert.equal(snap.payload.roster.records[0].nameMasked, "合*");
  assert.equal(snap.payload.attendance.records[0].studentPseudonym, snap.payload.roster.records[0].studentPseudonym);
  assert.equal(JSON.stringify(snap.payload.roster).indexOf("私密备注不应入仓"), -1);
  assert.equal(snap.payload.attendance.records[0].status, "请假");
  assert.equal(JSON.stringify(snap.payload.danmaku).indexOf("不应公开的昵称"), -1);
  assert.equal(JSON.stringify(snap.payload.roster).indexOf("20260001"), -1);
  assert.equal(snap.payload.roster.records[1].major, "未填写");
  assert.equal(snap.payload.danmaku.records[0].messageSeq, 1);
  assert.equal(snap.payload.danmaku.records[0].visible, false);
});
test("TC-13 答卷统计只聚合；重复/旧昵称不虚增；公开区无逐人 choice", function(){
  var r = snap.payload.answers_summary.records[0];
  assert.equal(r.validRespondentCount, 2);
  assert.deepEqual(r.optionCounts, [0,1,1,0]);
  assert.deepEqual(r.optionRatios, [0,0.5,0.5,0]);
  assert.equal(r.invalidLegacyRowsExcluded, 1);
  assert.equal(JSON.stringify(snap.payload.answers_summary).indexOf("\"choice\""), -1);
  assert.equal(JSON.stringify(snap.payload).indexOf("sid_c6f4841c"), -1);
  assert.equal(snap.payload.answers_summary.records[0].hasOwnProperty("choice"), false);
});
test("TC-18 CSV 由同一 JSON 派生，字段/脱敏一致，不含原始学号/姓名/明细", function(){
  var csv = CF.buildArchiveCsvs(snap.payload);
  assert.equal(csv["roster.csv"].split("\r\n")[0], "schemaVersion,classroomId,snapshotKey,studentPseudonym,nameMasked,major");
  assert.equal(csv["attendance.csv"].indexOf("20260001"), -1);
  assert.equal(csv["roster.csv"].indexOf("合*") >= 0, true);
  assert.equal(csv["answers_summary.csv"].split("\r\n").filter(Boolean).length, 1 + 4);
  assert.equal(csv["roster.csv"].indexOf("私密备注"), -1);
});
test("API-15 白名单默认值：生产硬拒绝、未知拒绝、本地 mock 允许、纯本地", function(){
  CF.configureWritePolicy({selfTestRepos:[],localMockIds:["local-mock"],testClassroomIds:[]});
  assert.deepEqual(CF.guardWriteTarget({kind:"production"}), {allowed:false,code:"DENIED_PRODUCTION"});
  assert.equal(CF.guardWriteTarget({kind:"self_test_repo",owner:"DSDH-Python",repo:"ISAD",branch:"main"}).code, "DENIED_PRODUCTION");
  assert.equal(CF.guardWriteTarget({kind:"self_test_repo",owner:"someone",repo:"random",branch:"feature"}).code, "DENIED_NOT_ALLOWLISTED");
  assert.equal(CF.guardWriteTarget({kind:"local_mock",id:"local-mock"}).allowed, true);
  assert.equal(CF.guardWriteTarget({kind:"local_mock"}).code, "MALFORMED");
});
test("payload 黑名单：额外 studentId/原始 choice 或同 key 不同摘要被拒绝", function(){
  var bad = clone(snap.payload); bad.roster.records[0].studentId = "20260001";
  assert.throws(function(){ CF.validateArchivePayload(bad, "ISAD", snap.snapshotKey); }, function(e){ return e.code === "INVALID_SNAPSHOT"; });
  var bad2 = clone(snap.payload); bad2.answers_summary.records[0].choice = 1;
  assert.throws(function(){ CF.validateArchivePayload(bad2, "ISAD", snap.snapshotKey); }, function(e){ return e.code === "INVALID_SNAPSHOT"; });
});
test("FR-12 随机点名同 seed 同序列、可复算；不写答卷状态", function(){
  var ids = ["s1","s2","s3","s4","s5","s6","s7"];
  var a = CF.reproducibleRollCall(ids, "ISAD", "2026-12-23");
  var b = CF.reproducibleRollCall(ids, "ISAD", "2026-12-23");
  assert.deepEqual(a.order, b.order);
  assert.deepEqual(ids, ["s1","s2","s3","s4","s5","s6","s7"]);
  assert.equal(a.seed, "ISAD|2026-12-23");
  assert.deepEqual(a.order.slice().sort(), ids.slice().sort());
});

(async function(){
  await atest("TC-11/12/14 local mock：首次 committed，重复同 snapshotKey/digest 仍 committed 不增文件", async function(){
    CF.__test.resetMockRepo();
    CF.configureWritePolicy({selfTestRepos:[],localMockIds:["local-mock"],testClassroomIds:[]});
    var target = {kind:"local_mock",id:"local-mock"};
    var r1 = await CF.writeArchiveSnapshot({target:target,token:"",classroomId:"ISAD",snapshotKey:snap.snapshotKey,baseSha:null,payload:snap.payload});
    assert.equal(r1.status,"committed"); assert.equal(r1.writtenPaths.length,5);
    var repo = CF.__test.getMockRepo().spaces["local-mock"];
    var files = Object.keys(repo.files); assert.equal(files.length,6);
    assert.equal(files.filter(function(p){return p.indexOf("snapshots/v1--ISAD--20261223--01/")>=0;}).length,5);
    var written = Object.keys(repo.files).map(function(k){return repo.files[k].text;}).join("\n");
    assert.equal(written.indexOf("20260001"),-1); assert.equal(written.indexOf("私密备注不应入仓"),-1); assert.equal(written.indexOf("不应公开的昵称"),-1);
    var r2 = await CF.writeArchiveSnapshot({target:target,token:"",classroomId:"ISAD",snapshotKey:snap.snapshotKey,baseSha:null,payload:snap.payload});
    assert.equal(r2.status,"committed"); assert.equal(Object.keys(repo.files).length,6);
    var snap2 = CF.buildArchiveSnapshot(Object.assign({},fixture(),{sessionSeq:2}));
    var r3 = await CF.writeArchiveSnapshot({target:target,token:"",classroomId:"ISAD",snapshotKey:snap2.snapshotKey,
      baseSha:"stale-sha-for-conflict-test",payload:snap2.payload});
    assert.equal(r3.status,"committed"); assert.equal(r3.retries,1);
    assert.equal(JSON.parse(repo.files["data/classrooms/ISAD/archive-index.json"].text).snapshots.length,2);
  });
  await atest("TC-15 自建仓 409：重取 sha 合并后重试成功，retries=1，writtenPaths 不重复", async function(){
    CF.configureWritePolicy({selfTestRepos:[{owner:"demo-user",repo:"isad-classflow-test01",branch:"test-archive"}]});
    var target={kind:"self_test_repo",owner:"demo-user",repo:"isad-classflow-test01",branch:"test-archive"};
    var files={}, budget=1;
    var oldFetch=global.fetch;
    global.fetch=async function(url,opt){
      opt=opt||{}; var u=new URL(url), mark="/contents/", path=decodeURIComponent(u.pathname.slice(u.pathname.indexOf(mark)+mark.length));
      if(!opt.method||opt.method==="GET"){
        var f=files[path]; if(!f) return {status:404,json:async function(){return {};}};
        return {status:200,json:async function(){return {sha:f.sha,content:Buffer.from(f.text,"utf8").toString("base64")};}};
      }
      var body=JSON.parse(opt.body);
      if(budget>0 && path.endsWith("archive-index.json")){ budget--; return {status:409,json:async function(){return {message:"simulated conflict"};}}; }
      var cur=files[path];
      if(cur && body.sha!==cur.sha) return {status:409,json:async function(){return {message:"sha conflict"};}};
      var text=Buffer.from(body.content,"base64").toString("utf8"); files[path]={text:text,sha:"fake-"+CF.sha256Hex(text)};
      return {status:200,json:async function(){return {content:{sha:files[path].sha},commit:{sha:"mock-commit"}};}};
    };
    try{
      var r=await CF.writeArchiveSnapshot({target:target,token:"fake-token-not-persisted",classroomId:"ISAD",snapshotKey:snap.snapshotKey,baseSha:null,payload:snap.payload});
      assert.equal(r.status,"committed"); assert.equal(r.retries,1); assert.equal(r.writtenPaths.length,5); assert.equal(new Set(r.writtenPaths).size,5);
      assert.equal(Object.keys(files).length,6);
    } finally { global.fetch=oldFetch; }
  });
  await atest("TC-15 自建仓持续 409：总尝试=3、retries=2、返回 pending 且不含 PAT", async function(){
    CF.configureWritePolicy({selfTestRepos:[{owner:"demo-user",repo:"isad-classflow-test01",branch:"test-archive"}]});
    var target={kind:"self_test_repo",owner:"demo-user",repo:"isad-classflow-test01",branch:"test-archive"};
    var files={}, oldFetch=global.fetch, puts=0;
    global.fetch=async function(url,opt){
      opt=opt||{}; var u=new URL(url), mark="/contents/", path=decodeURIComponent(u.pathname.slice(u.pathname.indexOf(mark)+mark.length));
      if(!opt.method||opt.method==="GET"){ var f=files[path]; if(!f) return {status:404,json:async function(){return {};}}; return {status:200,json:async function(){return {sha:f.sha,content:Buffer.from(f.text,"utf8").toString("base64")};}}; }
      puts++;
      if(path.endsWith("archive-index.json")) return {status:409,json:async function(){return {message:"always conflict"};}};
      var body=JSON.parse(opt.body), text=Buffer.from(body.content,"base64").toString("utf8"); files[path]={text:text,sha:"fake-"+CF.sha256Hex(text)};
      return {status:200,json:async function(){return {content:{sha:files[path].sha}};}};
    };
    try{
      var r=await CF.writeArchiveSnapshot({target:target,token:"fake-token-not-persisted",classroomId:"ISAD",snapshotKey:snap.snapshotKey,baseSha:null,payload:snap.payload});
      assert.equal(r.status,"pending"); assert.equal(r.retries,2); assert.equal(r.pending.attempts,3); assert.equal(r.pending.lastError,"CONFLICT_EXHAUSTED");
      assert.equal(JSON.stringify(r.pending).indexOf("fake-token-not-persisted"),-1);
      assert.equal(puts,8); /* 5 files once + index PUT 3 total attempts */
    } finally { global.fetch=oldFetch; }
  });
  console.log("\nA5 test_archive summary: " + passed + " passed; exitCode=" + (process.exitCode || 0));
})();
