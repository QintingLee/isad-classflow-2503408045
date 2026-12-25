/* ===========================================================
   ClassFlow · 《信息系统分析与设计》课堂悬浮条
   功能：名单导入 / 考勤状态标记 / 选课名单.json 生成 · 弹幕 · 练习入口
   依赖：无（原生 JS）；样式见 style.css 末尾 ClassFlow 段
   =========================================================== */
(function(){
  "use strict";

  var STORE_KEY  = "isad_classflow_roster_v1";
  var SESSION_KEY = "isad_classflow_prompted_v1";
  var ROSTER_URL = "../%E9%80%89%E8%AF%BE%E5%90%8D%E5%8D%95.json";
  var REPO_FILE = "选课名单.json";
  var XLSX_LIB = "../vendor/xlsx.full.min.js";
  var DB_NAME = "isad-classflow";
  var GH_API_BASE = "https://api.github.com";
  var GH_TOKEN_KEY = "isad_classflow_github_token_v1";
  var PRODUCTION_TARGET = {kind:"production", owner:"DSDH-Python", repo:"ISAD", branch:"main"};
  var DEFAULT_WRITE_POLICY = {selfTestRepos:[], localMockIds:["local-mock"], testClassroomIds:[]};
  var STATUS = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];
  var STATUS_CODE = {"正常":"normal", "请假":"leave", "缺勤":"absent", "迟到":"late", "早退":"early", "其他":"other"};
  var SEEDS = [
    "欢迎来到《信息系统分析与设计》课堂",
    "ClassFlow 弹幕已开启，请文明发言",
    "有疑问可以课后在课程仓库提 Issue",
    "第 1—9 章实验共用同一项目主线",
    "记得保存学习进度与练习证据"
  ];

  var state = {
    roster: {课程:"信息系统分析与设计", 更新时间:"", 学生:[]},
    modal: null,
    lastFocus: null,
    toastTimer: null,
    danmakuOn: false,
    danmakuTimer: null,
    rosterView: {filter:"全部", keyword:""},
    xlsxPromise: null,
    githubToken: "",
    live: {dmStop:null, qStop:null, lastDm:0, lastQ:0, currentQ:0, dmList:[], studentId:""},
    writePolicy: {selfTestRepos:[], localMockIds:["local-mock"], testClassroomIds:[]},
    mockRepo: {spaces:{}},
    archiveBusy: false
  };

  function cloud(){ return (typeof window !== "undefined" && window.ClassFlowCloud) || null; }

  /* ===========================================================
     A5 归档/脱敏/白名单/API-14 的本期新增实现（原生 JS，无新依赖）
     仅本地 mock 与自建测试仓的接口编排；真实服务端约束待核实。
     =========================================================== */
  function archiveErr(code, message, status){
    var e = new Error(message || code);
    e.code = code;
    if(status) e.status = status;
    return e;
  }
  function utf8Bytes(str){
    var s = String(str), out = [], i;
    if(typeof TextEncoder !== "undefined") return Array.prototype.slice.call(new TextEncoder().encode(s));
    s = unescape(encodeURIComponent(s));
    for(i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }
  function sha256Hex(str){
    var K = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ];
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var bytes = utf8Bytes(str), bitLen = bytes.length * 8, bitHi = Math.floor(bitLen / 0x100000000) >>> 0;
    var bitLo = bitLen >>> 0, i, j;
    bytes.push(0x80);
    while(bytes.length % 64 !== 56) bytes.push(0);
    bytes.push((bitHi >>> 24) & 255, (bitHi >>> 16) & 255, (bitHi >>> 8) & 255, bitHi & 255,
      (bitLo >>> 24) & 255, (bitLo >>> 16) & 255, (bitLo >>> 8) & 255, bitLo & 255);
    function rotr(x,n){ return (x >>> n) | (x << (32 - n)); }
    for(i = 0; i < bytes.length; i += 64){
      var w = new Array(64);
      for(j = 0; j < 16; j++){
        w[j] = ((bytes[i+j*4] << 24) | (bytes[i+j*4+1] << 16) | (bytes[i+j*4+2] << 8) | bytes[i+j*4+3]) >>> 0;
      }
      for(j = 16; j < 64; j++){
        var s0 = rotr(w[j-15],7) ^ rotr(w[j-15],18) ^ (w[j-15] >>> 3);
        var s1 = rotr(w[j-2],17) ^ rotr(w[j-2],19) ^ (w[j-2] >>> 10);
        w[j] = (w[j-16] + s0 + w[j-7] + s1) >>> 0;
      }
      var a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
      for(j = 0; j < 64; j++){
        var S1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25);
        var ch = (e & f) ^ ((~e) & g);
        var t1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
        var S0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
      }
      H[0]=(H[0]+a)>>>0; H[1]=(H[1]+b)>>>0; H[2]=(H[2]+c)>>>0; H[3]=(H[3]+d)>>>0;
      H[4]=(H[4]+e)>>>0; H[5]=(H[5]+f)>>>0; H[6]=(H[6]+g)>>>0; H[7]=(H[7]+h)>>>0;
    }
    return H.map(function(x){ var s=(x>>>0).toString(16); while(s.length<8) s="0"+s; return s; }).join("");
  }
  function canonicalStringify(v){
    if(v === null || typeof v !== "object") return JSON.stringify(v);
    if(Array.isArray(v)) return "[" + v.map(canonicalStringify).join(",") + "]";
    return "{" + Object.keys(v).sort().map(function(k){
      return JSON.stringify(k) + ":" + canonicalStringify(v[k]);
    }).join(",") + "}";
  }
  function studentPseudonym(sid){
    var s = String(sid == null ? "" : sid).trim();
    if(!/^[0-9]{8,12}$/.test(s)) throw archiveErr("INVALID_STUDENT_ID", "学号不符合 8–12 位数字规则");
    return sha256Hex(s).slice(0,8);
  }
  function maskStudentName(name){
    var s = String(name == null ? "" : name).trim();
    if(!s) return "*";
    var chars = Array.from ? Array.from(s) : s.split("");
    return chars[0] + "*";
  }
  function validArchiveClassroomId(id){ return typeof id === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(id); }
  function pad2(n){ return n < 10 ? "0" + n : String(n); }
  function archiveDateKey(dateInput){
    var d = dateInput instanceof Date ? dateInput : new Date(dateInput == null ? Date.now() : dateInput);
    if(isNaN(d.getTime())) throw archiveErr("INVALID_SNAPSHOT", "归档日期无效");
    var sh = new Date(d.getTime() + 8 * 3600 * 1000);
    return sh.getUTCFullYear() + "-" + pad2(sh.getUTCMonth() + 1) + "-" + pad2(sh.getUTCDate());
  }
  function makeSnapshotKey(classroomId, sessionDate, sessionSeq){
    if(!validArchiveClassroomId(classroomId)) throw archiveErr("INVALID_SNAPSHOT", "classroomId 须匹配 ^[A-Za-z0-9_-]{1,24}$");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(sessionDate || ""))) throw archiveErr("INVALID_SNAPSHOT", "sessionDate 须为 YYYY-MM-DD");
    var seq = Number(sessionSeq == null ? 1 : sessionSeq);
    if(!Number.isInteger(seq) || seq < 1 || seq > 99) throw archiveErr("INVALID_SNAPSHOT", "sessionSeq 须为 1–99 的整数");
    return "v1--" + classroomId + "--" + sessionDate.replace(/-/g, "") + "--" + pad2(seq);
  }
  var ARCHIVE_KINDS = ["roster","attendance","danmaku","questions","answers_summary"];
  var ARCHIVE_RECORD_FIELDS = {
    roster:["studentPseudonym","nameMasked","major"],
    attendance:["studentPseudonym","status"],
    danmaku:["messageSeq","content","visible","createdAt"],
    questions:["questionSeq","stem","options","answerIndex","explanation","published","createdAt","updatedAt"],
    answers_summary:["questionSeq","validRespondentCount","optionCounts","optionRatios","invalidLegacyRowsExcluded"]
  };
  function sameStringSet(keys, allowed){
    if(keys.length !== allowed.length) return false;
    var want = {}; allowed.forEach(function(k){ want[k] = true; });
    return keys.every(function(k){ return want[k] === true; });
  }
  function parseArchiveQuestionOptions(raw){
    var arr = raw;
    if(typeof raw === "string"){
      try { arr = JSON.parse(raw); } catch(e){ throw archiveErr("INVALID_SNAPSHOT", "题目 options 不是合法 JSON 数组"); }
    }
    if(!Array.isArray(arr)) throw archiveErr("INVALID_SNAPSHOT", "题目 options 须为数组或 JSON 数组字符串");
    return arr.map(function(x){ return String(x); });
  }
  function buildArchiveSnapshot(input){
    input = input || {};
    var classroomId = String(input.classroomId || "").trim();
    if(!validArchiveClassroomId(classroomId)) throw archiveErr("INVALID_SNAPSHOT", "classroomId 不规范");
    var nowDate = input.nowDate == null ? new Date() : new Date(input.nowDate);
    if(isNaN(nowDate.getTime())) throw archiveErr("INVALID_SNAPSHOT", "nowDate 无效");
    var generatedAt = nowDate.toISOString();
    var sessionDate = input.sessionDate || archiveDateKey(nowDate);
    var snapshotKey = makeSnapshotKey(classroomId, sessionDate, input.sessionSeq);
    var roster = Array.isArray(input.roster) ? input.roster : [];
    var rawAnswers = Array.isArray(input.answers) ? input.answers : [];
    var rosterRecords = roster.map(function(s){
      var sid = trim(s.学号);
      var major = trim(s.专业);
      return {studentPseudonym:studentPseudonym(sid), nameMasked:maskStudentName(s.姓名), major:major || "未填写"};
    });
    var attendanceRecords = roster.map(function(s, i){
      var st = trim(s.状态);
      return {studentPseudonym:rosterRecords[i].studentPseudonym, status:STATUS.indexOf(st) > -1 ? st : "正常"};
    });
    var danmakuRecords = (Array.isArray(input.danmaku) ? input.danmaku.slice() : []).sort(function(a,b){
      return (Number(a.id) || 0) - (Number(b.id) || 0);
    }).map(function(r, i){
      return {messageSeq:i+1, content:String(r.content == null ? "" : r.content), visible:r.visible !== false, createdAt:r.created_at || null};
    });
    var qs = (Array.isArray(input.questions) ? input.questions.slice() : []).sort(function(a,b){
      return (Number(a.id) || 0) - (Number(b.id) || 0);
    });
    var questionRecords = qs.map(function(q, i){
      return {
        questionSeq:i+1, stem:String(q.stem == null ? "" : q.stem),
        options:parseArchiveQuestionOptions(q.options),
        answerIndex:Number.isInteger(Number(q.answer_index)) && Number(q.answer_index) >= 0 ? Number(q.answer_index) : 0,
        explanation:String(q.explanation == null ? "" : q.explanation),
        published:q.published !== false,
        createdAt:q.created_at || null, updatedAt:q.updated_at || null
      };
    });
    var summaryRecords = qs.map(function(q, i){
      var qid = parseInt(q.id,10), seen = {}, counts=[0,0,0,0], invalid=0;
      rawAnswers.forEach(function(a){
        if(parseInt(a.question_id,10) !== qid) return;
        var dn = String(a.display_name == null ? "" : a.display_name), ch = Number(a.choice);
        if(/^sid_[0-9a-f]{8}$/.test(dn) && Number.isInteger(ch) && ch >= 0 && ch <= 3){
          if(!seen[dn]){ seen[dn] = true; counts[ch]++; }
        } else { invalid++; }
      });
      var valid = Object.keys(seen).length;
      return {questionSeq:i+1, validRespondentCount:valid, optionCounts:counts,
        optionRatios:counts.map(function(n){ return valid ? Number((n/valid).toFixed(4)) : 0; }),
        invalidLegacyRowsExcluded:invalid};
    });
    function env(kind, records){
      return {schemaVersion:"1.0", kind:kind, classroomId:classroomId, snapshotKey:snapshotKey, generatedAt:generatedAt, records:records};
    }
    var payload = {
      roster:env("roster",rosterRecords), attendance:env("attendance",attendanceRecords),
      danmaku:env("danmaku",danmakuRecords), questions:env("questions",questionRecords),
      answers_summary:env("answers_summary",summaryRecords)
    };
    var files = {};
    ARCHIVE_KINDS.forEach(function(kind){ files[kind+".json"] = JSON.stringify(payload[kind], null, 2) + "\n"; });
    return {snapshotKey:snapshotKey, generatedAt:generatedAt, payload:payload, files:files,
      payloadDigest:sha256Hex(canonicalStringify(payload))};
  }
  function validateArchivePayload(payload, classroomId, snapshotKey){
    if(!payload || typeof payload !== "object") throw archiveErr("INVALID_SNAPSHOT", "payload 须为对象");
    var texts = {};
    ARCHIVE_KINDS.forEach(function(kind){
      var env = payload[kind];
      if(!env || typeof env !== "object" || Array.isArray(env)) throw archiveErr("INVALID_SNAPSHOT", "缺少 " + kind);
      if(!sameStringSet(Object.keys(env), ["schemaVersion","kind","classroomId","snapshotKey","generatedAt","records"])){
        throw archiveErr("INVALID_SNAPSHOT", kind + " 信封字段不符合冻结规范");
      }
      if(env.schemaVersion !== "1.0" || env.kind !== kind || env.classroomId !== classroomId || env.snapshotKey !== snapshotKey){
        throw archiveErr("INVALID_SNAPSHOT", kind + " 信封标识不一致");
      }
      if(typeof env.generatedAt !== "string" || isNaN(Date.parse(env.generatedAt)) || !Array.isArray(env.records)){
        throw archiveErr("INVALID_SNAPSHOT", kind + " generatedAt/records 非法");
      }
      env.records.forEach(function(rec){
        if(!rec || typeof rec !== "object" || Array.isArray(rec) || !sameStringSet(Object.keys(rec), ARCHIVE_RECORD_FIELDS[kind])){
          throw archiveErr("INVALID_SNAPSHOT", kind + " 记录含未授权字段");
        }
      });
      if(kind === "answers_summary"){
        env.records.forEach(function(r){
          if(!Array.isArray(r.optionCounts) || r.optionCounts.length !== 4 || !Array.isArray(r.optionRatios) || r.optionRatios.length !== 4){
            throw archiveErr("INVALID_SNAPSHOT", "answers_summary 选项聚合必须四项");
          }
        });
      }
      texts[kind+".json"] = JSON.stringify(env, null, 2) + "\n";
    });
    return texts;
  }
  function csvCell(v){
    var s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s;
  }
  function csvLine(values){ return values.map(csvCell).join(",") + "\r\n"; }
  /* FR-10：仅从同一权威 JSON 快照派生三个表格阅览副本，不新增网络 API。 */
  function buildArchiveCsvs(payload){
    if(!payload || !payload.roster) throw archiveErr("INVALID_SNAPSHOT", "缺少可派生的快照");
    validateArchivePayload(payload, payload.roster.classroomId, payload.roster.snapshotKey);
    var rEnv = payload.roster, aEnv = payload.attendance, sEnv = payload.answers_summary;
    var rosterCsv = csvLine(["schemaVersion","classroomId","snapshotKey","studentPseudonym","nameMasked","major"]);
    rEnv.records.forEach(function(r){ rosterCsv += csvLine([rEnv.schemaVersion,rEnv.classroomId,rEnv.snapshotKey,r.studentPseudonym,r.nameMasked,r.major]); });
    var attendanceCsv = csvLine(["schemaVersion","classroomId","snapshotKey","studentPseudonym","status"]);
    aEnv.records.forEach(function(r){ attendanceCsv += csvLine([aEnv.schemaVersion,aEnv.classroomId,aEnv.snapshotKey,r.studentPseudonym,r.status]); });
    var summaryCsv = csvLine(["schemaVersion","classroomId","snapshotKey","questionSeq","validRespondentCount","optionIndex","optionCount","optionRatio","invalidLegacyRowsExcluded"]);
    sEnv.records.forEach(function(r){
      for(var i = 0; i < 4; i++){
        summaryCsv += csvLine([sEnv.schemaVersion,sEnv.classroomId,sEnv.snapshotKey,r.questionSeq,r.validRespondentCount,i,r.optionCounts[i],r.optionRatios[i],r.invalidLegacyRowsExcluded]);
      }
    });
    return {"roster.csv":rosterCsv,"attendance.csv":attendanceCsv,"answers_summary.csv":summaryCsv};
  }
  /*
   * FR-12（Could）：纯客户端可复算随机点名，不联网、不写答卷统计。
   * seed 固定为「课堂号 + | + Asia/Shanghai 日期」；确定性 SHA-256 流 + 拒绝采样 + Fisher–Yates。
   */
  function reproducibleRollCall(studentIds, classroomId, dateKey){
    if(!validArchiveClassroomId(classroomId) || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ""))) throw archiveErr("INVALID_INPUT", "课堂号或日期无效");
    var arr = (studentIds || []).slice(), counter = 0, seed = classroomId + "|" + dateKey;
    function nextUint32(){
      var h = sha256Hex(seed + "|" + counter); counter++;
      return parseInt(h.slice(0,8),16) >>> 0;
    }
    function randomBelow(n){
      var limit = Math.floor(0x100000000 / n) * n, x;
      do { x = nextUint32(); } while(x >= limit);
      return x % n;
    }
    for(var i = arr.length - 1; i > 0; i--){
      var j = randomBelow(i + 1), tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return {classroomId:classroomId, dateKey:dateKey, seed:seed, order:arr};
  }

  /* API-15：纯本地 fail-closed 白名单；不读 token、不联网。 */
  function getWritePolicy(){
    return {selfTestRepos:state.writePolicy.selfTestRepos.map(function(r){ return {owner:r.owner,repo:r.repo,branch:r.branch}; }),
      localMockIds:state.writePolicy.localMockIds.slice(), testClassroomIds:state.writePolicy.testClassroomIds.slice()};
  }
  function configureWritePolicy(policy){
    policy = policy || {};
    if("selfTestRepos" in policy) state.writePolicy.selfTestRepos = (policy.selfTestRepos || []).map(function(r){ return {owner:String(r.owner||""),repo:String(r.repo||""),branch:String(r.branch||"")}; });
    if("localMockIds" in policy) state.writePolicy.localMockIds = (policy.localMockIds || []).slice();
    if("testClassroomIds" in policy) state.writePolicy.testClassroomIds = (policy.testClassroomIds || []).slice();
    return getWritePolicy();
  }
  function isProductionTarget(owner, repo, branch){
    return String(owner||"").toLowerCase() === "dsdh-python" && String(repo||"").toLowerCase() === "isad" && String(branch||"") === "main";
  }
  function guardWriteTarget(target){
    if(!target || typeof target !== "object" || typeof target.kind !== "string") return {allowed:false, code:"MALFORMED"};
    var kind = target.kind;
    if(kind === "production") return {allowed:false, code:"DENIED_PRODUCTION"};
    if(kind === "self_test_repo"){
      if(typeof target.owner !== "string" || typeof target.repo !== "string" || typeof target.branch !== "string" || !target.owner || !target.repo || !target.branch) return {allowed:false, code:"MALFORMED"};
      if(isProductionTarget(target.owner,target.repo,target.branch)) return {allowed:false, code:"DENIED_PRODUCTION"};
      if(!/^isad-classflow-[A-Za-z0-9._-]+$/i.test(target.repo) || target.branch === "main") return {allowed:false, code:"DENIED_NOT_ALLOWLISTED"};
      var pair = state.writePolicy.selfTestRepos.find(function(r){
        return r.owner.toLowerCase() === target.owner.toLowerCase() && r.repo.toLowerCase() === target.repo.toLowerCase() && r.branch === target.branch;
      });
      if(!pair) return {allowed:false, code:"DENIED_NOT_ALLOWLISTED"};
      return {allowed:true, normalized:{kind:"self_test_repo",owner:pair.owner.toLowerCase(),repo:pair.repo.toLowerCase(),branch:pair.branch}, code:"ALLOWED"};
    }
    if(typeof target.id !== "string" || !target.id) return {allowed:false, code:"MALFORMED"};
    if(kind === "local_mock"){
      if(state.writePolicy.localMockIds.indexOf(target.id) < 0) return {allowed:false, code:"DENIED_NOT_ALLOWLISTED"};
      return {allowed:true, normalized:{kind:"local_mock",id:target.id}, code:"ALLOWED"};
    }
    if(kind === "test_classroom"){
      if(state.writePolicy.testClassroomIds.indexOf(target.id) < 0) return {allowed:false, code:"DENIED_NOT_ALLOWLISTED"};
      return {allowed:true, normalized:{kind:"test_classroom",id:target.id}, code:"ALLOWED"};
    }
    return {allowed:false, code:"MALFORMED"};
  }
  function mockedSpace(id){
    if(!state.mockRepo.spaces[id]) state.mockRepo.spaces[id] = {files:{}, commits:[]};
    return state.mockRepo.spaces[id];
  }
  function mockRepoRead(target, path){
    var f = mockedSpace(target.id).files[path];
    return Promise.resolve(f ? {sha:f.sha, text:f.text} : null);
  }
  function mockRepoPut(target, path, text, sha, message){
    var space = mockedSpace(target.id), cur = space.files[path];
    if(cur && cur.sha !== sha) return Promise.reject(archiveErr("CONFLICT", "本地 mock 版本冲突", 409));
    if(!cur && sha) return Promise.reject(archiveErr("CONFLICT", "本地 mock 版本冲突", 409));
    var entry = {text:text, sha:sha256Hex(text)};
    space.files[path] = entry;
    space.commits.push({path:path, message:message || "", at:new Date().toISOString()});
    return Promise.resolve({sha:entry.sha, html_url:"mock://" + target.id + "/" + path});
  }
  function encodeRepoPath(path){
    return String(path).split("/").map(encodeURIComponent).join("/");
  }
  function githubHeaders(token){
    return {"Authorization":"Bearer " + token, "Accept":"application/vnd.github+json",
      "X-GitHub-Api-Version":"2022-11-28", "Content-Type":"application/json"};
  }
  function base64Utf8ToText(b64){
    var bin = atob(String(b64 || "").replace(/\s/g, "")), bytes = new Uint8Array(bin.length), i;
    for(i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }
  function githubGetContents(target, token, path){
    var url = GH_API_BASE + "/repos/" + encodeURIComponent(target.owner) + "/" + encodeURIComponent(target.repo) +
      "/contents/" + encodeRepoPath(path) + "?ref=" + encodeURIComponent(target.branch);
    return fetch(url, {headers:githubHeaders(token)}).then(function(r){
      if(r.status === 200) return r.json().then(function(j){ return {sha:j.sha || null, text:base64Utf8ToText(j.content)}; });
      if(r.status === 404) return null;
      if(r.status === 401) throw archiveErr("AUTH_FAILED", "令牌无效或已过期", 401);
      if(r.status === 403) throw archiveErr("AUTH_FAILED", "没有访问权限或请求过于频繁", 403);
      throw archiveErr("NETWORK_FAILURE", "HTTP " + r.status, r.status);
    });
  }
  function githubPutContents(target, token, path, text, sha, message){
    var payload = {message:message || "ClassFlow: archive update", content:toBase64(text), branch:target.branch};
    if(sha) payload.sha = sha;
    var url = GH_API_BASE + "/repos/" + encodeURIComponent(target.owner) + "/" + encodeURIComponent(target.repo) + "/contents/" + encodeRepoPath(path);
    return fetch(url, {method:"PUT", headers:githubHeaders(token), body:JSON.stringify(payload)}).then(function(r){
      return r.json().catch(function(){ return {}; }).then(function(j){
        if(r.status >= 400){
          var msg = j && j.message ? j.message : ("HTTP " + r.status);
          if(r.status === 409) throw archiveErr("CONFLICT", msg, 409);
          if(r.status === 401 || r.status === 403) throw archiveErr("AUTH_FAILED", msg, r.status);
          throw archiveErr("NETWORK_FAILURE", msg, r.status);
        }
        return j;
      });
    });
  }
  function repoRead(target, token, path){
    if(target.kind === "local_mock") return mockRepoRead(target, path);
    if(target.kind === "self_test_repo") return githubGetContents(target, token, path);
    return Promise.reject(archiveErr("TARGET_DENIED", "该目标不允许读仓库文件", 0));
  }
  function repoPut(target, token, path, text, sha, message){
    if(target.kind === "local_mock") return mockRepoPut(target, path, text, sha, message);
    if(target.kind === "self_test_repo") return githubPutContents(target, token, path, text, sha, message);
    return Promise.reject(archiveErr("TARGET_DENIED", "该目标不允许写仓库文件", 0));
  }
  function pendingId(){
    var c = (typeof window !== "undefined" && window.crypto) || (typeof crypto !== "undefined" ? crypto : null);
    if(c && c.randomUUID) return c.randomUUID();
    return "pending-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  }

  /* API-14：本编排层的唯一入口。网络写前必须先过 API-15。 */
  async function writeArchiveSnapshot(input){
    input = input || {};
    var gate = guardWriteTarget(input.target);
    if(!gate.allowed) throw archiveErr("TARGET_DENIED", "目标被 API-15 拒绝：" + gate.code);
    if(gate.normalized.kind === "test_classroom") throw archiveErr("TARGET_DENIED", "test_classroom 仅用于云端测试，不是仓库写目标");
    var target = gate.normalized;
    var classroomId = input.classroomId, snapshotKey = input.snapshotKey;
    if(!validArchiveClassroomId(classroomId) || typeof snapshotKey !== "string" ||
       snapshotKey.indexOf("v1--" + classroomId + "--") !== 0) throw archiveErr("INVALID_SNAPSHOT", "classroomId/snapshotKey 不一致");
    var payload = input.payload;
    var texts = validateArchivePayload(payload, classroomId, snapshotKey);
    var digest = sha256Hex(canonicalStringify(payload));
    var token = typeof input.token === "string" ? input.token : "";
    if(target.kind === "self_test_repo" && !token) throw archiveErr("AUTH_FAILED", "写入自建测试仓库需要当次 PAT");
    var root = "data/classrooms/" + classroomId + "/";
    var indexPath = root + "archive-index.json";
    var snapRoot = root + "snapshots/" + snapshotKey + "/";
    var writtenPaths = [], retries = 0, attempts = 0, lastCode = "NETWORK_FAILURE";
    var expectedBase = input.baseSha == null ? null : input.baseSha;
    while(attempts < 3){
      attempts++;
      try {
        var current = await repoRead(target, token, indexPath);
        if(expectedBase !== null && (!current || current.sha !== expectedBase)){
          /* baseSha 已过期：按冲突处理，重取最新版本并在总尝试次数内合并。 */
          expectedBase = current ? current.sha : null;
          throw archiveErr("CONFLICT", "baseSha 已过期，重取最新版本后合并", 409);
        }
        expectedBase = current ? current.sha : null;
        var indexObj;
        if(current && current.text){
          try { indexObj = JSON.parse(current.text); } catch(e){ throw archiveErr("INVALID_SNAPSHOT", "archive-index.json 不可解析"); }
        } else {
          indexObj = {schemaVersion:"1.0", classroomId:classroomId, updatedAt:new Date().toISOString(), snapshots:[]};
        }
        if(!Array.isArray(indexObj.snapshots) || indexObj.classroomId !== classroomId) throw archiveErr("INVALID_SNAPSHOT", "archive-index.json 结构不符");
        var prior = indexObj.snapshots.find(function(s){ return s && s.snapshotKey === snapshotKey; });
        if(prior){
          if(prior.payloadDigest !== digest) throw archiveErr("INVALID_SNAPSHOT", "同 snapshotKey 不同 payloadDigest，拒绝覆盖");
          await clearPendingForSnapshot(classroomId, snapshotKey);
          return {status:"committed", retries:retries, writtenPaths:ARCHIVE_KINDS.map(function(kind){ return snapRoot + kind + ".json"; })};
        }
        var fileDigests = {};
        ARCHIVE_KINDS.forEach(function(kind){ fileDigests[kind+".json"] = sha256Hex(texts[kind+".json"]); });
        for(var fi = 0; fi < ARCHIVE_KINDS.length; fi++){
          var fileName = ARCHIVE_KINDS[fi] + ".json", path = snapRoot + fileName;
          var oldFile = await repoRead(target, token, path);
          if(oldFile){
            if(oldFile.text !== texts[fileName]) throw archiveErr("INVALID_SNAPSHOT", "同快照路径已有不同内容，拒绝覆盖");
            writtenPaths.push(path);
          } else {
            await repoPut(target, token, path, texts[fileName], null, "ClassFlow: archive " + snapshotKey + " " + fileName);
            writtenPaths.push(path);
          }
        }
        var latest = await repoRead(target, token, indexPath);
        var latestObj;
        if(latest && latest.text){
          try { latestObj = JSON.parse(latest.text); } catch(e2){ throw archiveErr("INVALID_SNAPSHOT", "archive-index.json 不可解析"); }
        } else { latestObj = {schemaVersion:"1.0", classroomId:classroomId, updatedAt:new Date().toISOString(), snapshots:[]}; }
        if(!Array.isArray(latestObj.snapshots)) throw archiveErr("INVALID_SNAPSHOT", "archive-index.json 结构不符");
        var again = latestObj.snapshots.find(function(s){ return s && s.snapshotKey === snapshotKey; });
        if(again){
          if(again.payloadDigest !== digest) throw archiveErr("INVALID_SNAPSHOT", "并发写入的同 key 内容不同");
          await clearPendingForSnapshot(classroomId, snapshotKey);
          return {status:"committed", retries:retries, writtenPaths:Array.from(new Set(writtenPaths))};
        }
        latestObj.schemaVersion = "1.0"; latestObj.classroomId = classroomId; latestObj.updatedAt = new Date().toISOString();
        latestObj.snapshots.push({snapshotKey:snapshotKey, payloadDigest:digest, fileDigests:fileDigests, generatedAt:payload.roster.generatedAt, committedAt:new Date().toISOString()});
        await repoPut(target, token, indexPath, JSON.stringify(latestObj,null,2) + "\n", latest ? latest.sha : null, "ClassFlow: archive index " + snapshotKey);
        await clearPendingForSnapshot(classroomId, snapshotKey);
        return {status:"committed", retries:retries, writtenPaths:Array.from(new Set(writtenPaths))};
      } catch(e){
        lastCode = e && e.code ? e.code : "NETWORK_FAILURE";
        if(lastCode === "INVALID_SNAPSHOT" || lastCode === "AUTH_FAILED" || lastCode === "TARGET_DENIED") throw e;
        if(e && e.status === 409 && attempts < 3){ retries++; continue; }
        if(e && e.status === 409) lastCode = "CONFLICT_EXHAUSTED";
        var pendingRec = {
          pendingId:pendingId(), classroomId:classroomId, snapshotKey:snapshotKey, payloadDigest:digest,
          payload:JSON.parse(JSON.stringify(payload)), baseShaAtFailure:input.baseSha == null ? null : input.baseSha,
          attempts:attempts, lastError:lastCode, status:"pending", createdAt:new Date().toISOString()
        };
        await savePendingArchive(pendingRec);
        return {status:"pending", retries:retries, writtenPaths:Array.from(new Set(writtenPaths)), pending:pendingRec};
      }
    }
    var exhausted = {
      pendingId:pendingId(), classroomId:classroomId, snapshotKey:snapshotKey, payloadDigest:digest,
      payload:JSON.parse(JSON.stringify(payload)), baseShaAtFailure:input.baseSha == null ? null : input.baseSha,
      attempts:attempts, lastError:"CONFLICT_EXHAUSTED", status:"pending", createdAt:new Date().toISOString()
    };
    await savePendingArchive(exhausted);
    return {status:"pending", retries:retries, writtenPaths:Array.from(new Set(writtenPaths)), pending:exhausted};
  }

  /* ---------------- 通用工具 ---------------- */
  function esc(v){
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function byId(id){ return document.getElementById(id); }
  function baseHref(){
    try { return decodeURIComponent(location.pathname).indexOf("html教材") > -1 ? "" : "../html教材/"; }
    catch(e){ return ""; }
  }
  function isHomepage(){
    return /index\.html$/.test(location.pathname) && decodeURIComponentSafe(location.pathname).indexOf("html教材") > -1;
  }
  function decodeURIComponentSafe(s){
    try { return decodeURIComponent(s); } catch(e){ return s; }
  }
  function toast(msg, type){
    var t = byId("cfToast");
    if(!t){
      t = document.createElement("div");
      t.id = "cfToast";
      t.className = "cf-toast";
      t.setAttribute("role", "status");
      t.setAttribute("aria-live", "polite");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = "cf-toast show" + (type ? " " + type : "");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function(){ t.className = "cf-toast"; }, 3200);
  }

  /* ---------------- 名单解析 ---------------- */
  function detectDelimiter(line){
    var s = String(line || "");
    var tabs = (s.match(/\t/g) || []).length;
    var commas = (s.match(/,/g) || []).length;
    var cn = (s.match(/，/g) || []).length;
    var semi = (s.match(/;/g) || []).length;
    var best = null, max = 0;
    if(tabs > max){ best = "\t"; max = tabs; }
    if(commas > max){ best = ","; max = commas; }
    if(cn > max){ best = "，"; max = cn; }
    if(semi > max){ best = ";"; max = semi; }
    return best;
  }
  function parseCsvLine(line){
    var out = [], cur = "", quoted = false;
    for(var i = 0; i < line.length; i++){
      var c = line.charAt(i);
      if(c === '"'){
        if(quoted && line.charAt(i + 1) === '"'){ cur += '"'; i++; }
        else quoted = !quoted;
      }else if(c === "," && !quoted){
        out.push(cur.trim()); cur = "";
      }else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function splitLine(line, delim){
    if(delim === null) return line.trim().split(/\s{2,}/).map(trim);
    if(delim === ",") return parseCsvLine(line);
    return line.split(delim).map(trim);
  }
  function pick(o, keys){
    for(var i = 0; i < keys.length; i++){
      var v = o[keys[i]];
      if(v !== undefined && v !== null && v !== "") return v;
    }
    return "";
  }
  function normalizeData(data){
    var arr = Array.isArray(data) ? data : ((data && (data.学生 || data.students || data.data)) || []);
    if(!Array.isArray(arr)) return [];
    return arr.map(function(o){
      return {
        序号: pick(o, ["序号", "no", "NO", "index", "order"]),
        学号: pick(o, ["学号", "studentId", "student_id", "sid", "id", "ID"]),
        姓名: pick(o, ["姓名", "name", "Name"]),
        专业: pick(o, ["专业", "major", "Major", "院系"]),
        状态: pick(o, ["状态", "status", "statusText"]),
        备注: pick(o, ["备注", "note", "remark"])
      };
    });
  }
  function rosterLineLabel(parsed, lineNo){
    return parsed && parsed.json ? "第 " + lineNo + " 条记录" : "第 " + lineNo + " 行";
  }
  /*
   * A1 纯函数：不读写 DOM/localStorage，可在 Node 直接测试。
   * 输入 parsed（含 rows 与原始行号）、列映射 mapping、可选已有学生数组；
   * 返回每条原始行的校验结果、规范化可导入行和成功/跳过汇总。
   */
  function analyzeRosterRows(parsed, mapping, existingStudents){
    parsed = parsed || {}; mapping = mapping || {}; existingStudents = existingStudents || [];
    var seen = {}, results = [];
    existingStudents.forEach(function(s){
      var id = trim(s && s.学号);
      if(/^[0-9]{8,12}$/.test(id)) seen[id] = {source:"existing"};
    });
    (parsed.rows || []).forEach(function(row, idx){
      row = Array.isArray(row) ? row : [];
      var lineNo = parsed.lineNumbers && parsed.lineNumbers[idx] ? parsed.lineNumbers[idx] : idx + 1;
      var read = function(key){ return mapping[key] === undefined ? "" : trim(row[mapping[key]]); };
      var sid = read("学号"), name = read("姓名"), majorRaw = read("专业");
      var rawStatus = read("状态"), remark = read("备注"), no = read("序号");
      var item = {index:idx, lineNo:lineNo, lineLabel:rosterLineLabel(parsed,lineNo), sid:sid, name:name,
        major:majorRaw, majorDefault:!majorRaw, rawStatus:rawStatus, remark:remark, no:no,
        status:"ok", reason:"", duplicate:false, duplicateHighlight:false,
        original:row.slice()};
      if(!sid){
        item.status = "skip"; item.reason = "学号缺失";
      } else if(!/^[0-9]{8,12}$/.test(sid)){
        item.status = "skip"; item.reason = "学号格式非法（须为 8–12 位数字）";
      } else if(seen[sid]){
        item.status = "skip"; item.reason = seen[sid].source === "existing" ? "与已有名单重复" : "重复学号";
        item.duplicate = true; item.duplicateHighlight = true; item.duplicateOf = seen[sid].lineNo || null;
      } else {
        seen[sid] = {source:"batch", lineNo:lineNo};
        item.major = majorRaw || "未填写";
      }
      results.push(item);
    });
    /* 同批首次合法出现也高亮，让教师看见重复的两侧；它仍是成功保留项。 */
    results.forEach(function(item){
      if(item.status === "ok" && item.sid){
        var repeated = results.some(function(other){ return other !== item && other.sid === item.sid && other.status === "skip" && other.duplicate; });
        if(repeated){ item.duplicateHighlight = true; item.duplicateFirst = true; }
      }
    });
    var accepted = results.filter(function(r){ return r.status === "ok"; });
    var skipped = results.filter(function(r){ return r.status !== "ok"; });
    return {rows:results, accepted:accepted, skipped:skipped,
      summary:{total:results.length, success:accepted.length, skipped:skipped.length}};
  }
  function parseRosterText(text){
    var t = String(text || "").trim();
    if(!t) return {header:[], rows:[], hasHeader:false};
    if(t.charAt(0) === "[" || t.charAt(0) === "{"){
      var data;
      try { data = JSON.parse(t); }
      catch(e){ throw new Error("JSON 解析失败：" + e.message); }
      var arr = normalizeData(data);
      if(!arr.length) throw new Error("JSON 中没有读到学生记录");
      var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
      var parsedJson = {
        header: keys,
        rows: arr.map(function(s){ return keys.map(function(k){ return s[k] || ""; }); }),
        hasHeader: true,
        json: true
      };
      parsedJson.sourceType = "json";
      parsedJson.lineNumbers = arr.map(function(_, i){ return i + 1; });
      parsedJson.autoMapping = guessMapping(parsedJson);
      parsedJson.analysis = analyzeRosterRows(parsedJson, parsedJson.autoMapping, []);
      return parsedJson;
    }
    var rawLines = t.split(/\r?\n/);
    var numbered = [];
    rawLines.forEach(function(l, i){ if(l.trim()) numbered.push({text:l, lineNo:i+1}); });
    var lines = numbered.map(function(l){ return l.text; });
    var delim = detectDelimiter(lines[0]);
    var matrix = lines.map(function(l){ return splitLine(l, delim); });
    var width = 0;
    matrix.forEach(function(r){ if(r.length > width) width = r.length; });
    if(width > 12) width = 12;
    matrix.forEach(function(r){ while(r.length < width) r.push(""); });
    var hasHeader = matrix[0].some(function(c){
      return /学号|姓名|专业|序号|student|name|major|^id$|^no\.?$/i.test(trim(c));
    });
    var header = hasHeader ? matrix[0].slice(0, width) : [];
    if(!hasHeader){ for(var i = 0; i < width; i++) header.push("第" + (i + 1) + "列"); }
    var rows = hasHeader ? matrix.slice(1) : matrix;
    var parsedText = {header:header, rows:rows, hasHeader:hasHeader, delimiter:delim,
      sourceType:"text", lineNumbers:(hasHeader ? numbered.slice(1) : numbered).map(function(l){ return l.lineNo; })};
    parsedText.autoMapping = guessMapping(parsedText);
    parsedText.analysis = analyzeRosterRows(parsedText, parsedText.autoMapping, []);
    return parsedText;
  }
  function guessMapping(parsed){
    var g = {};
    var patterns = {
      学号: /学号|student\s*id|^id$|^sno$|^no\./i,
      姓名: /姓名|名字|^name$/i,
      专业: /专业|major|院系/i,
      状态: /状态|考勤|status/i,
      备注: /备注|说明|note|remark/i,
      序号: /序号|^no\.?$|编号|index|序/i
    };
    ["学号", "姓名", "专业", "状态", "备注", "序号"].forEach(function(k){
      for(var i = 0; i < parsed.header.length; i++){
        if(g[k] === undefined && patterns[k].test(trim(parsed.header[i]))) g[k] = i;
      }
    });
    if(!parsed.hasHeader){
      if(parsed.header.length >= 4){ g.序号 = 0; g.学号 = 1; g.姓名 = 2; g.专业 = 3; }
      else if(parsed.header.length === 3){ g.学号 = 0; g.姓名 = 1; g.专业 = 2; }
      else if(parsed.header.length === 2){ g.学号 = 0; g.姓名 = 1; }
    }
    return g;
  }

  /* ---------------- 存取与 JSON ---------------- */
  function loadLocal(){
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      return data && Array.isArray(data.学生) ? data : null;
    } catch(e){ return null; }
  }
  function saveLocal(){
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state.roster));
      return true;
    } catch(e){
      toast("本机存储不可用，状态可能无法保留", "warn");
      return false;
    }
  }
  function hasRoster(){ return state.roster.学生.length > 0; }
  function rosterJson(){
    return JSON.stringify({
      课程: state.roster.课程 || "信息系统分析与设计",
      更新时间: state.roster.更新时间 || "",
      学生: state.roster.学生.map(function(s){
        return {
          序号: Number(s.序号) || 0,
          学号: String(s.学号 || ""),
          姓名: String(s.姓名 || ""),
          专业: String(s.专业 || ""),
          状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
          备注: String(s.备注 || "")
        };
      })
    }, null, 2);
  }
  function downloadJson(text){
    try {
      var blob = new Blob([text], {type:"application/json;charset=utf-8"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "选课名单.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch(e){ return false; }
  }
  /* ---- 导出到仓库：绑定目录后可一键写入 ---- */
  function openDb(){
    return new Promise(function(resolve, reject){
      if(typeof indexedDB === "undefined"){ reject(new Error("浏览器不支持目录记忆")); return; }
      var req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = function(){
        var db = req.result;
        if(!db.objectStoreNames.contains("settings")) db.createObjectStore("settings");
        if(!db.objectStoreNames.contains("pendingArchives")){
          var store = db.createObjectStore("pendingArchives", {keyPath:"pendingId"});
          store.createIndex("snapshotKey", "snapshotKey", {unique:true});
        }
      };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error || new Error("数据库打开失败")); };
    });
  }
  function savePendingArchive(record){
    if(!record || !record.pendingId || typeof indexedDB === "undefined") return Promise.resolve(false);
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction("pendingArchives", "readwrite");
        tx.objectStore("pendingArchives").put(record);
        tx.oncomplete = function(){ resolve(true); };
        tx.onerror = function(){ reject(tx.error); };
      });
    }).catch(function(){ return false; });
  }
  function clearPendingForSnapshot(classroomId, snapshotKey){
    if(typeof indexedDB === "undefined") return Promise.resolve(false);
    return openDb().then(function(db){
      return new Promise(function(resolve){
        var tx = db.transaction("pendingArchives", "readwrite");
        var store = tx.objectStore("pendingArchives");
        var req = store.index("snapshotKey").getAll(IDBKeyRange.only(snapshotKey));
        req.onsuccess = function(){
          (req.result || []).forEach(function(rec){ if(rec.classroomId === classroomId) store.delete(rec.pendingId); });
        };
        tx.oncomplete = function(){ resolve(true); };
        tx.onerror = function(){ resolve(false); };
      });
    }).catch(function(){ return false; });
  }
  function getRepoHandle(){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var req = db.transaction("settings", "readonly").objectStore("settings").get("repoDir");
        req.onsuccess = function(){ resolve(req.result || null); };
        req.onerror = function(){ reject(req.error); };
      });
    }).catch(function(){ return null; });
  }
  function setRepoHandle(handle){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put(handle, "repoDir");
        tx.oncomplete = function(){ resolve(true); };
        tx.onerror = function(){ reject(tx.error); };
      });
    }).catch(function(){ return false; });
  }
  function canWrite(handle){
    if(!handle || !handle.queryPermission) return Promise.resolve(false);
    return handle.queryPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function askWrite(handle){
    if(!handle || !handle.requestPermission) return Promise.resolve(false);
    return handle.requestPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function writeToDir(handle, text){
    return handle.getFileHandle(REPO_FILE, {create:true})
      .then(function(fh){ return fh.createWritable(); })
      .then(function(w){ return w.write(text).then(function(){ return w.close(); }); });
  }
  function updateRepoState(){
    var el = byId("cfRepoState");
    if(!el) return;
    if(!window.showDirectoryPicker){ el.textContent = "本地目录：当前浏览器不支持直接写入，可使用下载方式。"; return; }
    getRepoHandle().then(function(h){
      if(!h){ el.textContent = "本地目录：尚未绑定，点「写入本地目录」时选择 ISAD 仓库根目录。"; return; }
      canWrite(h).then(function(ok){
        el.textContent = ok ? "本地目录：已绑定，可一键写入 " + REPO_FILE + "。" : "本地目录：已绑定，写入时会请求重新授权。";
      });
    });
  }
  function saveToRepo(forcePick){
    var text = rosterJson();
    if(!hasRoster()){ openImport(); return; }
    if(!window.showDirectoryPicker){
      downloadJson(text);
      toast("当前浏览器不支持直接写入目录，已下载 " + REPO_FILE);
      return;
    }
    getRepoHandle().then(function(handle){
      if(forcePick || !handle) return null;
      return canWrite(handle).then(function(ok){
        if(ok) return handle;
        return askWrite(handle).then(function(ok2){ return ok2 ? handle : null; });
      });
    }).then(function(handle){
      if(handle) return handle;
      return window.showDirectoryPicker({id:"isad-repo", mode:"readwrite"}).then(function(picked){
        return setRepoHandle(picked).then(function(){ return picked; });
      });
    }).then(function(handle){
      if(!handle) return;
      return writeToDir(handle, text).then(function(){
        toast("已写入仓库目录：" + REPO_FILE);
        updateRepoState();
      });
    }).catch(function(e){
      if(e && e.name === "AbortError"){ toast("已取消导出", "warn"); return; }
      downloadJson(text);
      toast("直接写入失败，已改为下载 JSON", "warn");
    });
  }
  function loadXlsxLib(){
    if(window.XLSX) return Promise.resolve(window.XLSX);
    if(state.xlsxPromise) return state.xlsxPromise;
    state.xlsxPromise = new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = XLSX_LIB;
      s.onload = function(){ window.XLSX ? resolve(window.XLSX) : reject(new Error("解析库未就绪")); };
      s.onerror = function(){ state.xlsxPromise = null; reject(new Error("解析库加载失败")); };
      document.head.appendChild(s);
    });
    return state.xlsxPromise;
  }
  function loadFromRepo(silent){
    return fetch(ROSTER_URL + "?t=" + Date.now(), {cache:"no-store"})
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function(data){
        var arr = normalizeData(data);
        if(!arr.length) throw new Error("仓库名单为空");
        state.roster.学生 = arr.map(function(s, i){
          return {
            序号: s.序号 || (i + 1),
            学号: trim(s.学号),
            姓名: trim(s.姓名),
            专业: trim(s.专业),
            状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
            备注: trim(s.备注)
          };
        });
        state.roster.更新时间 = (data && data.更新时间) || new Date().toLocaleString("zh-CN");
        saveLocal();
        refreshRosterRows();
        if(!silent) toast("已从仓库载入 " + arr.length + " 人");
        return arr.length;
      })
      .catch(function(e){
        if(!silent) toast("读取仓库名单失败：" + e.message, "warn");
        throw e;
      });
  }

  /* ---------------- A5：五类课堂数据快照归档入口 ---------------- */
  function listPendingArchives(){
    if(typeof indexedDB === "undefined") return Promise.resolve([]);
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var req = db.transaction("pendingArchives","readonly").objectStore("pendingArchives").getAll();
        req.onsuccess = function(){ resolve(req.result || []); };
        req.onerror = function(){ reject(req.error); };
      });
    }).catch(function(){ return []; });
  }
  function retryPendingArchive(pendingIdValue, token){
    return listPendingArchives().then(function(list){
      var rec = list.find(function(x){ return x.pendingId === pendingIdValue; });
      if(!rec) throw archiveErr("NOT_FOUND", "未找到本地待同步快照");
      var target = selectedSelfTestTarget() || {kind:"local_mock", id:state.writePolicy.localMockIds[0] || "local-mock"};
      return writeArchiveSnapshot({target:target, token:token || "", classroomId:rec.classroomId, snapshotKey:rec.snapshotKey,
        baseSha:rec.baseShaAtFailure == null ? null : rec.baseShaAtFailure, payload:rec.payload});
    });
  }
  function collectArchiveCloudData(room){
    function collectDanmaku(after){
      return cloud().fetchDanmaku(after, 100).then(function(rows){
        rows = rows || [];
        if(!rows.length) return [];
        var max = after; rows.forEach(function(r){ max = Math.max(max, Number(r.id) || 0); });
        if(rows.length < 100) return rows;
        return collectDanmaku(max).then(function(rest){ return rows.concat(rest); });
      });
    }
    function collectQuestions(){
      var all = [], guard = 0;
      function next(after){
        guard++; if(guard > 100) return Promise.resolve(all);
        return cloud().fetchQuestions(after).then(function(rows){
          rows = rows || []; rows.forEach(function(r){ all.push(r); });
          if(rows.length < 100) return all;
          return next(Number(rows[rows.length-1].id) || after);
        });
      }
      return next(0);
    }
    return collectDanmaku(0).then(function(dm){
      return collectQuestions().then(function(qs){
        return Promise.all(qs.map(function(q){ return cloud().fetchAnswers(q.id).then(function(rows){ return {qid:q.id, rows:rows || []}; }); })).then(function(answerSets){
          var answers = [];
          answerSets.forEach(function(s){ s.rows.forEach(function(r){ if(parseInt(r.question_id,10) === parseInt(s.qid,10)) answers.push(r); }); });
          return {danmaku:dm, questions:qs, answers:answers};
        });
      });
    });
  }
  function archiveCurrentClassroom(options){
    options = options || {};
    if(state.archiveBusy) return Promise.reject(archiveErr("BUSY", "归档正在进行，请稍候"));
    var classroomId = trim(options.classroomId || (liveIdentity() && liveIdentity().room) || "ISAD");
    var target = options.target || selectedSelfTestTarget() || {kind:"local_mock", id:state.writePolicy.localMockIds[0] || "local-mock"};
    var gate = guardWriteTarget(target);
    if(!gate.allowed) return Promise.reject(archiveErr("TARGET_DENIED", "目标被 API-15 拒绝：" + gate.code));
    state.archiveBusy = true;
    var thenable;
    if(options.sourceData){
      thenable = Promise.resolve(options.sourceData);
    } else if(!cloud()){
      thenable = Promise.reject(archiveErr("NETWORK_FAILURE", "互动模块未加载，无法读取云端四类源数据"));
    } else {
      thenable = collectArchiveCloudData(classroomId).catch(function(err){
        if(target.kind === "local_mock") return {danmaku:[],questions:[],answers:[],warning:"云端不可用，本地 mock 以空互动集合验证流程"};
        throw err;
      });
    }
    return thenable.then(function(src){
      var snapshot = buildArchiveSnapshot({classroomId:classroomId, sessionSeq:options.sessionSeq == null ? 1 : options.sessionSeq,
        sessionDate:options.sessionDate, generatedAt:options.nowDate, nowDate:options.nowDate,
        roster:state.roster.学生.map(function(s){ return {学号:s.学号,姓名:s.姓名,专业:s.专业,状态:s.状态}; }),
        danmaku:src.danmaku, questions:src.questions, answers:src.answers});
      return writeArchiveSnapshot({target:target, token:options.token || "", classroomId:classroomId, snapshotKey:snapshot.snapshotKey,
        baseSha:null, payload:snapshot.payload}).then(function(res){
          state.archiveBusy = false; res.snapshotKey = snapshot.snapshotKey; res.snapshot = snapshot;
          if(res.status === "pending" && res.pending) return savePendingArchive(res.pending).then(function(ok){ res.pendingSaved = ok; return res; });
          return res;
        });
    }).catch(function(err){ state.archiveBusy = false; throw err; });
  }
  function openArchivePanel(){
    if(!hasCloud()){ toast("互动模块未加载", "warn"); return; }
    var target = selectedSelfTestTarget() || {kind:"local_mock", id:state.writePolicy.localMockIds[0] || "local-mock"};
    var isSelf = target.kind === "self_test_repo";
    var body =
      '<p class="cf-sub">将当前课堂的名单、考勤、弹幕、题目、答卷统计封存为五类 UTF-8 JSON；公开仓只写脱敏/聚合快照。</p>' +
      '<p class="cf-sub"><b>本次目标：</b>' + (isSelf ? "自建测试仓 " + esc(target.owner + "/" + target.repo + "@" + target.branch) : "本地 mock（内存，仅流程演示，未验收）") + '</p>' +
      '<label class="cf-field"><span>同日课堂序号 sessionSeq（1–99）</span><input id="cfArchiveSeq" type="number" min="1" max="99" value="1"></label>' +
      (isSelf ? '<label class="cf-field"><span>本次 PAT（仅内存；不写入快照/pending）</span><input id="cfArchiveToken" type="password" autocomplete="off" value="' + esc(getToken()) + '"></label>' : '') +
      '<div id="cfArchiveStatus" class="cf-sub" role="status">等待触发。每次课堂结束显式封存一次；409/网络失败重试沿用同 snapshotKey。</div>';
    var foot = '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="archiveRun">生成并归档快照</button>';
    openModal("归档入仓 · 五类过程数据", body, foot);
  }
  function runArchiveFromPanel(){
    var seqEl = byId("cfArchiveSeq"), status = byId("cfArchiveStatus");
    var seq = parseInt(seqEl && seqEl.value, 10);
    if(!Number.isInteger(seq) || seq < 1 || seq > 99){ if(status) status.textContent = "sessionSeq 须为 1–99。"; return; }
    var target = selectedSelfTestTarget() || {kind:"local_mock", id:state.writePolicy.localMockIds[0] || "local-mock"};
    var tokenInput = byId("cfArchiveToken"); var token = tokenInput ? tokenInput.value : "";
    if(status) status.textContent = "正在收集五类数据并计算脱敏快照…";
    archiveCurrentClassroom({classroomId:(liveIdentity() && liveIdentity().room) || cloud().config.defaultRoom, target:target, token:token, sessionSeq:seq})
      .then(function(res){
        if(res.status === "committed"){
          if(status) status.innerHTML = "✓ 已提交（" + (target.kind === "local_mock" ? "本地 mock，未验收" : "自建测试仓库") + "）：" + esc(res.snapshotKey) + "；写入 " + res.writtenPaths.length + " 个文件；retries=" + res.retries;
        } else {
          if(status) status.textContent = "⚠ 归档未完成，已保留本地 pending 待同步（未假成功）。原因：" + ((res.pending && res.pending.lastError) || "未知") + "；snapshotKey=" + res.snapshotKey;
        }
        toast(res.status === "committed" ? "归档快照已提交" : "归档待同步，已保留 pending", res.status === "committed" ? "" : "warn");
      }).catch(function(err){
        if(status) status.textContent = "归档失败：" + (err.message || err.code || "未知错误");
        toast("归档失败：" + (err.message || "未知错误"), "warn");
      });
  }

  /* ---------------- 上传到自建测试仓库（GitHub Contents API） ---------------- */
  function toBase64(str){
    if(typeof TextEncoder !== "undefined"){
      var bytes = new TextEncoder().encode(str), bin = "";
      for(var i = 0; i < bytes.length; i += 0x8000){
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }
    return btoa(unescape(encodeURIComponent(str)));
  }
  function ghHeaders(token){
    return {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }
  function ghPath(){ return encodeURIComponent(REPO_FILE); }
  function selectedSelfTestTarget(){
    var r = state.writePolicy.selfTestRepos[0];
    return r ? {kind:"self_test_repo", owner:r.owner, repo:r.repo, branch:r.branch} : null;
  }
  function getOnlineSha(token){
    var raw = selectedSelfTestTarget();
    var gate = guardWriteTarget(raw);
    if(!gate.allowed) return Promise.reject(archiveErr("TARGET_DENIED", "当前没有白名单自建测试仓库：" + gate.code));
    if(!token) return Promise.reject(archiveErr("AUTH_FAILED", "请输入 GitHub 令牌"));
    return githubGetContents(gate.normalized, token, REPO_FILE).then(function(x){ return x ? x.sha : null; });
  }
  function putOnline(token, text, sha){
    var raw = selectedSelfTestTarget();
    var gate = guardWriteTarget(raw);
    if(!gate.allowed) return Promise.reject(archiveErr("TARGET_DENIED", "当前没有白名单自建测试仓库：" + gate.code));
    if(!token) return Promise.reject(archiveErr("AUTH_FAILED", "请输入 GitHub 令牌"));
    return githubPutContents(gate.normalized, token, REPO_FILE, text, sha, "ClassFlow: 更新选课名单");
  }
  function getToken(){
    if(state.githubToken) return state.githubToken;
    try { return sessionStorage.getItem(GH_TOKEN_KEY) || ""; } catch(e){ return ""; }
  }
  function openUploadModal(){
    var token = getToken();
    var target = selectedSelfTestTarget() || {owner:"", repo:"", branch:"test-archive"};
    var body =
      '<p class="cf-sub"><b>仅自建测试仓库可写。</b>硬黑名单 <code>DSDH-Python/ISAD@main</code> 永远拒绝；本页只登记当前会话白名单，不写生产。</p>' +
      '<label class="cf-field"><span>自建仓库 owner</span><input id="cfRepoOwner" type="text" autocomplete="off" value="' + esc(target.owner) + '"></label>' +
      '<label class="cf-field"><span>仓库名（须形如 isad-classflow-学号）</span><input id="cfRepoName" type="text" autocomplete="off" value="' + esc(target.repo) + '"></label>' +
      '<label class="cf-field"><span>测试分支（不得为 main）</span><input id="cfRepoBranch" type="text" autocomplete="off" value="' + esc(target.branch) + '"></label>' +
      '<label class="cf-field"><span>GitHub Personal Access Token</span>' +
        '<input type="password" id="cfToken" autocomplete="off" spellcheck="false" placeholder="ghp_… 或 github_pat_…" value="' + esc(token) + '">' +
      '</label>' +
      '<label class="cf-check"><input type="checkbox" id="cfRememberToken"' + (token ? " checked" : "") + '> 本次会话记住令牌（只存于浏览器会话，不写入本地文件）</label>' +
      '<p class="cf-sub">令牌需对该仓库有 Contents 写权限：经典 token 勾选 <code>repo</code>；fine-grained token 授予该仓库 <code>Contents: write</code>。' +
        '<a href="https://github.com/settings/tokens/new?scopes=repo&description=ISAD%20ClassFlow" target="_blank" rel="noopener noreferrer">创建令牌 →</a></p>' +
      '<p class="cf-sub" id="cfUploadStatus">令牌只用于调用 GitHub API，不写入文件/仓库/pending/日志；目标先由 API-15 本地校验。</p>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="allowTarget">登记会话白名单</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="doUpload">上传并提交</button>';
    openModal("上传到自建测试仓库", body, foot);
  }
  function registerWriteTargetFromForm(){
    var status = byId("cfUploadStatus");
    var owner = trim(byId("cfRepoOwner") && byId("cfRepoOwner").value);
    var repo = trim(byId("cfRepoName") && byId("cfRepoName").value);
    var branch = trim(byId("cfRepoBranch") && byId("cfRepoBranch").value);
    if(!owner || !repo || !branch){ if(status) status.textContent = "请填写 owner、仓库名、测试分支。"; return false; }
    if(isProductionTarget(owner,repo,branch)){ if(status) status.textContent = "拒绝：DSDH-Python/ISAD@main 属于生产目标，不能登记。"; return false; }
    if(!/^isad-classflow-[A-Za-z0-9._-]+$/i.test(repo) || branch === "main"){
      if(status) status.textContent = "拒绝：仅可登记自建测试仓 isad-classflow-<学号> 的非 main 测试分支。"; return false;
    }
    configureWritePolicy({selfTestRepos:[{owner:owner,repo:repo,branch:branch}]});
    if(status) status.textContent = "本次会话白名单已登记：" + owner + "/" + repo + "@" + branch + "（仅本地校验，未验证真实写权限）。";
    return true;
  }
  function performUpload(){
    var input = byId("cfToken");
    var token = input ? input.value.trim() : "";
    if(!token){ toast("请输入 GitHub 令牌", "warn"); return; }
    var rawTarget = selectedSelfTestTarget();
    var gate = guardWriteTarget(rawTarget);
    var status = byId("cfUploadStatus");
    if(!gate.allowed){
      var deny = "目标被 API-15 拒绝：" + gate.code;
      if(status) status.textContent = deny;
      toast(deny, "warn"); return;
    }
    state.githubToken = token;
    try {
      if(byId("cfRememberToken").checked) sessionStorage.setItem(GH_TOKEN_KEY, token);
      else sessionStorage.removeItem(GH_TOKEN_KEY);
    } catch(e){}
    status.textContent = "正在检查线上文件…";
    var text = rosterJson();
    getOnlineSha(token).then(function(sha){
      status.textContent = "正在提交到 GitHub…";
      return putOnline(token, text, sha);
    }).then(function(res){
      var url = res && res.html_url ? res.html_url : "";
      status.innerHTML = '✓ 已上传到自建测试仓库' + (url ? ' · <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">查看线上文件 →</a>' : "");
      status.className = "cf-sub cf-ok-inline";
      toast("已上传到自建测试仓库");
    }).catch(function(e){
      var msg = (e && e.message) || "未知错误";
      if(msg.indexOf("fetch") > -1 || msg.indexOf("Failed") > -1) msg = "网络请求失败，请检查网络后重试";
      status.textContent = "上传失败：" + msg;
      status.className = "cf-sub";
      toast("上传失败：" + msg, "warn");
    });
  }

  /* ---------------- 悬浮条 ---------------- */
  function initDock(){
    if(byId("cfDock")) return;
    var dock = document.createElement("aside");
    dock.id = "cfDock";
    dock.className = "cf-dock";
    dock.setAttribute("aria-label", "ClassFlow 课堂工具");
    dock.innerHTML =
      '<div class="cf-tools" id="cfTools" hidden>' +
        '<button type="button" class="cf-tool" data-cf="roster"><span class="cf-ico">名</span><span>名单</span></button>' +
        '<button type="button" class="cf-tool" data-cf="live"><span class="cf-ico">互</span><span>互动</span></button>' +
        '<button type="button" class="cf-tool" data-cf="danmaku" aria-pressed="false"><span class="cf-ico">弹</span><span>弹幕</span></button>' +
        '<button type="button" class="cf-tool" data-cf="practice"><span class="cf-ico">练</span><span>练习</span></button>' +
        '<button type="button" class="cf-tool" data-cf="archive" title="归档五类过程数据（仅自建测试仓/本地 mock）"><span class="cf-ico">档</span><span>归档</span></button>' +
        '<button type="button" class="cf-tool" data-cf="export" title="上传到自建测试仓库（GitHub）"><span class="cf-ico">云</span><span>上传</span></button>' +
      '</div>' +
      '<button type="button" class="cf-toggle" id="cfToggle" aria-expanded="false" aria-controls="cfTools" aria-label="展开 ClassFlow 课堂工具">' +
        '<span class="cf-mark">CF</span><span class="cf-name">ClassFlow</span><span class="cf-arrow" aria-hidden="true">›</span>' +
      '</button>';
    document.body.appendChild(dock);

    byId("cfToggle").addEventListener("click", function(){
      var tools = byId("cfTools");
      var open = tools.hidden;
      tools.hidden = !open;
      dock.classList.toggle("open", open);
      this.setAttribute("aria-expanded", String(open));
      this.setAttribute("aria-label", (open ? "收起" : "展开") + " ClassFlow 课堂工具");
      if(open && !hasRoster() && isHomepage()){
        var prompted = false;
        try { prompted = sessionStorage.getItem(SESSION_KEY) === "1"; } catch(e){}
        if(!prompted){
          try { sessionStorage.setItem(SESSION_KEY, "1"); } catch(e){}
          openImport();
        }
      }
    });

    dock.addEventListener("click", function(e){
      var btn = e.target.closest ? e.target.closest(".cf-tool") : null;
      if(!btn) return;
      var action = btn.getAttribute("data-cf");
      if(action === "roster"){ hasRoster() ? openRoster() : openImport(); }
      else if(action === "live") openLiveEntry();
      else if(action === "danmaku") toggleDanmaku(btn);
      else if(action === "practice") openPractice();
      else if(action === "archive") openArchivePanel();
      else if(action === "export") openUploadModal();
    });
  }

  /* ---------------- 弹窗 ---------------- */
  function ensureModal(){
    if(state.modal) return state.modal;
    var m = document.createElement("div");
    m.className = "cf-modal";
    m.id = "cfModal";
    m.hidden = true;
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "cfModalTitle");
    m.innerHTML =
      '<div class="cf-modal-card">' +
        '<header class="cf-modal-head"><h3 class="cf-modal-title" id="cfModalTitle"></h3>' +
        '<button type="button" class="cf-modal-close" data-cf-modal="close" aria-label="关闭弹窗">×</button></header>' +
        '<div class="cf-modal-body"></div><footer class="cf-modal-foot"></footer>' +
      '</div>';
    document.body.appendChild(m);
    state.modal = m;
    m.addEventListener("click", function(e){
      if(e.target === m) closeModal();
    });
    m.querySelector(".cf-modal-close").addEventListener("click", closeModal);
    document.addEventListener("keydown", function(e){
      if(!state.modal || state.modal.hidden) return;
      if(e.key === "Escape"){ closeModal(); return; }
      if(e.key !== "Tab") return;
      var f = state.modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]');
      if(!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
    });
    return m;
  }
  function wireFoot(){
    var foot = state.modal.querySelector(".cf-modal-foot");
    function handle(e){
      var b = e.target.closest ? e.target.closest("[data-cf-modal]") : null;
      if(!b) return;
      var a = b.getAttribute("data-cf-modal");
      if(a === "close") closeModal();
      else if(a === "liveEnter") enterLive();
      else if(a === "liveSwitch"){ cloud().clearIdentity(); state.live.studentId=""; stopLiveSync(); closeModal(); openLiveEntry(); }
      else if(a === "livePublish"){
        var stem = byId("cfQStem"), opts = byId("cfQOpts"), ans = byId("cfQAnswer");
        if(!stem || !stem.value.trim()){ toast("请输入题干", "warn"); return; }
        var list = opts.value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
        if(list.length < 2){ toast("至少填写两个选项", "warn"); return; }
        cloud().publishQuestion({stem:stem.value, options:list, answer_index:ans.value}).then(function(){
          toast("题目已发布给学生端"); stem.value = ""; opts.value = ""; refreshTeacherList();
        }).catch(function(err){ toast(err.message, "warn"); });
      }
      else if(a === "liveSend") sendLive();
      else if(a === "liveBack") openTeacherPanel(liveIdentity());
      else if(a === "save") openUploadModal();
      else if(a === "allowTarget") registerWriteTargetFromForm();
      else if(a === "archiveRun") runArchiveFromPanel();
      else if(a === "doUpload") performUpload();
      else if(a === "localSave") saveToRepo();
      else if(a === "download"){ downloadJson(rosterJson()); toast("已下载 选课名单.json"); }
      else if(a === "roster") openRoster();
      else if(a === "import") openImport();
      else if(a === "reload") loadFromRepo(false).catch(function(){});
      else if(a === "rebind") saveToRepo(true);  /* 本地目录备用路径 */
      else if(a === "send"){
        var input = byId("cfDanmakuText");
        if(input && input.value.trim()){ shoot(input.value.trim()); input.value = ""; input.focus(); }
        else toast("请输入弹幕内容", "warn");
      }
      else if(a === "stop"){
        var dockBtn = document.querySelector('#cfDock [data-cf="danmaku"]');
        closeModal();
        toggleDanmaku(dockBtn);
      }
      else if(a === "clear"){
        if(confirm("确定清空本机名单吗？仓库中的 JSON 文件不会被删除。")){
          state.roster.学生 = [];
          state.roster.更新时间 = "";
          saveLocal();
          closeModal();
          toast("名单已清空");
        }
      }
    }
    foot.onclick = handle;
    var mb = state.modal.querySelector(".cf-modal-body");
    if(mb) mb.addEventListener("click", handle);
  }
  function openModal(title, bodyHtml, footHtml){
    var m = ensureModal();
    state.lastFocus = document.activeElement;
    m.querySelector(".cf-modal-title").textContent = title;
    var oldBody = m.querySelector(".cf-modal-body");
    var freshBody = oldBody.cloneNode(false);
    oldBody.parentNode.replaceChild(freshBody, oldBody);
    freshBody.innerHTML = bodyHtml;
    m.querySelector(".cf-modal-foot").innerHTML = footHtml || "";
    m.hidden = false;
    document.body.classList.add("cf-lock");
    wireFoot();
    var f = m.querySelector(".cf-modal-body button, .cf-modal-body input, .cf-modal-body textarea, .cf-modal-body select");
    if(f) f.focus();
    return m;
  }
  function closeModal(){
    if(!state.modal || state.modal.hidden) return;
    state.modal.hidden = true;
    document.body.classList.remove("cf-lock");
    if(state.lastFocus && typeof state.lastFocus.focus === "function") state.lastFocus.focus();
    state.lastFocus = null;
  }

  /* ---------------- 导入名单 ---------------- */
  function openImport(){
    var body =
      '<p class="cf-sub">支持 Excel 复制粘贴（制表符分隔）、<b>.xls / .xlsx</b> 工作簿、CSV / TSV / TXT / JSON 文件；首行可以是表头。导入后生成 <code>选课名单.json</code>。</p>' +
      '<label class="cf-field"><span>粘贴名单</span><textarea id="cfInput" rows="8" spellcheck="false" placeholder="序号,学号,姓名,专业&#10;1,2503408001,张三,信息资源管理&#10;2,2503408002,李四,图书馆学"></textarea></label>' +
      '<label class="cf-field"><span>或选择文件（.xls / .xlsx / .csv / .tsv / .txt / .json）</span><input type="file" id="cfFile" accept=".xls,.xlsx,.csv,.tsv,.txt,.json,text/csv,application/json,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>' +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<div id="cfPreview" class="cf-preview" hidden></div>';
    var foot =
      '<label class="cf-check"><input type="radio" name="cfMode" value="replace" checked> 替换现有名单</label>' +
      '<label class="cf-check"><input type="radio" name="cfMode" value="append"' + (hasRoster() ? "" : " disabled") + '> 追加到现有名单</label>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" id="cfParse">解析并预览</button>';
    var m = openModal("导入选课名单", body, foot);
    updateRepoState();
    Array.prototype.forEach.call(m.querySelectorAll('input[name="cfMode"]'), function(radio){
      radio.addEventListener("change", function(){
        var box = byId("cfPreview");
        if(box && box.__parsed) renderPreview(box.__parsed);
      });
    });

    byId("cfFile").addEventListener("change", function(e){
      var file = e.target.files && e.target.files[0];
      if(!file) return;
      var name = file.name.toLowerCase();
      var reader = new FileReader();
      if(/\.(xls|xlsx)$/.test(name)){
        reader.onload = function(){
          loadXlsxLib().then(function(XLSX){
            var wb = XLSX.read(new Uint8Array(reader.result), {type:"array"});
            var sheet = wb.SheetNames[0];
            if(!sheet) throw new Error("工作簿中没有工作表");
            var csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheet], {blankrows:false});
            byId("cfInput").value = csv;
            toast("已读取工作表“" + sheet + "”，请点击“解析并预览”");
          }).catch(function(err){
            toast("Excel 读取失败：" + err.message + "；可另存为 CSV 后导入", "warn");
          });
        };
        reader.onerror = function(){ toast("文件读取失败", "warn"); };
        reader.readAsArrayBuffer(file);
        return;
      }
      reader.onload = function(){ byId("cfInput").value = String(reader.result || ""); toast("文件已读入，请点击“解析并预览”"); };
      reader.onerror = function(){ toast("文件读取失败", "warn"); };
      reader.readAsText(file, "UTF-8");
    });
    byId("cfParse").addEventListener("click", function(){
      var text = byId("cfInput").value;
      if(!text.trim()){ toast("请先粘贴名单或选择文件", "warn"); return; }
      var parsed;
      try { parsed = parseRosterText(text); }
      catch(err){ toast(err.message, "warn"); return; }
      if(!parsed.rows.length){ toast("没有读到数据行", "warn"); return; }
      renderPreview(parsed);
    });
  }
  function renderPreview(parsed){
    var box = byId("cfPreview");
    if(!box) return;
    var guess = parsed.previewMapping || guessMapping(parsed);
    var modeEl = document.querySelector('input[name="cfMode"]:checked');
    var mode = modeEl ? modeEl.value : "replace";
    var existing = mode === "append" ? state.roster.学生 : [];
    var analysis = analyzeRosterRows(parsed, guess, existing);
    parsed.previewMapping = guess;
    parsed.lastAnalysis = analysis;
    box.__parsed = parsed;
    var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
    var selects = parsed.header.map(function(h, i){
      return '<select data-col="' + i + '" aria-label="第' + (i + 1) + '列映射">' +
        '<option value="">不使用</option>' +
        keys.map(function(k){ return '<option value="' + k + '"' + (guess[k] === i ? " selected" : "") + '>' + k + "</option>"; }).join("") +
        "</select>";
    }).join("");
    var head = "<tr><th>原始位置</th>" + selects + "<th>校验结果</th></tr>" +
      "<tr><th>原行</th>" + parsed.header.map(function(h){ return "<th>" + esc(h) + "</th>"; }).join("") + "<th>处理</th></tr>";
    var body = analysis.rows.map(function(item){
      var row = item.original;
      var style = "";
      if(item.status !== "ok") style = item.duplicate ? ' style="background:#fffbe6"' : ' style="background:#fff1f0"';
      else if(item.duplicateHighlight) style = ' style="background:#fffbe6"';
      var cells = row.map(function(c, ci){
        var text = c;
        if(guess.专业 === ci && !String(c).trim()) text = "未填写（缺省）";
        return "<td>" + esc(text) + "</td>";
      }).join("");
      var verdict = item.status === "ok" ? (item.duplicateFirst ? "保留；同批存在重复" : "成功") :
        "跳过：" + item.reason;
      return "<tr class=\"" + (item.status === "ok" ? (item.duplicateFirst ? "cf-row-duplicate" : "cf-row-ok") : (item.duplicate ? "cf-row-duplicate" : "cf-row-error")) + "\"" + style + ">" +
        "<td>" + esc(item.lineLabel) + "</td>" + cells + "<td>" + esc(verdict) + "</td></tr>";
    }).join("");
    var skippedText = analysis.skipped.length ? analysis.skipped.map(function(s){
      return esc(s.lineLabel) + "：" + esc(s.reason);
    }).join("；") : "无";
    box.innerHTML =
      '<div class="cf-preview-head">参与判定 K=' + analysis.summary.total + ' 行 · 按当前映射预计：成功 N=' + analysis.summary.success +
        " 行 / 跳过 M=" + analysis.summary.skipped + " 行</div>" +
      '<div class="cf-sub">异常定位：' + skippedText + "。请在下拉框确认列映射；空专业是缺省而非学号错误。</div>" +
      '<div class="cf-table-scroll"><table class="cf-table cf-preview-table"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div>" +
      '<button type="button" class="cf-btn" id="cfConfirm">确认导入</button>';
    box.hidden = false;
    Array.prototype.forEach.call(box.querySelectorAll("select[data-col]"), function(sel){
      sel.addEventListener("change", function(){
        var changed = {};
        Array.prototype.forEach.call(box.querySelectorAll("select[data-col]"), function(x){
          if(x.value) changed[x.value] = parseInt(x.getAttribute("data-col"), 10);
        });
        parsed.previewMapping = changed;
        renderPreview(parsed);
      });
    });
    byId("cfConfirm").addEventListener("click", function(){ confirmImport(parsed); });
    box.scrollIntoView({behavior:"smooth", block:"nearest"});
  }
  function confirmImport(parsed){
    var mapping = {};
    var sels = byId("cfPreview").querySelectorAll("select[data-col]");
    Array.prototype.forEach.call(sels, function(s){
      if(s.value) mapping[s.value] = parseInt(s.getAttribute("data-col"), 10);
    });
    if(mapping.学号 === undefined){
      toast("请指定“学号”列；公平作答必须使用学号", "warn"); return;
    }
    var mode = "replace";
    var checked = document.querySelector('input[name="cfMode"]:checked');
    if(checked) mode = checked.value;
    if(mode === "append" && !hasRoster()) mode = "replace";

    var list = mode === "append" ? state.roster.学生.slice() : [];
    var analysis = analyzeRosterRows(parsed, mapping, list);
    parsed.lastAnalysis = analysis;
    analysis.accepted.forEach(function(item){
      list.push({
        序号: item.no || (list.length + 1),
        学号: item.sid,
        姓名: item.name || "（未填）",
        专业: item.major || "未填写",
        状态: STATUS.indexOf(item.rawStatus) > -1 ? item.rawStatus : "正常",
        备注: item.remark
      });
    });
    if(!analysis.accepted.length){
      toast("成功 0 行 / 跳过 " + analysis.summary.skipped + " 行：没有可导入的有效学号", "warn"); return;
    }
    list.forEach(function(s, i){ s.序号 = i + 1; });
    state.roster.学生 = list;
    state.roster.更新时间 = new Date().toLocaleString("zh-CN");
    saveLocal();
    var json = rosterJson();
    downloadJson(json);
    showImportSuccess(analysis.summary, json, analysis);
  }
  function showImportSuccess(summary, json, analysis){
    var m = state.modal;
    m.querySelector(".cf-modal-title").textContent = "导入完成";
    var skipped = (analysis && analysis.skipped) || [];
    var skipHtml = skipped.length ? '<div class="cf-table-scroll"><table class="cf-table"><thead><tr><th>原始位置</th><th>原因</th><th>学号</th></tr></thead><tbody>' +
        skipped.map(function(s){ return "<tr><td>" + esc(s.lineLabel) + "</td><td>" + esc(s.reason) + "</td><td>" + esc(s.sid || "（空）") + "</td></tr>"; }).join("") +
        "</tbody></table></div>" : '<p class="cf-sub">没有被跳过的数据行。</p>';
    m.querySelector(".cf-modal-body").innerHTML =
      '<div class="cf-ok"><b>✓ 成功 ' + summary.success + " 行 / 跳过 " + summary.skipped + " 行</b>" +
      "<p>参与判定 K=" + summary.total + "；空专业已统一为「未填写」。已生成 <code>选课名单.json</code> 并自动下载了一份。</p>" +
      "<p><b>跳过清单（原始行号与原因）</b></p>" + skipHtml +
      '<p class="cf-sub">点击下方上传按钮只会写入已登记的自建测试仓库；生产目标被白名单硬拒绝。也可写入本地目录或下载后手动提交。</p></div>' +
      '<pre class="cf-json-preview">' + esc(json.slice(0, 1200)) + (json.length > 1200 ? "\n…" : "") + "</pre>";
    m.querySelector(".cf-modal-foot").innerHTML =
      '<button type="button" class="cf-btn" data-cf-modal="save">上传到自建测试仓</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">重新下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="roster">查看全班名单</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    wireFoot();
  }

  /* ---------------- 全班名单与考勤状态 ---------------- */
  function statsHtml(){
    var c = {全部:state.roster.学生.length};
    STATUS.forEach(function(s){ c[s] = 0; });
    state.roster.学生.forEach(function(s){
      var k = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      c[k]++;
    });
    var keys = ["全部"].concat(STATUS);
    return '<div class="cf-stats">' + keys.map(function(k){
      return '<span class="cf-stat">' + k + " <b>" + c[k] + "</b></span>";
    }).join("") + "</div>";
  }
  function rowsHtml(){
    var kw = state.rosterView.keyword.toLowerCase();
    var filter = state.rosterView.filter;
    var rows = [];
    state.roster.学生.forEach(function(s, i){
      if(filter !== "全部" && (STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常") !== filter) return;
      var hay = [s.序号, s.学号, s.姓名, s.专业, s.备注].join(" ").toLowerCase();
      if(kw && hay.indexOf(kw) < 0) return;
      rows.push({i:i, s:s});
    });
    if(!rows.length) return '<tr><td colspan="6" class="cf-empty">没有符合条件的学生</td></tr>';
    return rows.map(function(r){
      var s = r.s, st = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      return "<tr>" +
        "<td>" + esc(s.序号) + "</td>" +
        "<td>" + esc(s.学号) + "</td>" +
        "<td><b>" + esc(s.姓名) + "</b></td>" +
        "<td>" + esc(s.专业) + "</td>" +
        '<td><select class="cf-status cf-s-' + STATUS_CODE[st] + '" data-status="' + r.i + '" aria-label="' + esc(s.姓名) + '的考勤状态">' +
          STATUS.map(function(k){ return '<option value="' + k + '"' + (k === st ? " selected" : "") + ">" + k + "</option>"; }).join("") +
        "</select></td>" +
        '<td><input class="cf-remark" data-remark="' + r.i + '" value="' + esc(s.备注) + '" placeholder="备注" aria-label="' + esc(s.姓名) + '的备注"></td>' +
      "</tr>";
    }).join("");
  }
  function refreshRosterRows(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var body = m.querySelector(".cf-modal-body");
    var tbody = byId("cfRosterRows");
    if(!body || !tbody) return;
    tbody.innerHTML = rowsHtml();
    var stats = byId("cfStats");
    if(stats) stats.innerHTML = statsHtml();
    Array.prototype.forEach.call(body.querySelectorAll(".cf-chip"), function(chip){
      chip.classList.toggle("on", chip.getAttribute("data-filter") === state.rosterView.filter);
    });
  }
  function openRoster(){
    state.rosterView = {filter:"全部", keyword:""};
    var body =
      '<div id="cfStats">' + statsHtml() + "</div>" +
      '<div class="cf-toolbar"><input id="cfSearch" class="cf-search" type="search" placeholder="搜索学号 / 姓名 / 专业" aria-label="搜索名单">' +
      '<div class="cf-chips">' + ["全部"].concat(STATUS).map(function(k){
        return '<button type="button" class="cf-chip' + (k === "全部" ? " on" : "") + '" data-filter="' + k + '">' + k + "</button>";
      }).join("") + "</div></div>" +
      '<div class="cf-table-scroll"><table class="cf-table"><thead><tr>' +
        "<th>序号</th><th>学号</th><th>姓名</th><th>专业</th><th>状态</th><th>备注</th>" +
      "</tr></thead><tbody id=\"cfRosterRows\">" + rowsHtml() + "</tbody></table></div>" +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<p class="cf-sub">状态与备注先保存在本机浏览器；归档仅写脱敏/聚合快照到自建测试仓或本地 mock，不写生产。更新时间：' + esc(state.roster.更新时间 || "—") + "</p>";
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="save">上传到自建测试仓</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="rebind">换本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="reload">从仓库载入</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="import">重新导入</button>' +
      '<button type="button" class="cf-btn danger" data-cf-modal="clear">清空名单</button>';
    var m = openModal("全班名单 · 考勤标记", body, foot);
    updateRepoState();
    var mb = m.querySelector(".cf-modal-body");
    mb.addEventListener("input", function(e){
      if(e.target.id === "cfSearch"){
        state.rosterView.keyword = e.target.value.trim();
        refreshRosterRows();
      }
      if(e.target.matches && e.target.matches("[data-remark]")){
        var i = parseInt(e.target.getAttribute("data-remark"), 10);
        if(state.roster.学生[i]){
          state.roster.学生[i].备注 = e.target.value;
          state.roster.更新时间 = new Date().toLocaleString("zh-CN");
          saveLocal();
        }
      }
    });
    mb.addEventListener("change", function(e){
      if(!e.target.matches || !e.target.matches("[data-status]")) return;
      var i = parseInt(e.target.getAttribute("data-status"), 10);
      var s = state.roster.学生[i];
      if(!s) return;
      s.状态 = e.target.value;
      s.备注 = s.备注 || "";
      state.roster.更新时间 = new Date().toLocaleString("zh-CN");
      saveLocal();
      e.target.className = "cf-status cf-s-" + (STATUS_CODE[s.状态] || "other");
      refreshRosterRows();
      toast(s.姓名 + " 已标记为“" + s.状态 + "”");
    });
    mb.addEventListener("click", function(e){
      var chip = e.target.closest ? e.target.closest("[data-filter]") : null;
      if(!chip) return;
      state.rosterView.filter = chip.getAttribute("data-filter");
      refreshRosterRows();
    });
  }

  /* ---------------- 云端师生互动 ---------------- */
  function hasCloud(){ return !!cloud(); }
  function liveIdentity(){ return hasCloud() ? cloud().getIdentity() : null; }

  function openLiveEntry(){
    if(!hasCloud()){ toast("互动模块未加载", "warn"); return; }
    var id = liveIdentity();
    if(id && id.role === "teacher" && !cloud().hasValidTeacherGrant()){ cloud().clearIdentity(); id = null; }
    if(id){ openLivePanel(); return; }
    var runtime = cloud().getRuntimeInfo ? cloud().getRuntimeInfo() : null;
    var body =
      '<p class="cf-sub">输入课堂号与昵称即可进入；同一课堂号内学生弹幕与答题实时汇聚到教师端（约 2 秒同步）。</p>' +
      (runtime ? '<p class="cf-sub" role="note"><b>授权运行模式：本地 mock（仅流程演示，未验收、非生产鉴权）。</b>真实一次性/唯一约束待测试环境核实。</p>' : '') +
      '<label class="cf-field"><span>身份</span><select id="cfLiveRole">' +
        '<option value="student">学生（发弹幕 / 答题）</option>' +
        '<option value="teacher">教师（发布题目 / 管理弹幕）</option>' +
      '</select></label>' +
      '<label class="cf-field"><span>课堂号</span><input id="cfLiveRoom" type="text" maxlength="24" value="' + esc(cloud().config.defaultRoom) + '" placeholder="ISAD"></label>' +
      '<label class="cf-field"><span>昵称 / 姓名</span><input id="cfLiveName" type="text" maxlength="40" placeholder="例如：张三"></label>' +
      '<div id="cfStudentGate"><label class="cf-field"><span>学号（仅本次会话用于 API-13，不写 localStorage）</span><input id="cfLiveStudentId" type="text" inputmode="numeric" maxlength="12" autocomplete="off" placeholder="8–12 位数字"></label></div>' +
      '<div id="cfTeacherGate" hidden><label class="cf-field"><span>一次性课堂码</span><input id="cfTeacherCode" type="password" autocomplete="off" placeholder="由测试管理员签发"></label>' +
      '<button type="button" class="cf-btn ghost" id="cfIssueMockCode">本地 mock 测试签发（仅管理员演示）</button>' +
      '<div class="cf-sub" id="cfMockIssued" aria-live="polite"></div>' +
      '<p class="cf-sub"><b>安全边界：</b>一次性码仅用于测试环境；静态前端不是生产鉴权。原始码只向管理员显示一次，不进源码/日志/存储；错误、过期、已用均不授予教师权限。</p></div>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveEnter">进入课堂</button>';
    openModal("进入课堂互动", body, foot);
    var role = byId("cfLiveRole");
    role.addEventListener("change", function(){
      byId("cfTeacherGate").hidden = role.value !== "teacher";
      byId("cfStudentGate").hidden = role.value === "teacher";
    });
    byId("cfIssueMockCode").addEventListener("click", function(){
      var room = byId("cfLiveRoom").value.trim() || cloud().config.defaultRoom;
      cloud().issueOneTimeTeacherCode(room, 300).then(function(res){
        var box = byId("cfMockIssued");
        if(box) box.textContent = "仅本地 mock 演示；只显示一次：" + res.code + "（过期：" + res.expiresAt + "）。不要用于真实环境。";
      }).catch(function(err){
        var box = byId("cfMockIssued");
        if(box) box.textContent = "测试签发不可用：" + (err.message || err.code || "未知错误");
      });
    });
  }
  function enterLive(){
    var role = byId("cfLiveRole").value;
    var room = byId("cfLiveRoom").value.trim();
    var name = byId("cfLiveName").value.trim();
    if(!name){ toast("请输入昵称", "warn"); return; }
    if(role === "teacher"){
      var code = byId("cfTeacherCode").value;
      if(!code.trim()){ toast("请输入一次性课堂码", "warn"); return; }
      cloud().consumeTeacherCode(room || cloud().config.defaultRoom, code).then(function(res){
        if(res.status !== "granted"){
          /* 只给状态，不显示正确码，也不把 invalid/expired/used 当成授权。 */
          toast("教师身份校验失败：" + res.status + "（请重新输入或联系管理员重签）", "warn"); return;
        }
        cloud().setIdentity("teacher", room, name);
        state.live.studentId = "";
        startLiveSync(); openLivePanel();
        toast("已授权教师（本地 mock 流程，未验收、非生产鉴权）");
      }).catch(function(err){ toast("授权服务不可用：" + (err.message || "未知错误"), "warn"); });
      return;
    }
    var sid = trim(byId("cfLiveStudentId") && byId("cfLiveStudentId").value);
    if(!/^[0-9]{8,12}$/.test(sid)){ toast("请输入 8–12 位数字学号，用于唯一作答", "warn"); return; }
    state.live.studentId = sid;
    cloud().setIdentity("student", room, name);
    startLiveSync();
    openLivePanel();
    toast("已进入课堂：" + (room || cloud().config.defaultRoom));
  }
  function stopLiveSync(){
    if(state.live.dmStop){ state.live.dmStop(); state.live.dmStop = null; }
    if(state.live.qStop){ state.live.qStop(); state.live.qStop = null; }
  }
  function startLiveSync(){
    stopLiveSync();
    var id = liveIdentity();
    if(!id || !hasCloud()) return;
    state.live.lastDm = 0;
    state.live.lastQ = 0;
    state.live.dmStop = cloud().poll(function(){
      return cloud().fetchDanmaku(state.live.lastDm).then(function(rows){
        if(!rows.length) return;
        rows.forEach(function(r){
          state.live.lastDm = Math.max(state.live.lastDm, r.id);
          if(r.visible !== false && (id.role === "teacher" || r.nickname !== id.nickname)) shoot(r.content);
        });
        if(id.role === "teacher") refreshTeacherList();
      });
    });
    state.live.qStop = cloud().poll(function(){
      return cloud().fetchQuestions(state.live.lastQ).then(function(rows){
        if(!rows.length) return;
        rows.forEach(function(r){ state.live.lastQ = Math.max(state.live.lastQ, r.id); });
        if(id.role === "student") showIncomingQuestion(rows[rows.length - 1]);
        else refreshTeacherList();
      });
    });
  }
  function refreshTeacherList(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var box = byId("cfLiveDmList");
    if(box){
      cloud().fetchDanmaku(0, 100).then(function(rows){
        box.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(r.nickname) + "</span>" +
            '<span class="cf-dm-text">' + esc(r.content) + "</span>" +
            (r.visible !== false ? '<button type="button" class="cf-dm-hide" data-hide="' + r.id + '">隐藏</button>' : '<span class="cf-dm-hidden">已隐藏</span>') +
            "</div>";
        }).join("") : '<div class="cf-empty">暂无弹幕</div>';
      }).catch(function(){});
    }
    var qbox = byId("cfLiveQuestionList");
    if(qbox){
      cloud().fetchQuestions(0).then(function(rows){
        qbox.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          var opts = parseOptions(r.options);
          return '<div class="cf-q-row"><b>#' + r.id + " " + esc(r.stem) + "</b>" +
            '<span class="cf-sub">' + opts.map(function(o, i){ return "ABCD"[i] + ". " + esc(o); }).join(" · ") + "</span>" +
            '<button type="button" class="cf-btn ghost" data-stats="' + r.id + '">答题统计</button>' +
            '<button type="button" class="cf-btn ghost" data-withdraw="' + r.id + '">撤回</button></div>';
        }).join("") : '<div class="cf-empty">暂无已发布题目</div>';
      }).catch(function(){});
    }
  }
  function parseOptions(raw){
    if(Array.isArray(raw)) return raw;
    try { var a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a : []; } catch(e){ return []; }
  }
  function openLivePanel(){
    var id = liveIdentity();
    if(!id) return openLiveEntry();
    if(id.role === "teacher" && !cloud().hasValidTeacherGrant()){
      cloud().clearIdentity(); return openLiveEntry();
    }
    if(id.role === "teacher") openTeacherPanel(id);
    else openStudentPanel(id);
  }
  function openTeacherPanel(id){
    var runtime = cloud().getRuntimeInfo ? cloud().getRuntimeInfo() : null;
    var body =
      '<div class="cf-live-head"><span class="cf-badge teacher">教师端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      (runtime ? '<p class="cf-sub" role="note"><b>本地 mock 授权：仅流程演示，未验收、非生产鉴权。</b>教师操作为最小权限演练，真实服务端校验待核实。</p>' : '') +
      '<h4 class="cf-h4">发布随堂题</h4>' +
      '<label class="cf-field"><span>题干</span><textarea id="cfQStem" rows="2" maxlength="500" placeholder="例如：需求分析阶段的核心产出是什么？"></textarea></label>' +
      '<label class="cf-field"><span>选项（每行一个，A/B/C/D）</span><textarea id="cfQOpts" rows="4" placeholder="需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea></label>' +
      '<label class="cf-field"><span>正确答案</span><select id="cfQAnswer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="livePublish">发布题目</button>' +
      '<h4 class="cf-h4">弹幕管理</h4><div id="cfLiveDmList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>' +
      '<h4 class="cf-h4">已发布题目</h4><div id="cfLiveQuestionList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>';
    var foot = '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    openModal("课堂互动 · 教师端", body, foot);
    refreshTeacherList();
    var mb = state.modal.querySelector(".cf-modal-body");
    mb.addEventListener("click", function(e){
      var t = e.target;
      if(t.matches && t.matches("[data-hide]")){
        cloud().hideDanmaku(t.getAttribute("data-hide")).then(function(){ toast("已隐藏该弹幕"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-withdraw]")){
        cloud().withdrawQuestion(t.getAttribute("data-withdraw")).then(function(){ toast("题目已撤回"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-stats]")) showStats(t.getAttribute("data-stats"));
    });
  }
  function showStats(qid){
    cloud().fetchAnswers(qid).then(function(rows){
      var counts = [0, 0, 0, 0];
      var valid = {}, excluded = 0;
      (rows || []).forEach(function(r){
        var key = String(r.display_name == null ? "" : r.display_name).trim();
        var choice = Number(r.choice);
        if(/^sid_[0-9a-f]{8}$/.test(key) && Number.isInteger(choice) && choice >= 0 && choice < 4){
          if(!valid[key]) valid[key] = choice;
        } else { excluded++; }
      });
      var validKeys = Object.keys(valid);
      validKeys.forEach(function(k){ counts[valid[k]]++; });
      var total = validKeys.length;
      var body = '<p class="cf-sub">题目 #' + esc(qid) + " · 有效人数 " + total + "（仅按 sid_ 假名去重；旧昵称/无学号行不计）</p><div class=\"cf-stats\">" +
        ["A", "B", "C", "D"].map(function(k, i){
          return '<span class="cf-stat">' + k + " <b>" + counts[i] + "</b> 人" + (total ? "（" + Math.round(counts[i] * 100 / total) + "%）" : "") + "</span>";
        }).join("") + "</div>" +
        '<p class="cf-sub">历史兼容行（旧昵称/无学号）：' + excluded + " 行，不计入新公平总数。</p>" +
        (total ? '<div class="cf-live-list">' + validKeys.slice(-20).map(function(k){
          return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(k) + '</span><span class="cf-dm-text">' + "ABCD"[valid[k]] + "</span></div>";
        }).join("") + "</div>" : '<div class="cf-empty">暂无有效作答</div>');
      openModal("答题统计", body, '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>');
    }).catch(function(err){ toast(err.message, "warn"); });
  }
  function openStudentPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge">学生端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<label class="cf-field"><span>发送弹幕到教师端</span><input id="cfLiveDmText" type="text" maxlength="200" placeholder="输入弹幕，回车发送"></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveSend">发送弹幕</button>' +
      '<h4 class="cf-h4">当前题目</h4><div id="cfLiveQuestion" class="cf-q-card"><div class="cf-empty">等待教师发布题目…</div></div>' +
      '<p class="cf-sub">弹幕与题目每 2 秒自动同步；无需刷新页面。</p>';
    openModal("课堂互动 · 学生端", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
    var f = byId("cfLiveDmText");
    f.addEventListener("keydown", function(e){ if(e.key === "Enter"){ e.preventDefault(); sendLive(); } });
  }
  function sendLive(){
    var f = byId("cfLiveDmText");
    if(!f || !f.value.trim()){ toast("请输入弹幕内容", "warn"); return; }
    var text = f.value.trim();
    cloud().sendDanmaku(text).then(function(){ f.value = ""; shoot(text); f.focus(); }).catch(function(err){ toast(err.message, "warn"); });
  }
  function showIncomingQuestion(q){
    var box = byId("cfLiveQuestion");
    if(!box) return;
    if(state.live.currentQ === q.id) return;
    state.live.currentQ = q.id;
    var opts = parseOptions(q.options);
    box.innerHTML = '<div class="cf-q-stem">#' + q.id + " " + esc(q.stem) + "</div>" +
      opts.map(function(o, i){
        return '<button type="button" class="cf-q-opt" data-answer="' + q.id + ":" + i + '">' + "ABCD"[i] + ". " + esc(o) + "</button>";
      }).join("");
    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(!mb) return;
    mb.onclick = function(e){
      var b = e.target.closest ? e.target.closest("[data-answer]") : null;
      if(!b) return;
      var parts = b.getAttribute("data-answer").split(":");
      var id = liveIdentity(), sid = state.live.studentId;
      if(!id || id.role !== "student"){ toast("请以学生身份进入课堂", "warn"); return; }
      if(!/^[0-9]{8,12}$/.test(sid || "")){ toast("本次会话未绑定学号，请切换身份重新进入", "warn"); return; }
      cloud().submitAnswerOnce({classroomId:id.room, studentId:sid, questionId:parseInt(parts[0],10), choice:parseInt(parts[1],10)}).then(function(res){
        toast(res.status === "duplicate" ? "已提交过（不重复计入）" : "已提交答案 " + "ABCD"[parseInt(parts[1], 10)]);
        Array.prototype.forEach.call(box.querySelectorAll(".cf-q-opt"), function(x){ x.classList.remove("picked"); });
        b.classList.add("picked");
      }).catch(function(err){ toast(err.message, "warn"); });
    };
  }

  /* ---------------- 弹幕 ---------------- */
  function shoot(text){
    var layer = byId("cfDanmaku");
    if(!layer || layer.hidden || !text) return;
    var item = document.createElement("span");
    item.className = "cf-danmaku-item";
    item.textContent = text;
    item.style.top = (6 + Math.random() * 76) + "%";
    item.style.animationDuration = (10 + Math.random() * 5) + "s";
    layer.appendChild(item);
    item.addEventListener("animationend", function(){ item.remove(); });
  }
  function toggleDanmaku(btn){
    state.danmakuOn = !state.danmakuOn;
    var layer = byId("cfDanmaku");
    if(!layer){
      layer = document.createElement("div");
      layer.id = "cfDanmaku";
      layer.className = "cf-danmaku";
      layer.hidden = true;
      layer.setAttribute("aria-hidden", "true");
      document.body.appendChild(layer);
    }
    layer.hidden = !state.danmakuOn;
    if(btn){
      btn.classList.toggle("on", state.danmakuOn);
      btn.setAttribute("aria-pressed", String(state.danmakuOn));
    }
    if(state.danmakuOn){
      shoot("ClassFlow 弹幕已开启");
      state.danmakuTimer = setInterval(function(){
        shoot(SEEDS[Math.floor(Math.random() * SEEDS.length)]);
      }, 2800);
      openDanmakuInput();
    }else{
      clearInterval(state.danmakuTimer);
      state.danmakuTimer = null;
      layer.innerHTML = "";
      toast("弹幕已关闭");
    }
  }
  function openDanmakuInput(){
    var body =
      '<p class="cf-sub">弹幕仅在本机显示，不上传、不共享。输入内容后点击发送。</p>' +
      '<label class="cf-field"><span>弹幕内容</span><input id="cfDanmakuText" type="text" maxlength="60" placeholder="例如：这道题我选 B，对吗？"></label>';
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="send">发送弹幕</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="stop">关闭弹幕</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭面板</button>';
    openModal("课堂弹幕", body, foot);
    var f = byId("cfDanmakuText");
    f.addEventListener("keydown", function(e){
      if(e.key === "Enter"){
        e.preventDefault();
        if(f.value.trim()){ shoot(f.value.trim()); f.value = ""; f.focus(); }
        else toast("请输入弹幕内容", "warn");
      }
    });
  }

  /* ---------------- 练习入口 ---------------- */
  function openPractice(){
    var titles = [
      "信息系统与智能体概述", "规划与可行性", "需求分析", "总体设计与架构",
      "知识库与提示词", "记忆与多模态", "工作流与多智能体", "低代码与 AI 编程", "实施测试与项目管理"
    ];
    var cards = titles.map(function(t, i){
      var n = i + 1 < 10 ? "0" + (i + 1) : String(i + 1);
      return '<a class="cf-practice-card" href="' + baseHref() + 'ch' + n + '.html"><b>第 ' + n + " 章</b>" + esc(t) + "</a>";
    }).join("");
    var body =
      '<p class="cf-sub">九章练习与实验入口均来自教材现有页面，点击即可打开。</p>' +
      '<div class="cf-practice-grid">' + cards +
        '<a class="cf-practice-card" href="' + baseHref() + 'lab-redesign.html"><b>实验体系</b>抗 AI 代做四机制</a>' +
        '<a class="cf-practice-card" href="' + baseHref() + 'project-packs.html"><b>场景项目包</b>三套贯穿式项目</a>' +
        '<a class="cf-practice-card" href="' + baseHref() + '课程实验环境.html"><b>实验环境</b>平台与工具说明</a>' +
      "</div>";
    openModal("练习入口", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
  }

  /* ---------------- 启动 ---------------- */
  if(typeof document !== "undefined" && document.addEventListener){
    document.addEventListener("DOMContentLoaded", function(){
      var local = loadLocal();
      if(local) state.roster = local;
      else loadFromRepo(true).catch(function(){});
      initDock();
      if(cloud() && cloud().getIdentity()){
        cloud().ready().then(startLiveSync).catch(function(){});
      }
    });
  }

  /* 供自动化检查使用 */
  var publicApi = {
    parseText: parseRosterText,
    parseRosterText: parseRosterText,
    analyzeRosterRows: analyzeRosterRows,
    guessMapping: guessMapping,
    rosterJson: rosterJson,
    buildArchiveSnapshot: buildArchiveSnapshot,
    validateArchivePayload: validateArchivePayload,
    buildArchiveCsvs: buildArchiveCsvs,
    reproducibleRollCall: reproducibleRollCall,
    sha256Hex: sha256Hex,
    studentPseudonym: studentPseudonym,
    maskStudentName: maskStudentName,
    makeSnapshotKey: makeSnapshotKey,
    guardWriteTarget: guardWriteTarget,
    configureWritePolicy: configureWritePolicy,
    getWritePolicy: getWritePolicy,
    writeArchiveSnapshot: writeArchiveSnapshot,
    archiveCurrentClassroom: archiveCurrentClassroom,
    listPendingArchives: listPendingArchives,
    retryPendingArchive: retryPendingArchive,
    getRoster: function(){ return state.roster; }
  };
  if(typeof window !== "undefined") window.ClassFlow = publicApi;
  if(typeof module !== "undefined" && module.exports){
    module.exports = publicApi;
    module.exports.__test = {
      getState: function(){ return state; },
      getMockRepo: function(){ return state.mockRepo; },
      resetMockRepo: function(){ state.mockRepo = {spaces:{}}; }
    };
  }
})();
