/* ===========================================================
   ClassFlow Cloud · 师生双向互动数据层
   依赖：vendor/workbuddy-cloud-sdk.global.js（本地内置，CDN 兜底）
   说明：云端 SDK 不提供实时订阅，采用 2 秒轮询实现秒级同步。
   身份：课堂号 + 昵称仅作显示；教师权限只认一次性码的服务端式授权。
   本期新增 API-11/12/13 在本地 mock 存储中模拟，仅证明流程，非生产鉴权。
   =========================================================== */
(function(){
  "use strict";

  /* publicConfig 来自云服务开通返回值，可直接随静态站点分发 */
  var CFG = {
    endpoint: "https://isad-classflow.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey: "wbpk_toVO64kJ8hHUM8rxfKeMGi_DJbJQYTwlr8gceOzDv9EeggtRH553m6N",
    sdkLocal: "../vendor/workbuddy-cloud-sdk.global.js",
    sdkCdn: "https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js",
    defaultRoom: "ISAD",
    pollMs: 2000,
    teacherCodeTtlSeconds: 300,
    teacherGrantSeconds: 5400
  };

  var ID_KEY = "isad_classflow_live_identity_v1";
  var state = {
    client: null,
    readyPromise: null,
    identity: null,
    teacherGrant: null
  };

  /* 纯 JS SHA-256：供本地 mock 的一次性码哈希/公开假名使用，非服务端安全实现。 */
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
    var bytes = utf8Bytes(str), bitLen = bytes.length * 8, i, j;
    var bitHi = Math.floor(bitLen / 0x100000000) >>> 0;
    var bitLo = bitLen >>> 0;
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
  function plannedError(code, message){
    var e = new Error(message || code);
    e.code = code;
    return e;
  }
  function validClassroomId(id){ return typeof id === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(id); }
  function base64Url(bytes){
    var bin = "", i;
    for(i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  /*
   * 本地 mock（仅测试环境替代，不是生产鉴权/真实服务端约束）：
   * 只在本页内存保存 code_hash/used/expires_at、grant 和作答状态，刷新即失；
   * 不存原始 code；不写 localStorage；不打印日志。
   */
  var mockState = {
    codes: {},
    answers: {},
    answerSeq: 0,
    audit: [],
    grant: null
  };
  function mockAudit(eventType, outcome, classroomId){
    mockState.audit.push({event_type:eventType, outcome:outcome, classroomId:classroomId, at:new Date().toISOString()});
    if(mockState.audit.length > 200) mockState.audit.shift();
  }
  function getRuntimeInfo(){
    return {
      mode: "local_mock",
      productionReady: false,
      boundary: "一次性码/唯一作答/教师授权仅在内存 mock 中演示，未验收、非生产鉴权"
    };
  }
  function issueOneTimeTeacherCode(classroomId, ttlSeconds){
    try {
      if(!validClassroomId(classroomId)) throw plannedError("INVALID_CLASSROOM", "课堂号不符合归档/测试环境约束");
      var ttl = ttlSeconds == null ? CFG.teacherCodeTtlSeconds : Number(ttlSeconds);
      if(!(ttl >= 60 && ttl <= 900)) throw plannedError("INVALID_TTL", "ttlSeconds 须为 60–900 的正整数秒");
      var cryptoObj = (typeof window !== "undefined" && window.crypto) || (typeof crypto !== "undefined" ? crypto : null);
      if(!cryptoObj || !cryptoObj.getRandomValues || typeof btoa === "undefined"){
        throw plannedError("CODE_STORE_UNAVAILABLE", "当前环境无安全随机源，无法签发测试码");
      }
      var bytes = new Uint8Array(16);
      cryptoObj.getRandomValues(bytes);
      var code = base64Url(bytes);
      var now = Date.now();
      var exp = new Date(now + ttl * 1000).toISOString();
      var hash = sha256Hex(code);
      var key = classroomId + "|" + hash;
      if(mockState.codes[key]) throw plannedError("CODE_STORE_UNAVAILABLE", "测试码存储冲突，请重试签发");
      mockState.codes[key] = {code_hash:hash, used:false, expires_at:exp, created_at:new Date(now).toISOString(), used_at:null};
      mockAudit("issue", "issued", classroomId);
      return Promise.resolve({code:code, expiresAt:exp});
    } catch(e){ return Promise.reject(e); }
  }
  function consumeTeacherCode(classroomId, code){
    var now = Date.now(), status;
    try {
      if(!validClassroomId(classroomId) || typeof code !== "string" || !code) status = "invalid";
      else {
        var hash = sha256Hex(code), rec = mockState.codes[classroomId + "|" + hash];
        if(!rec) status = "invalid";
        else if(rec.used) status = "used";
        else if(Date.parse(rec.expires_at) <= now) status = "expired";
        else {
          rec.used = true;
          rec.used_at = new Date(now).toISOString();
          var grantExp = new Date(now + CFG.teacherGrantSeconds * 1000).toISOString();
          mockState.grant = {role:"teacher", classroomId:classroomId, expiresAt:grantExp};
          status = "granted";
        }
      }
      mockAudit("consume", status, classroomId);
      if(status === "granted"){
        return Promise.resolve({status:"granted", grant:{role:"teacher", classroomId:classroomId, expiresAt:mockState.grant.expiresAt}});
      }
      return Promise.resolve({status:status});
    } catch(e){
      return Promise.reject(plannedError("SERVICE_UNAVAILABLE", "本地 mock 授权服务不可用"));
    }
  }
  function hasValidTeacherGrant(){
    var g = mockState.grant;
    return !!(g && g.role === "teacher" && g.classroomId === roomOf() && Date.parse(g.expiresAt) > Date.now());
  }
  function submitAnswerOnce(input){
    try {
      if(!state.identity) throw plannedError("IDENTITY_REQUIRED", "请先进入课堂");
      input = input || {};
      var classroomId = trim(input.classroomId), studentId = trim(input.studentId);
      var qid = Number(input.questionId), choice = Number(input.choice);
      if(!validClassroomId(classroomId)) throw plannedError("INVALID_INPUT", "课堂号非法");
      if(!/^[0-9]{8,12}$/.test(studentId)) throw plannedError("STUDENT_NOT_IN_ROSTER", "学号须为名单中的 8–12 位数字");
      if(!Number.isInteger(qid) || qid <= 0) throw plannedError("QUESTION_NOT_FOUND", "题目无效");
      if(!Number.isInteger(choice) || choice < 0 || choice > 3) throw plannedError("INVALID_CHOICE", "选项须为 0–3");
      var sidKey = sha256Hex("mock-only-student-key|" + classroomId + "|" + studentId);
      var key = classroomId + "|" + sidKey + "|" + qid;
      var old = mockState.answers[key];
      if(old){
        return Promise.resolve({status:"duplicate", questionId:qid, studentId:studentId, choice:old.choice, answerId:old.id});
      }
      var created = {
        id:"mock-answer-" + (++mockState.answerSeq),
        question_id:qid,
        room:classroomId,
        display_name:"sid_" + sha256Hex(studentId).slice(0,8),
        choice:choice,
        created_at:new Date().toISOString(),
        classroom_id:classroomId
      };
      mockState.answers[key] = created;
      return Promise.resolve({status:"created", questionId:qid, studentId:studentId, choice:choice, answerId:created.id});
    } catch(e){ return Promise.reject(e); }
  }
  function mockAnswerRows(questionId){
    var q = parseInt(questionId,10), out=[], k;
    for(k in mockState.answers){
      if(Object.prototype.hasOwnProperty.call(mockState.answers,k) && mockState.answers[k].question_id === q){
        var a = mockState.answers[k];
        out.push({id:a.id, question_id:a.question_id, display_name:a.display_name, choice:a.choice, created_at:a.created_at});
      }
    }
    return out;
  }

  function loadScript(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(true); };
      s.onerror = function(){ reject(new Error("加载失败：" + src)); };
      document.head.appendChild(s);
    });
  }
  function ensureClient(){
    if(state.client) return Promise.resolve(state.client);
    if(state.readyPromise) return state.readyPromise;
    var w = (typeof window !== "undefined") ? window : null;
    state.readyPromise = (w && w.WorkBuddyCloud
        ? Promise.resolve(true)
        : loadScript(CFG.sdkLocal).catch(function(){ return loadScript(CFG.sdkCdn); })
      ).then(function(){
        if(!w || !w.WorkBuddyCloud || typeof w.WorkBuddyCloud.createWorkBuddyCloud !== "function"){
          throw new Error("云端 SDK 未就绪");
        }
        state.client = w.WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: CFG.endpoint,
          oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
          publishableKey: CFG.publishableKey
        });
        return state.client;
      }).catch(function(e){
        state.readyPromise = null;
        throw e;
      });
    return state.readyPromise;
  }

  function unwrap(res){
    if(res && res.error) throw new Error(res.error.message || "云端请求失败");
    return (res && res.data) || [];
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }

  function loadIdentity(){
    try {
      var raw = localStorage.getItem(ID_KEY);
      var obj = raw ? JSON.parse(raw) : null;
      return obj && obj.role && obj.nickname ? obj : null;
    } catch(e){ return null; }
  }
  function setIdentity(role, room, nickname){
    state.identity = {role: role, room: trim(room) || CFG.defaultRoom, nickname: trim(nickname) || "同学"};
    /* role 只是显示偏好，不构造 grant；切换房间/退出教师后旧授权立即不能匹配。 */
    if(role !== "teacher" || !mockState.grant || mockState.grant.classroomId !== state.identity.room){
      mockState.grant = null;
    }
    try { localStorage.setItem(ID_KEY, JSON.stringify(state.identity)); } catch(e){}
    return state.identity;
  }
  function clearIdentity(){
    state.identity = null;
    mockState.grant = null;
    try { localStorage.removeItem(ID_KEY); } catch(e){}
  }

  /* ---------------- 弹幕 ---------------- */
  function sendDanmaku(text){
    var id = state.identity;
    if(!id) return Promise.reject(new Error("请先进入课堂"));
    var content = trim(text).slice(0, 200);
    if(!content) return Promise.reject(new Error("弹幕内容不能为空"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").insert({
        room: id.room, content: content, nickname: id.nickname, visible: true
      }).select("id, content, nickname, created_at");
    }).then(unwrap);
  }
  function fetchDanmaku(sinceId, limit){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      var q = c.database.from("cf_danmaku")
        .select("id, room, content, nickname, visible, created_at")
        .eq("room", roomOf())
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(Math.min(parseInt(limit, 10) || 50, 100));
      return q;
    }).then(unwrap);
  }
  function hideDanmaku(id){
    if(!state.identity || !hasValidTeacherGrant()) return Promise.reject(new Error("仅教师可隐藏弹幕"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").update({visible:false}).eq("id", id).select("id, visible");
    }).then(unwrap);
  }

  /* ---------------- 题目 ---------------- */
  function publishQuestion(q){
    if(!state.identity || !hasValidTeacherGrant()) return Promise.reject(new Error("仅教师可发布题目"));
    var stem = trim(q.stem).slice(0, 500);
    if(!stem) return Promise.reject(new Error("题干不能为空"));
    var payload = {
      room: roomOf(),
      stem: stem,
      options: JSON.stringify((q.options || []).map(function(o){ return trim(o).slice(0, 120); }).filter(Boolean)),
      answer_index: parseInt(q.answer_index, 10) >= 0 ? parseInt(q.answer_index, 10) : 0,
      explanation: trim(q.explanation || "").slice(0, 500),
      published: true,
      updated_at: new Date().toISOString()
    };
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").insert(payload).select("id, stem, options, published, created_at");
    }).then(unwrap);
  }
  function fetchQuestions(sinceId){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      return c.database.from("cf_questions")
        .select("id, room, stem, options, published, created_at")
        .eq("room", roomOf())
        .eq("published", true)
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(100);
    }).then(unwrap);
  }
  function withdrawQuestion(id){
    if(!state.identity || !hasValidTeacherGrant()) return Promise.reject(new Error("仅教师可撤回题目"));
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").update({published:false, updated_at:new Date().toISOString()}).eq("id", id).select("id, published");
    }).then(unwrap);
  }

  /* ---------------- 答卷 ---------------- */
  function submitAnswer(){
    /* API-07 的公开直连写路径已撤回；不向后端写入任何无学号/非幂等记录。 */
    return Promise.reject(new Error("旧作答接口已停用，请使用 API-13 submitAnswerOnce"));
  }
  function fetchAnswers(questionId){
    var qid = parseInt(questionId, 10);
    var real = ensureClient().then(function(c){
      return c.database.from("cf_answers")
        .select("id, question_id, display_name, choice, created_at")
        .eq("room", roomOf())
        .eq("question_id", qid)
        .order("id", {ascending:true})
        .limit(500);
    }).then(unwrap);
    return real.then(function(rows){
      return rows.concat(mockAnswerRows(qid));
    }).catch(function(err){
      var local = mockAnswerRows(qid);
      if(local.length) return local;
      throw err;
    });
  }

  /* ---------------- 轮询调度 ---------------- */
  function poll(task, ms){
    var timer = null, stopped = false;
    function run(){
      if(stopped) return;
      Promise.resolve().then(task).catch(function(){});
    }
    run();
    timer = setInterval(run, ms || CFG.pollMs);
    return function(){ stopped = true; clearInterval(timer); };
  }

  state.identity = loadIdentity();

  var publicApi = {
    config: CFG,
    ready: ensureClient,
    getIdentity: function(){ return state.identity; },
    setIdentity: setIdentity,
    clearIdentity: clearIdentity,
    sendDanmaku: sendDanmaku,
    fetchDanmaku: fetchDanmaku,
    hideDanmaku: hideDanmaku,
    publishQuestion: publishQuestion,
    fetchQuestions: fetchQuestions,
    withdrawQuestion: withdrawQuestion,
    submitAnswer: submitAnswer,
    fetchAnswers: fetchAnswers,
    issueOneTimeTeacherCode: issueOneTimeTeacherCode,
    consumeTeacherCode: consumeTeacherCode,
    submitAnswerOnce: submitAnswerOnce,
    hasValidTeacherGrant: hasValidTeacherGrant,
    getRuntimeInfo: getRuntimeInfo,
    poll: poll
  };
  if(typeof window !== "undefined") window.ClassFlowCloud = publicApi;
  if(typeof module !== "undefined" && module.exports){
    module.exports = publicApi;
    module.exports.__test = {
      resetMock: function(){
        mockState.codes = {}; mockState.answers = {}; mockState.answerSeq = 0; mockState.audit = []; mockState.grant = null;
        state.identity = null; state.teacherGrant = null;
      },
      sha256Hex: sha256Hex,
      mockState: mockState,
      mockAnswerRows: mockAnswerRows
    };
  }
})();
