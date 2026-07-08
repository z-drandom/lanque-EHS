(function () {
  "use strict";

  /* ================= 基础工具 ================= */
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const byId = id => document.getElementById(id);
  const svgNS = "http://www.w3.org/2000/svg";

  function el(tag, attrs, parent) {
    const node = document.createElementNS(svgNS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }
  // 安全 DOM 构造:子节点一律按文本处理,杜绝注入
  function h(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null) continue;
      if (k === "class") node.className = v;
      else if (k === "style") node.style.cssText = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      node.append(kid.nodeType ? kid : String(kid));
    }
    return node;
  }

  const DAY = 86400000;
  function today() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function fmt(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseD(s) { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); }
  function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
  function addMonths(d, n) { const r = new Date(d); r.setMonth(r.getMonth() + n); return r; }
  function daysUntil(s) { return Math.round((parseD(s) - today()) / DAY); }
  function todayStr() { return fmt(today()); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function toast(msg) {
    const t = byId("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2600);
  }

  /* ================= 常量 ================= */
  const LEVELS = ["重大", "较大", "一般", "低"];
  const LEVEL_DUE = { "重大": 1, "较大": 3, "一般": 7, "低": 15 };
  const LEVEL_CLS = { "重大": "lv-critical", "较大": "lv-serious", "一般": "lv-warning", "低": "lv-low" };
  const LEVEL_COLOR = { "重大": "--critical", "较大": "--serious", "一般": "--warning", "低": "--good" };
  const LEVEL_TRACK = { "重大": "--critical-track", "较大": "--serious-track", "一般": "--warning-track", "低": "--good-track" };
  const FREQ_DAYS = { "日": 1, "周": 7, "月": 30 };
  // 各类事项进入"待办"的提前量(天)
  const WARN = { equipment: 30, cert: 60, fire: 30, remind: 7 };

  const ICONS = {
    octagon: '<path d="M8.2 2h7.6L21 7.2v7.6L15.8 20H8.2L3 14.8V7.2z" fill="none" stroke-width="2"/><path d="M12 7.5v5M12 15.5v.5" stroke-width="2" stroke-linecap="round"/>',
    triangle: '<path d="M12 3.5l9 15.5H3z" fill="none" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4M12 16.5v.5" stroke-width="2" stroke-linecap="round"/>',
    diamond: '<path d="M12 2.8L21.2 12 12 21.2 2.8 12z" fill="none" stroke-width="2" stroke-linejoin="round"/>',
    circle: '<circle cx="12" cy="12" r="8.5" fill="none" stroke-width="2"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    clock: '<circle cx="12" cy="12" r="8.5" fill="none" stroke-width="2"/><path d="M12 7.5V12l3 2" fill="none" stroke-width="2" stroke-linecap="round"/>'
  };
  const LEVEL_ICON = { "重大": "octagon", "较大": "triangle", "一般": "diamond", "低": "circle" };
  function iconSvg(name, colorVar, cls) {
    const s = document.createElementNS(svgNS, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    if (cls) s.setAttribute("class", cls);
    s.setAttribute("style", "stroke:var(" + colorVar + ");fill:none");
    s.innerHTML = ICONS[name];
    return s;
  }

  /* ================= 数据层 ================= */
  const KEY = "lanqueEHS.v1";
  let db;

  function defaults() {
    return {
      meta: {
        org: "蓝雀实业",
        userName: "",
        lastIncident: fmt(addDays(today(), -328)),
        seq: {},
        demo: false,
        lastSync: null
      },
      depts: ["生产一部", "生产二部", "仓储物流部", "设备动力部", "质检部", "综合办公室"],
      types: ["电气安全", "消防设施", "机械设备", "危化品", "作业行为", "职业健康", "环境保护", "其他"],
      hazards: [],
      checkTpls: [],
      checkRecs: [],
      equipment: [],
      certs: [],
      fireAlarms: [],
      fireExts: [],
      reminders: []
    };
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(db)); }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && Array.isArray(d.hazards)) {
          // 旧版演示数据没有新模块内容,直接重新播种完整演示库
          if (d.meta && d.meta.demo && !(Array.isArray(d.equipment) && d.equipment.length)) {
            const fresh = seedDemo(defaults());
            localStorage.setItem(KEY, JSON.stringify(fresh));
            return fresh;
          }
          const full = Object.assign(defaults(), d);
          full.meta = Object.assign(defaults().meta, d.meta || {});
          return full;
        }
      }
    } catch (e) { /* 数据损坏时重建演示库 */ }
    const d = seedDemo(defaults());
    localStorage.setItem(KEY, JSON.stringify(d));
    return d;
  }

  function nextHazardId() {
    const y = today().getFullYear();
    db.meta.seq[y] = (db.meta.seq[y] || 0) + 1;
    return "YH-" + y + "-" + String(db.meta.seq[y]).padStart(4, "0");
  }

  /* ================= 照片存储(IndexedDB) ================= */
  const photoDB = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((resolve, reject) => {
        const req = indexedDB.open("lanqueEHS-photos", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("photos");
        req.onsuccess = () => { this._db = req.result; resolve(this._db); };
        req.onerror = () => reject(req.error);
      });
    },
    async _tx(mode, fn) {
      const d = await this.open();
      return new Promise((resolve, reject) => {
        const tx = d.transaction("photos", mode);
        const store = tx.objectStore("photos");
        const req = fn(store);
        tx.oncomplete = () => resolve(req && req.result);
        tx.onerror = () => reject(tx.error);
      });
    },
    get(id) { return this._tx("readonly", s => s.get(id)); },
    put(id, data) { return this._tx("readwrite", s => s.put(data, id)); },
    del(id) { return this._tx("readwrite", s => s.delete(id)); },
    clear() { return this._tx("readwrite", s => s.clear()); },
    async all() {
      const d = await this.open();
      return new Promise((resolve, reject) => {
        const out = {};
        const tx = d.transaction("photos", "readonly");
        const cur = tx.objectStore("photos").openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) { out[c.key] = c.value; c.continue(); } else resolve(out);
        };
        cur.onerror = () => reject(cur.error);
      });
    }
  };

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const MAX = 1024;
          let { width: w, height: hgt } = img;
          if (Math.max(w, hgt) > MAX) {
            const k = MAX / Math.max(w, hgt);
            w = Math.round(w * k); hgt = Math.round(hgt * k);
          }
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = hgt;
          canvas.getContext("2d").drawImage(img, 0, 0, w, hgt);
          resolve(canvas.toDataURL("image/jpeg", 0.72));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  /* ---------- 照片单元格与查看器 ---------- */
  function photoCell(rec, key) {
    const wrap = h("span", {});
    if (rec[key]) {
      const img = h("img", { class: "thumb", alt: "现场照片", title: "点击查看" });
      photoDB.get(rec[key]).then(src => { if (src) img.src = src; });
      img.addEventListener("click", () => openPhotoViewer(rec, key));
      wrap.append(img);
    } else {
      wrap.append(h("button", {
        class: "photo-add", type: "button", title: "拍照或上传",
        onclick: () => { state.photoCtx = { rec, key }; byId("photo-file").click(); }
      }, "📷"));
    }
    return wrap;
  }
  function openPhotoViewer(rec, key) {
    state.photoCtx = { rec, key };
    photoDB.get(rec[key]).then(src => {
      byId("photo-view").src = src || "";
      byId("photo-overlay").classList.add("open");
    });
  }
  byId("photo-file").addEventListener("change", async ev => {
    const file = ev.target.files[0];
    ev.target.value = "";
    const ctx = state.photoCtx;
    if (!file || !ctx) return;
    try {
      const data = await compressImage(file);
      const id = "P" + uid();
      await photoDB.put(id, data);
      if (ctx.rec[ctx.key]) await photoDB.del(ctx.rec[ctx.key]).catch(() => {});
      ctx.rec[ctx.key] = id;
      save();
      byId("photo-overlay").classList.remove("open");
      rerenderCurrent();
      toast("照片已保存");
    } catch (e) {
      toast("照片处理失败,请换一张试试");
    }
  });
  byId("photo-replace").addEventListener("click", () => byId("photo-file").click());
  byId("photo-delete").addEventListener("click", async () => {
    const ctx = state.photoCtx;
    if (!ctx || !confirm("删除这张照片?")) return;
    await photoDB.del(ctx.rec[ctx.key]).catch(() => {});
    ctx.rec[ctx.key] = null;
    save();
    byId("photo-overlay").classList.remove("open");
    rerenderCurrent();
    toast("照片已删除");
  });
  byId("photo-close").addEventListener("click", () => byId("photo-overlay").classList.remove("open"));

  /* ================= 演示数据 ================= */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function seedDemo(d) {
    const rnd = mulberry32(20260708);
    const pick = arr => arr[Math.floor(rnd() * arr.length)];
    const t0 = today();
    const dAgo = n => fmt(addDays(t0, -n));
    const dIn = n => fmt(addDays(t0, n));
    const AREAS = ["一号车间", "二号车间", "原料仓库", "成品仓库", "配电室", "危化品库", "办公楼"];
    const OWNERS = { "生产一部": ["陈志强", "周磊"], "生产二部": ["刘敏", "吴涛"], "仓储物流部": ["王芳", "孙健"], "设备动力部": ["李建国", "郑阳"], "质检部": ["赵倩"], "综合办公室": ["钱进"] };
    const DESCS = {
      "电气安全": ["配电柜门未关闭且无警示标识", "电缆桥架接地线松脱", "临时用电线路私拉乱接", "插座回路无漏电保护"],
      "消防设施": ["消防通道被货物占用", "灭火器压力表指针在红区", "疏散指示灯不亮", "常闭式防火门被固定常开"],
      "机械设备": ["冲压机安全光栅响应延迟", "砂轮机防护罩缺失", "皮带输送机护栏损坏", "行车限位开关失效"],
      "危化品": ["危化品暂存间通风机皮带磨损", "氧气瓶与乙炔瓶同库存放", "化学品分装无二次容器", "MSDS 资料不齐全"],
      "作业行为": ["高处作业未系安全带", "动火作业未办理作业票", "叉车行驶超速", "操作工未佩戴护目镜"],
      "职业健康": ["噪声岗位员工未佩戴耳塞", "粉尘作业点局部排风失效", "职业危害告知卡缺失"],
      "环境保护": ["危废暂存间标识不规范", "雨水口发现油污痕迹", "废气处理设施压差异常"],
      "其他": ["安全警示标识脱落", "应急照明测试不通过"]
    };
    const list = [];
    for (let i = 0; i < 110; i++) {
      const ago = Math.floor(Math.pow(rnd(), 1.3) * 380);
      const found = addDays(t0, -ago);
      const type = pick(d.types);
      const dept = pick(d.depts);
      const r = rnd();
      const level = r < 0.05 ? "重大" : r < 0.2 ? "较大" : r < 0.62 ? "一般" : "低";
      const due = addDays(found, LEVEL_DUE[level]);
      let status = "已闭环", closed = null;
      if (ago <= 20 && rnd() < 0.45) {
        status = rnd() < 0.5 ? "待整改" : "整改中";
      } else {
        closed = addDays(due, Math.floor(rnd() * 3) - 1);
        if (closed > t0) closed = t0;
        if (closed < found) closed = found;
      }
      list.push({
        desc: pick(DESCS[type]), type, dept, level,
        area: pick(AREAS), reporter: pick(OWNERS[dept]),
        owner: pick(OWNERS[dept]), note: "",
        found: fmt(found), due: fmt(due),
        status, closed: closed ? fmt(closed) : null,
        source: rnd() < 0.4 ? "现场检查" : "日常上报",
        photoBefore: null, photoAfter: null
      });
    }
    list.push(
      { desc: "3# 配电室电缆桥架接地线松脱", type: "电气安全", dept: "设备动力部", level: "重大", area: "配电室", reporter: "郑阳", owner: "李建国", note: "已安排周六停电处理", found: dAgo(3), due: dAgo(2), status: "整改中", closed: null, source: "现场检查", photoBefore: null, photoAfter: null },
      { desc: "原料仓库东侧消防通道被托盘占用", type: "消防设施", dept: "仓储物流部", level: "较大", area: "原料仓库", reporter: "孙健", owner: "王芳", note: "", found: dAgo(4), due: dAgo(1), status: "待整改", closed: null, source: "日常上报", photoBefore: null, photoAfter: null },
      { desc: "2# 生产线冲压机安全光栅响应延迟", type: "机械设备", dept: "生产一部", level: "较大", area: "一号车间", reporter: "周磊", owner: "陈志强", note: "备件已到,待安装", found: dAgo(1), due: dIn(2), status: "整改中", closed: null, source: "现场检查", photoBefore: null, photoAfter: null }
    );
    list.sort((a, b) => a.found < b.found ? -1 : 1);
    d.meta.seq = {};
    d.hazards = list.map(x => {
      const y = parseD(x.found).getFullYear();
      d.meta.seq[y] = (d.meta.seq[y] || 0) + 1;
      return Object.assign({ id: "YH-" + y + "-" + String(d.meta.seq[y]).padStart(4, "0") }, x);
    });

    d.checkTpls = [
      { id: "T1", name: "车间综合日检", freq: "日", dept: "生产一部", items: ["消防通道畅通无占用", "灭火器压力正常、在位", "电气柜门关闭、无私拉乱接", "设备防护装置完好", "员工劳保用品佩戴齐全", "现场无跑冒滴漏", "安全警示标识完好", "应急照明正常"] },
      { id: "T2", name: "消防设施周检", freq: "周", dept: "综合办公室", items: ["消火栓完好、有水压", "灭火器在有效期内", "疏散指示灯全部点亮", "常闭式防火门保持关闭", "消防泵房状态正常", "报警控制器无故障信息"] },
      { id: "T3", name: "危化品库房周检", freq: "周", dept: "仓储物流部", items: ["通风系统运转正常", "温湿度在规定范围内", "双人双锁执行到位", "MSDS 齐全可随时取阅", "泄漏应急器材完好", "分类存放、无禁忌混存"] },
      { id: "T4", name: "特种设备月检", freq: "月", dept: "设备动力部", items: ["行车吊钩、钢丝绳无异常", "叉车制动/灯光/喇叭正常", "压力表在检定有效期内", "安全阀铅封完好", "操作人员证件在有效期"] }
    ];
    d.checkRecs = [];
    for (let i = 14; i >= 1; i--) {
      const issues = rnd() < 0.25 ? 1 : 0;
      d.checkRecs.push({ id: "R" + i, tplId: "T1", tplName: "车间综合日检", date: dAgo(i), total: 8, passed: 8 - issues, issues });
    }
    d.checkRecs.push(
      { id: "RW1", tplId: "T2", tplName: "消防设施周检", date: dAgo(6), total: 6, passed: 5, issues: 1 },
      { id: "RW2", tplId: "T3", tplName: "危化品库房周检", date: dAgo(3), total: 6, passed: 6, issues: 0 },
      { id: "RM1", tplId: "T4", tplName: "特种设备月检", date: dAgo(18), total: 5, passed: 5, issues: 0 }
    );

    d.equipment = [
      { id: uid(), applyNo: "TS-2023-0117", regCode: "3110ZL0520230023", useCert: "梅起 00123", name: "电动单梁起重机 5t", kind: "起重机械", cat: "电动单梁起重机", unit: "蓝雀实业", place: "一号车间", lastInspect: dAgo(300), nextInspect: dIn(65), cycle: 24, manager: "李建国", status: "在用", note: "" },
      { id: uid(), applyNo: "TS-2024-0032", regCode: "5320CC0620240011", useCert: "梅叉 00256", name: "内燃平衡重式叉车 3t(A)", kind: "场(厂)内专用机动车辆", cat: "叉车", unit: "蓝雀实业", place: "仓储物流部", lastInspect: dAgo(353), nextInspect: dIn(12), cycle: 12, manager: "王芳", status: "在用", note: "" },
      { id: uid(), applyNo: "TS-2024-0033", regCode: "5320CC0620240012", useCert: "梅叉 00257", name: "内燃平衡重式叉车 3t(B)", kind: "场(厂)内专用机动车辆", cat: "叉车", unit: "蓝雀实业", place: "仓储物流部", lastInspect: dAgo(165), nextInspect: dIn(200), cycle: 12, manager: "王芳", status: "在用", note: "" },
      { id: uid(), applyNo: "TS-2022-0089", regCode: "2120RG0320220045", useCert: "梅容 00078", name: "螺杆空压机储气罐 2m³", kind: "压力容器", cat: "固定式压力容器", unit: "蓝雀实业", place: "动力站", lastInspect: dAgo(215), nextInspect: dIn(150), cycle: 12, manager: "郑阳", status: "在用", note: "年度检验含安全阀校验" },
      { id: uid(), applyNo: "TS-2021-0154", regCode: "3120DT0820210033", useCert: "梅梯 00034", name: "曳引式载货电梯 2t", kind: "电梯", cat: "载货电梯", unit: "蓝雀实业", place: "成品仓库", lastInspect: dAgo(337), nextInspect: dIn(28), cycle: 12, manager: "李建国", status: "在用", note: "" }
    ];

    d.certs = [
      { id: uid(), name: "李建国", dept: "设备动力部", post: "设备主管", cert: "起重机械指挥证(Q1)", certNo: "TS2023110045", authority: "市市场监督管理局", issueDate: dAgo(700), expiry: dIn(760), note: "" },
      { id: uid(), name: "郑阳", dept: "设备动力部", post: "维修电工", cert: "低压电工作业证", certNo: "AQ2024050123", authority: "市应急管理局", issueDate: dAgo(400), expiry: dIn(45), note: "3 年复审" },
      { id: uid(), name: "吴涛", dept: "生产二部", post: "焊工", cert: "熔化焊接与热切割作业证", certNo: "AQ2023080087", authority: "市应急管理局", issueDate: dAgo(1100), expiry: dAgo(8), note: "复审逾期,已停止动火作业" },
      { id: uid(), name: "孙健", dept: "仓储物流部", post: "叉车司机", cert: "叉车司机证(N1)", certNo: "TS2024030211", authority: "市市场监督管理局", issueDate: dAgo(480), expiry: dIn(980), note: "" },
      { id: uid(), name: "周磊", dept: "生产一部", post: "行车工", cert: "起重机司机证(Q2)", certNo: "TS2022070156", authority: "市市场监督管理局", issueDate: dAgo(1400), expiry: dIn(60), note: "" },
      { id: uid(), name: "张道然", dept: "综合办公室", post: "EHS 管理员", cert: "安全生产管理人员证", certNo: "AQ2024110301", authority: "市应急管理局", issueDate: dAgo(240), expiry: dIn(855), note: "" },
      { id: uid(), name: "钱进", dept: "综合办公室", post: "行政主管", cert: "消防设施操作员(初级)", certNo: "XF2023040066", authority: "市消防救援支队", issueDate: dAgo(800), expiry: dIn(295), note: "" }
    ];

    const zones = ["一号车间", "二号车间", "原料仓库", "成品仓库", "办公楼", "危化品库"];
    d.fireAlarms = [
      { id: uid(), code: "YG-001", zone: "一号车间", name: "点型感烟探测器", spot: "东侧立柱 3 号", inspectDate: dAgo(345), validTo: dIn(20), note: "" },
      { id: uid(), code: "YG-002", zone: "一号车间", name: "点型感烟探测器", spot: "西侧立柱 8 号", inspectDate: dAgo(345), validTo: dIn(20), note: "" },
      { id: uid(), code: "YG-003", zone: "原料仓库", name: "点型感温探测器", spot: "库房中部", inspectDate: dAgo(200), validTo: dIn(165), note: "" },
      { id: uid(), code: "SB-001", zone: "一号车间", name: "手动报警按钮", spot: "东门内侧", inspectDate: dAgo(200), validTo: dIn(165), note: "" },
      { id: uid(), code: "SB-002", zone: "办公楼", name: "手动报警按钮", spot: "1F 大厅", inspectDate: dAgo(200), validTo: dIn(165), note: "" },
      { id: uid(), code: "SG-001", zone: "二号车间", name: "声光报警器", spot: "南墙中段", inspectDate: dAgo(140), validTo: dIn(225), note: "" },
      { id: uid(), code: "KR-001", zone: "危化品库", name: "可燃气体探测器", spot: "库内西北角", inspectDate: dAgo(80), validTo: dIn(285), note: "" },
      { id: uid(), code: "KR-002", zone: "危化品库", name: "可燃气体探测器", spot: "库内东南角", inspectDate: dAgo(80), validTo: dIn(285), note: "" }
    ];
    d.fireExts = [];
    for (let i = 1; i <= 10; i++) {
      const zone = zones[i % zones.length];
      const validTo = i === 3 ? dAgo(3) : i === 7 ? dIn(25) : dIn(120 + i * 30);
      d.fireExts.push({
        id: uid(),
        code: "MHQ-" + String(i).padStart(3, "0"),
        zone,
        name: i % 5 === 0 ? "推车式干粉灭火器 35kg" : "手提式干粉灭火器 4kg",
        floor: zone === "办公楼" ? (i % 2 ? "1F" : "2F") : "1F",
        spot: ["消火栓旁", "大门内侧", "配电箱旁", "通道口", "楼梯间"][i % 5],
        prodDate: dAgo(500 + i * 30),
        validTo,
        note: i === 3 ? "待换药" : ""
      });
    }

    d.reminders = [
      { id: "M1", name: "噪声岗位职业健康体检", cat: "职业健康", due: dIn(25), cycle: 12, owner: "赵倩" },
      { id: "M2", name: "半年度综合应急演练", cat: "应急演练", due: dIn(41), cycle: 6, owner: "" },
      { id: "M3", name: "新员工三级安全教育(7月入职)", cat: "培训复训", due: dIn(6), cycle: 0, owner: "" },
      { id: "M4", name: "雨污水外排口季度检测", cat: "环保监测", due: dIn(15), cycle: 3, owner: "钱进" }
    ];
    d.meta.demo = true;
    return d;
  }

  /* ================= 派生计算 ================= */
  function isOpen(hz) { return hz.status !== "已闭环"; }
  function isOverdue(hz) { return isOpen(hz) && hz.due && daysUntil(hz.due) < 0; }

  function inScopeHazards() {
    const dept = state.dashDept;
    return dept === "all" ? db.hazards : db.hazards.filter(x => x.dept === dept);
  }

  function buckets(range) {
    const t0 = today();
    const list = [];
    if (range === "7d") {
      for (let i = 6; i >= 0; i--) {
        const s = addDays(t0, -i);
        list.push({ label: (s.getMonth() + 1) + "-" + s.getDate(), from: s, to: s });
      }
      return { list, sub: "近 7 天 · 按日" };
    }
    if (range === "30d") {
      for (let i = 4; i >= 0; i--) {
        const from = addDays(t0, -(i * 6 + 5)), to = addDays(t0, -i * 6);
        list.push({ label: (from.getMonth() + 1) + "-" + from.getDate(), from, to });
      }
      return { list, sub: "近 30 天 · 每 6 天一档,标签为起始日" };
    }
    const months = range === "90d" ? 3 : 12;
    for (let i = months - 1; i >= 0; i--) {
      const from = new Date(t0.getFullYear(), t0.getMonth() - i, 1);
      const to = new Date(t0.getFullYear(), t0.getMonth() - i + 1, 0);
      list.push({ label: (from.getMonth() + 1) + "月", from, to });
    }
    return { list, sub: (range === "90d" ? "近 3 个月" : "近 12 个月") + " · 按月" };
  }

  function trendData(range) {
    const hz = inScopeHazards();
    const bk = buckets(range);
    const added = bk.list.map(b => hz.filter(x => { const f = parseD(x.found); return f >= b.from && f <= b.to; }).length);
    const fixed = bk.list.map(b => hz.filter(x => {
      if (!x.closed) return false;
      const c = parseD(x.closed);
      return c >= b.from && c <= b.to;
    }).length);
    return { labels: bk.list.map(b => b.label), added, fixed, sub: bk.sub + " · 新增 vs 已闭环" };
  }

  function rangeStats(range) {
    const hz = inScopeHazards();
    const from = buckets(range).list[0].from;
    const len = Math.round((today() - from) / DAY) + 1;
    const prevFrom = addDays(from, -len), prevTo = addDays(from, -1);
    const inR = hz.filter(x => parseD(x.found) >= from);
    const inPrev = hz.filter(x => { const f = parseD(x.found); return f >= prevFrom && f <= prevTo; });
    const rate = arr => arr.length ? Math.round(arr.filter(x => !isOpen(x)).length / arr.length * 1000) / 10 : null;
    return {
      added: inR.length, prevAdded: inPrev.length,
      rate: rate(inR), prevRate: rate(inPrev),
      open: hz.filter(isOpen).length,
      overdue: hz.filter(isOverdue).length
    };
  }

  // 全部到期类事项(设备检验 / 证书 / 消防器材 / 杂项提醒)统一口径
  function expiringSources() {
    const out = [];
    db.equipment.forEach(e => {
      if (e.status === "报废" || !e.nextInspect) return;
      out.push({ due: e.nextInspect, warn: WARN.equipment, cat: "特种设备", label: e.name + " 定期检验", meta: (e.place || "") + (e.useCert ? " · " + e.useCert : ""), view: "equipment" });
    });
    db.certs.forEach(c => {
      if (!c.expiry) return;
      out.push({ due: c.expiry, warn: WARN.cert, cat: "人员证书", label: c.name + " " + c.cert, meta: c.dept || "", view: "certs" });
    });
    db.fireAlarms.forEach(a => {
      if (!a.validTo) return;
      out.push({ due: a.validTo, warn: WARN.fire, cat: "消防器材", label: "报警器 " + a.code + " " + (a.name || ""), meta: a.zone || "", view: "fire", fire: true });
    });
    db.fireExts.forEach(x => {
      if (!x.validTo) return;
      out.push({ due: x.validTo, warn: WARN.fire, cat: "消防器材", label: "灭火器 " + x.code + " " + (x.name || ""), meta: x.zone || "", view: "fire", fire: true });
    });
    db.reminders.forEach(r => {
      out.push({ due: r.due, warn: WARN.remind, cat: r.cat, label: r.name, meta: r.owner || "", view: "reminders" });
    });
    return out;
  }
  function dueSoonOf(list) { return list.filter(x => daysUntil(x.due) <= x.warn).sort((a, b) => a.due < b.due ? -1 : 1); }

  /* ================= 全局状态 ================= */
  const state = {
    view: "dashboard",
    range: "12m",
    dashDept: "all",
    hzStatus: "all",
    hzDept: "all",
    hzSearch: "",
    hzShowAll: false,
    editHazard: null,
    editReminder: null,
    runTpl: null,
    fireTab: "alarms",
    eqSearch: "",
    certSearch: "",
    faSearch: "", faZone: "all",
    feSearch: "", feZone: "all",
    photoCtx: null,
    importSpec: null,
    importRows: null,
    syncData: null
  };

  /* ================= 视图切换 ================= */
  const RENDER = {};
  function switchView(v) {
    state.view = v;
    $$(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.view === v));
    $$(".view").forEach(s => s.classList.toggle("active", s.id === "view-" + v));
    (RENDER[v] || (() => {}))();
    renderNavBadges();
  }
  $$(".nav-item").forEach(b => b.addEventListener("click", () => switchView(b.dataset.view)));
  document.addEventListener("click", ev => {
    const go = ev.target.closest("[data-goto]");
    if (go) switchView(go.dataset.goto);
  });

  function renderNavBadges() {
    const overdueHz = db.hazards.filter(isOverdue).length;
    const src = expiringSources();
    const eq = dueSoonOf(src.filter(x => x.view === "equipment")).length;
    const ct = dueSoonOf(src.filter(x => x.view === "certs")).length;
    const fr = dueSoonOf(src.filter(x => x.view === "fire")).length;
    const rm = dueSoonOf(src.filter(x => x.view === "reminders")).length;
    setBadge("nav-badge-hazard", overdueHz);
    setBadge("nav-badge-equip", eq);
    setBadge("nav-badge-cert", ct);
    setBadge("nav-badge-fire", fr);
    setBadge("nav-badge-remind", rm);
    setBadge("nav-badge-todo", overdueHz + eq + ct + fr + rm + dueChecks().length);
  }
  function setBadge(id, n) {
    const b = byId(id);
    b.hidden = n === 0;
    b.textContent = n;
  }

  /* ================= 图表 ================= */
  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function niceScale(maxData) {
    maxData = Math.max(1, maxData);
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
    for (const s of steps) {
      const count = Math.ceil(maxData / s);
      if (count <= 5) return { step: s, max: s * count, count };
    }
    const s = Math.ceil(maxData / 500) * 100;
    return { step: s, max: s * 5, count: 5 };
  }

  function renderTrend() {
    const d = trendData(state.range);
    const wrap = byId("trend-chart");
    wrap.innerHTML = "";
    byId("trend-sub").textContent = d.sub;

    const W = 640, H = 240, pad = { t: 14, r: 56, b: 26, l: 36 };
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
    const n = d.labels.length;
    const scale = niceScale(Math.max(...d.added, ...d.fixed));
    const maxV = scale.max;
    const x = i => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = v => pad.t + ih - (v / maxV) * ih;

    const svg = el("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "隐患趋势折线图" }, wrap);

    for (let g = 0; g <= scale.count; g++) {
      const v = scale.step * g, gy = y(v);
      if (g > 0) el("line", { x1: pad.l, x2: W - pad.r, y1: gy, y2: gy, class: "gridline" }, svg);
      const t = el("text", { x: pad.l - 8, y: gy + 4, "text-anchor": "end", class: "tick-label" }, svg);
      t.textContent = String(v);
    }
    el("line", { x1: pad.l, x2: W - pad.r, y1: y(0), y2: y(0), class: "axisline" }, svg);

    const skip = Math.ceil(n / 12);
    d.labels.forEach((lb, i) => {
      if (i % skip !== 0 && i !== n - 1) return;
      const t = el("text", { x: x(i), y: H - 8, "text-anchor": "middle", class: "tick-label" }, svg);
      t.textContent = lb;
    });

    const series = [
      { cls: "s1", name: "新增隐患", vals: d.added },
      { cls: "s2", name: "已闭环", vals: d.fixed }
    ];
    series.forEach(s => {
      const pts = s.vals.map((v, i) => x(i) + "," + y(v)).join(" ");
      el("polygon", { points: pad.l + "," + y(0) + " " + pts + " " + x(n - 1) + "," + y(0), class: s.cls + "-fill", opacity: "0.1" }, svg);
      el("polyline", { points: pts, fill: "none", class: s.cls + "-line", "stroke-width": "2", "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
      el("circle", { cx: x(n - 1), cy: y(s.vals[n - 1]), r: 4, class: s.cls + "-fill surface-ring" }, svg);
    });

    // 末端直标:相距过近时以中点为轴分开,保持数值顺序
    const labelYs = series.map(s => y(s.vals[n - 1]));
    if (Math.abs(labelYs[0] - labelYs[1]) < 13) {
      const mid = (labelYs[0] + labelYs[1]) / 2;
      const hi = labelYs[0] <= labelYs[1] ? 0 : 1;
      labelYs[hi] = mid - 6.5;
      labelYs[1 - hi] = mid + 6.5;
    }
    series.forEach((s, k) => {
      const lbl = el("text", { x: x(n - 1) + 10, y: labelYs[k] + 4, class: "end-label" }, svg);
      lbl.textContent = String(s.vals[n - 1]);
    });

    // 悬停:十字线 + 提示框一次列出全部系列
    const cross = el("line", { y1: pad.t, y2: pad.t + ih, class: "crosshair", visibility: "hidden" }, svg);
    const dots = series.map(s => el("circle", { r: 4, class: s.cls + "-fill surface-ring", visibility: "hidden" }, svg));
    const tt = h("div", { class: "tooltip" });
    wrap.appendChild(tt);

    const hit = el("rect", { x: pad.l, y: pad.t, width: iw, height: ih, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", ev => {
      const box = svg.getBoundingClientRect();
      const sx = (ev.clientX - box.left) / box.width * W;
      let i = Math.round((sx - pad.l) / (iw / Math.max(1, n - 1)));
      i = Math.max(0, Math.min(n - 1, i));
      const cx = x(i);
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx);
      cross.setAttribute("visibility", "visible");
      series.forEach((s, k) => {
        dots[k].setAttribute("cx", cx);
        dots[k].setAttribute("cy", y(s.vals[i]));
        dots[k].setAttribute("visibility", "visible");
      });
      tt.innerHTML = "";
      tt.append(h("div", { class: "tt-title" }, d.labels[i]));
      series.forEach((s, k) => {
        tt.append(h("div", { class: "tt-row" },
          h("i", { class: "tt-key", style: "border-color:" + cssVar("--series-" + (k + 1)) }),
          h("span", { class: "tt-name" }, s.name),
          h("span", { class: "tt-val" }, s.vals[i])
        ));
      });
      tt.style.display = "block";
      const px = cx / W * box.width;
      const flip = px > box.width - 150;
      tt.style.left = flip ? "" : (px + 14) + "px";
      tt.style.right = flip ? (box.width - px + 14) + "px" : "";
      tt.style.top = Math.max(0, (ev.clientY - box.top) - 30) + "px";
    });
    hit.addEventListener("pointerleave", () => {
      cross.setAttribute("visibility", "hidden");
      dots.forEach(dt => dt.setAttribute("visibility", "hidden"));
      tt.style.display = "none";
    });
  }

  function renderTypeChart() {
    const wrap = byId("type-chart");
    wrap.innerHTML = "";
    const from = buckets(state.range).list[0].from;
    const hz = inScopeHazards().filter(x => parseD(x.found) >= from);
    if (!hz.length) {
      wrap.append(h("div", { class: "empty-chart" }, "当前范围内暂无隐患记录"));
      return;
    }
    const byType = {};
    hz.forEach(x => { const k = x.type || "其他"; byType[k] = (byType[k] || 0) + 1; });
    let items = Object.entries(byType).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    if (items.length > 6) {
      const rest = items.slice(5).reduce((s, x) => s + x.value, 0);
      items = items.slice(0, 5).concat({ name: "其他", value: rest });
    }

    const W = 320, rowH = 36, padL = 68, padR = 44, padT = 8;
    const H = padT + items.length * rowH + 4;
    const maxV = Math.max(...items.map(t => t.value));
    const iw = W - padL - padR;
    const svg = el("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "隐患类型分布条形图" }, wrap);
    el("line", { x1: padL, x2: padL, y1: padT, y2: H - 4, class: "axisline" }, svg);

    const tt = h("div", { class: "tooltip" });
    wrap.appendChild(tt);

    items.forEach((t, i) => {
      const cy = padT + i * rowH + rowH / 2;
      const w = Math.max(4, t.value / maxV * iw);
      const cat = el("text", { x: padL - 8, y: cy + 4, "text-anchor": "end", class: "bar-cat" }, svg);
      cat.textContent = t.name;
      const hgt = 16, y0 = cy - hgt / 2, r = 4;
      const bar = el("path", {
        d: "M" + padL + "," + y0 + " h" + (w - r) + " a" + r + "," + r + " 0 0 1 " + r + "," + r +
           " v" + (hgt - 2 * r) + " a" + r + "," + r + " 0 0 1 -" + r + "," + r + " h-" + (w - r) + " z",
        class: "bar-rect"
      }, svg);
      const val = el("text", { x: padL + w + 8, y: cy + 4, class: "bar-val" }, svg);
      val.textContent = String(t.value);
      const hit = el("rect", { x: 0, y: padT + i * rowH, width: W, height: rowH, fill: "transparent" }, svg);
      hit.addEventListener("pointerenter", () => bar.classList.add("lift"));
      hit.addEventListener("pointerleave", () => { bar.classList.remove("lift"); tt.style.display = "none"; });
      hit.addEventListener("pointermove", ev => {
        const box = svg.getBoundingClientRect();
        tt.innerHTML = "";
        tt.append(h("div", { class: "tt-title" }, t.name));
        tt.append(h("div", { class: "tt-row" }, h("span", { class: "tt-name" }, "隐患数"), h("span", { class: "tt-val" }, t.value)));
        tt.style.display = "block";
        tt.style.left = Math.min(ev.clientX - box.left + 14, box.width - 130) + "px";
        tt.style.top = Math.max(0, (ev.clientY - box.top) - 34) + "px";
      });
    });
  }

  /* ================= 工作台 ================= */
  function deltaSpan(cur, prev, upIsGood, unit) {
    if (prev == null || cur == null || (prev === 0 && cur === 0)) return h("span", {}, "—");
    const diff = Math.round((cur - prev) * 10) / 10;
    if (diff === 0) return h("span", {}, "持平");
    const up = diff > 0;
    const cls = up === upIsGood ? (up ? "up-good" : "down-good") : (up ? "up-bad" : "down-bad");
    return h("span", { class: cls }, (up ? "↑ " : "↓ ") + Math.abs(diff) + (unit || ""));
  }

  function renderKpis() {
    const s = rangeStats(state.range);
    const days = Math.max(0, Math.round((today() - parseD(db.meta.lastIncident)) / DAY));
    const row = byId("kpi-row");
    row.innerHTML = "";
    row.append(
      h("div", { class: "card kpi hero" },
        h("div", { class: "kpi-label" }, "安全运行天数"),
        h("div", { class: "kpi-value" }, days, h("span", { class: "unit" }, "天")),
        h("div", { class: "kpi-delta" }, "自 " + db.meta.lastIncident + " 起")
      ),
      h("div", { class: "card kpi" },
        h("div", { class: "kpi-label" }, "未闭环隐患"),
        h("div", { class: "kpi-value" }, s.open),
        h("div", { class: "kpi-delta" }, "全部未闭环,不受时间筛选影响")
      ),
      h("div", { class: "card kpi" + (s.overdue ? " alert" : "") },
        h("div", { class: "kpi-label" }, "其中已逾期"),
        h("div", { class: "kpi-value" }, s.overdue),
        h("div", { class: "kpi-delta" }, s.overdue ? "需优先处理" : "暂无逾期")
      ),
      h("div", { class: "card kpi" },
        h("div", { class: "kpi-label" }, "本期新增"),
        h("div", { class: "kpi-value" }, s.added),
        h("div", { class: "kpi-delta" }, deltaSpan(s.added, s.prevAdded, false), " 较上期")
      ),
      h("div", { class: "card kpi" },
        h("div", { class: "kpi-label" }, "本期整改率"),
        h("div", { class: "kpi-value" }, s.rate == null ? "—" : s.rate, s.rate == null ? "" : h("span", { class: "unit" }, "%")),
        h("div", { class: "kpi-delta" }, deltaSpan(s.rate, s.prevRate, true, "%"), " 较上期")
      )
    );
  }

  function dueTag(hz) {
    if (!hz.due) return h("span", { class: "due-tag ok" }, "—");
    const d = daysUntil(hz.due);
    if (!isOpen(hz)) return h("span", { class: "due-tag ok" }, hz.due);
    if (d < 0) return h("span", { class: "due-tag overdue" }, hz.due + " · 逾期 " + (-d) + " 天");
    if (d === 0) return h("span", { class: "due-tag soon" }, "今天到期");
    if (d <= 3) return h("span", { class: "due-tag soon" }, hz.due + " · 剩 " + d + " 天");
    return h("span", { class: "due-tag ok" }, hz.due);
  }
  function levelTag(level) { return h("span", { class: "level-tag " + (LEVEL_CLS[level] || "lv-warning") }, level || "一般"); }
  // 到期倒计时徽标(设备/证书/消防等通用)
  function daysBadge(dateStr, warn) {
    if (!dateStr) return h("span", { class: "due-tag ok" }, "—");
    const d = daysUntil(dateStr);
    if (d < 0) return h("span", { class: "due-tag overdue" }, "逾期 " + (-d) + " 天");
    if (d === 0) return h("span", { class: "due-tag overdue" }, "今天到期");
    if (d <= warn) return h("span", { class: "due-tag soon" }, d + " 天");
    return h("span", { class: "due-tag ok" }, d + " 天");
  }

  function hazardAction(hz, compact) {
    const btns = [];
    if (hz.status === "待整改") btns.push(h("button", { class: "btn sm", onclick: () => setStatus(hz, "整改中") }, "开始整改"));
    if (isOpen(hz)) btns.push(h("button", { class: "btn sm primary", onclick: () => setStatus(hz, "已闭环") }, "闭环"));
    if (!compact) {
      btns.push(h("button", { class: "btn sm", onclick: () => editHazard(hz) }, "编辑"));
      btns.push(h("button", { class: "btn sm danger", onclick: () => removeHazard(hz) }, "删除"));
    }
    return btns;
  }
  function setStatus(hz, st) {
    hz.status = st;
    hz.closed = st === "已闭环" ? todayStr() : null;
    save();
    rerenderCurrent();
    renderNavBadges();
    toast(st === "已闭环" ? "已闭环:" + hz.id : "已标记整改中");
  }
  function removeHazard(hz) {
    if (!confirm("确定删除隐患 " + hz.id + "?\n" + hz.desc)) return;
    ["photoBefore", "photoAfter"].forEach(k => { if (hz[k]) photoDB.del(hz[k]).catch(() => {}); });
    db.hazards = db.hazards.filter(x => x !== hz);
    save();
    rerenderCurrent();
    renderNavBadges();
    toast("已删除 " + hz.id);
  }

  function renderUrgent() {
    const tbody = $("#urgent-table tbody");
    tbody.innerHTML = "";
    const list = db.hazards.filter(isOpen).sort((a, b) => a.due < b.due ? -1 : 1).slice(0, 6);
    if (!list.length) {
      tbody.append(h("tr", { class: "empty-row" }, h("td", { colspan: "5" }, "没有未闭环的隐患")));
      return;
    }
    list.forEach(hz => {
      tbody.append(h("tr", {},
        h("td", { class: "desc-cell" }, hz.desc),
        h("td", {}, hz.area || "—"),
        h("td", {}, levelTag(hz.level)),
        h("td", {}, dueTag(hz)),
        h("td", { class: "actions" }, hazardAction(hz, true))
      ));
    });
  }

  function renderRiskDist() {
    const list = byId("risk-list");
    list.innerHTML = "";
    const open = db.hazards.filter(isOpen);
    byId("risk-total").textContent = open.length;
    const max = Math.max(1, ...LEVELS.map(lv => open.filter(x => x.level === lv).length));
    LEVELS.forEach(lv => {
      const count = open.filter(x => x.level === lv).length;
      list.append(h("div", { class: "risk-row" },
        iconSvg(LEVEL_ICON[lv], LEVEL_COLOR[lv], "risk-icon"),
        h("span", { class: "risk-name" }, lv),
        h("span", { class: "risk-meter", style: "background:var(" + LEVEL_TRACK[lv] + ")" },
          h("i", { style: "width:" + (count / max * 100).toFixed(1) + "%;background:var(" + LEVEL_COLOR[lv] + ")" })),
        h("span", { class: "risk-count" }, count)
      ));
    });
  }

  function dueChecks() {
    return db.checkTpls.filter(t => {
      const recs = db.checkRecs.filter(r => r.tplId === t.id);
      if (!recs.length) return true;
      const last = recs.reduce((m, r) => r.date > m ? r.date : m, "0000");
      return Math.round((today() - parseD(last)) / DAY) >= FREQ_DAYS[t.freq];
    });
  }

  function renderTodos() {
    const ul = byId("todo-list");
    ul.innerHTML = "";
    const items = [];
    const overdue = db.hazards.filter(isOverdue);
    if (overdue.length) items.push({
      icon: "octagon", color: "--critical",
      text: "处理逾期隐患 " + overdue.length + " 项",
      meta: "最早期限 " + overdue.reduce((m, x) => x.due < m ? x.due : m, "9999-99-99"),
      due: "逾期", overdue: true, view: "hazards",
      act: () => { state.hzStatus = "overdue"; }
    });
    const dueSoonHz = db.hazards.filter(x => isOpen(x) && x.due && daysUntil(x.due) >= 0 && daysUntil(x.due) <= 1);
    if (dueSoonHz.length) items.push({
      icon: "triangle", color: "--serious",
      text: "今明两天到期隐患 " + dueSoonHz.length + " 项",
      meta: "抓紧催办整改", due: "紧急", view: "hazards",
      act: () => { state.hzStatus = "open"; }
    });
    dueChecks().forEach(t => items.push({
      icon: "diamond", color: "--warning",
      text: "执行『" + t.name + "』",
      meta: "每" + t.freq + "一次,已到检查时间", due: "待检", view: "checks"
    }));

    const src = dueSoonOf(expiringSources());
    const fire = src.filter(x => x.fire);
    const rest = src.filter(x => !x.fire);
    rest.forEach(x => {
      const d = daysUntil(x.due);
      items.push({
        icon: d < 0 ? "octagon" : "clock", color: d < 0 ? "--critical" : "--warning",
        text: x.label, meta: x.cat + (x.meta ? " · " + x.meta : ""),
        due: d < 0 ? "逾期 " + (-d) + " 天" : d === 0 ? "今天" : d + " 天后",
        overdue: d < 0, view: x.view
      });
    });
    if (fire.length > 2) {
      const worst = Math.min(...fire.map(x => daysUntil(x.due)));
      items.push({
        icon: worst < 0 ? "octagon" : "clock", color: worst < 0 ? "--critical" : "--warning",
        text: "消防器材 " + fire.length + " 个即将到期/已过期",
        meta: "报警器与灭火器,建议整批安排检测", due: worst < 0 ? "含逾期" : "30 天内",
        overdue: worst < 0, view: "fire"
      });
    } else {
      fire.forEach(x => {
        const d = daysUntil(x.due);
        items.push({
          icon: d < 0 ? "octagon" : "clock", color: d < 0 ? "--critical" : "--warning",
          text: x.label, meta: x.cat + (x.meta ? " · " + x.meta : ""),
          due: d < 0 ? "逾期 " + (-d) + " 天" : d === 0 ? "今天" : d + " 天后",
          overdue: d < 0, view: x.view
        });
      });
    }

    if (!items.length) {
      ul.append(h("li", {}, iconSvg("circle", "--good", "t-icon"), h("div", {}, h("div", { class: "t-text" }, "今日无待办,一切正常"))));
      return;
    }
    items.slice(0, 8).forEach(it => {
      ul.append(h("li", { onclick: () => { if (it.act) it.act(); switchView(it.view); } },
        iconSvg(it.icon, it.color, "t-icon"),
        h("div", {}, h("div", { class: "t-text" }, it.text), h("div", { class: "t-meta" }, it.meta)),
        h("span", { class: "t-due" + (it.overdue ? " overdue" : "") }, it.due)
      ));
    });
    if (items.length > 8) {
      ul.append(h("li", { onclick: () => switchView("reminders") },
        iconSvg("clock", "--warning", "t-icon"),
        h("div", {}, h("div", { class: "t-text" }, "还有 " + (items.length - 8) + " 项,见各模块角标"))));
    }
  }

  RENDER.dashboard = function () {
    byId("demo-banner").hidden = !db.meta.demo;
    const sel = byId("dash-dept");
    sel.innerHTML = "";
    sel.append(h("option", { value: "all" }, "全部部门"));
    db.depts.forEach(dp => sel.append(h("option", { value: dp }, dp)));
    sel.value = state.dashDept === "all" || db.depts.includes(state.dashDept) ? state.dashDept : "all";
    renderKpis();
    renderTrend();
    renderTypeChart();
    renderUrgent();
    renderRiskDist();
    renderTodos();
  };

  byId("range-seg").addEventListener("click", ev => {
    const btn = ev.target.closest("button[data-range]");
    if (!btn) return;
    $("#range-seg .on").classList.remove("on");
    btn.classList.add("on");
    state.range = btn.dataset.range;
    renderKpis(); renderTrend(); renderTypeChart();
  });
  byId("dash-dept").addEventListener("change", ev => {
    state.dashDept = ev.target.value;
    renderKpis(); renderTrend(); renderTypeChart();
  });
  byId("quick-add-btn").addEventListener("click", () => {
    switchView("hazards");
    byId("hf-desc").focus();
  });
  byId("goto-settings-btn").addEventListener("click", () => switchView("settings"));

  /* ================= 隐患管理 ================= */
  function fillSelect(sel, options, withAll) {
    const cur = sel.value;
    sel.innerHTML = "";
    if (withAll) sel.append(h("option", { value: "all" }, withAll));
    options.forEach(o => sel.append(h("option", { value: o }, o)));
    if (cur && (cur === "all" || options.includes(cur))) sel.value = cur;
  }
  function fillDatalist(id, values) {
    const dl = byId(id);
    dl.innerHTML = "";
    [...new Set(values.filter(Boolean))].forEach(v => dl.append(h("option", { value: v })));
  }

  let dueDirty = false;
  function autoDue() {
    if (dueDirty) return;
    const found = byId("hf-found").value || todayStr();
    byId("hf-due").value = fmt(addDays(parseD(found), LEVEL_DUE[byId("hf-level").value]));
  }
  byId("hf-level").addEventListener("change", autoDue);
  byId("hf-found").addEventListener("change", autoDue);
  byId("hf-due").addEventListener("input", () => { dueDirty = true; });

  function resetHazardForm() {
    state.editHazard = null;
    dueDirty = false;
    byId("hazard-form").reset();
    byId("hf-found").value = todayStr();
    autoDue();
    byId("hazard-form-title").textContent = "快速录入";
    byId("hf-submit").textContent = "保存";
    byId("hf-cancel").hidden = true;
  }
  function editHazard(hz) {
    switchView("hazards");
    state.editHazard = hz;
    dueDirty = true;
    byId("hf-desc").value = hz.desc;
    byId("hf-area").value = hz.area || "";
    byId("hf-type").value = hz.type || "其他";
    byId("hf-dept").value = hz.dept || db.depts[0];
    byId("hf-level").value = hz.level || "一般";
    byId("hf-reporter").value = hz.reporter || "";
    byId("hf-owner").value = hz.owner || "";
    byId("hf-found").value = hz.found;
    byId("hf-due").value = hz.due || "";
    byId("hf-note").value = hz.note || "";
    byId("hazard-form-title").textContent = "编辑 " + hz.id;
    byId("hf-submit").textContent = "保存修改";
    byId("hf-cancel").hidden = false;
    byId("hf-desc").focus();
  }
  byId("hf-cancel").addEventListener("click", resetHazardForm);

  byId("hazard-form").addEventListener("submit", ev => {
    ev.preventDefault();
    const data = {
      desc: byId("hf-desc").value.trim(),
      area: byId("hf-area").value.trim(),
      type: byId("hf-type").value,
      dept: byId("hf-dept").value,
      level: byId("hf-level").value,
      reporter: byId("hf-reporter").value.trim(),
      owner: byId("hf-owner").value.trim(),
      found: byId("hf-found").value || todayStr(),
      due: byId("hf-due").value || fmt(addDays(today(), LEVEL_DUE[byId("hf-level").value])),
      note: byId("hf-note").value.trim()
    };
    if (!data.desc) return;
    if (state.editHazard) {
      Object.assign(state.editHazard, data);
      toast("已更新 " + state.editHazard.id);
    } else {
      const hz = Object.assign({ id: nextHazardId(), status: "待整改", closed: null, source: "日常上报", photoBefore: null, photoAfter: null }, data);
      db.hazards.push(hz);
      toast("已录入,编号 " + hz.id);
    }
    save();
    resetHazardForm();
    renderHazardTable();
    renderNavBadges();
  });

  function hazardFiltered() {
    const q = state.hzSearch.trim().toLowerCase();
    return db.hazards.filter(hz => {
      if (state.hzStatus === "open" && !isOpen(hz)) return false;
      if (state.hzStatus === "overdue" && !isOverdue(hz)) return false;
      if (state.hzStatus === "closed" && isOpen(hz)) return false;
      if (state.hzDept !== "all" && hz.dept !== state.hzDept) return false;
      if (q && !(hz.desc + hz.id + (hz.owner || "") + (hz.reporter || "") + (hz.area || "")).toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function statusBadge(hz) {
    if (hz.status === "已闭环") return h("span", { class: "badge b-good" }, iconSvg("circle", "--good"), "已闭环");
    if (isOverdue(hz)) return h("span", { class: "badge b-critical" }, iconSvg("octagon", "--critical"), "逾期未闭环");
    if (hz.status === "整改中") return h("span", { class: "badge b-warning" }, iconSvg("diamond", "--warning"), "整改中");
    return h("span", { class: "badge b-critical" }, iconSvg("triangle", "--critical"), "待整改");
  }

  function renderHazardTable() {
    const tbody = $("#hazard-table tbody");
    tbody.innerHTML = "";
    let list = hazardFiltered().sort((a, b) => {
      const ao = isOpen(a), bo = isOpen(b);
      if (ao !== bo) return ao ? -1 : 1;
      if (ao) return (a.due || "9999") < (b.due || "9999") ? -1 : 1;
      return (b.closed || "") < (a.closed || "") ? -1 : 1;
    });
    byId("hazard-count").textContent = "共 " + list.length + " 条";
    const CAP = 30;
    byId("hz-more-wrap").hidden = state.hzShowAll || list.length <= CAP;
    if (!state.hzShowAll && list.length > CAP) list = list.slice(0, CAP);
    if (!list.length) {
      tbody.append(h("tr", { class: "empty-row" }, h("td", { colspan: "14" }, "没有符合条件的记录")));
      return;
    }
    list.forEach(hz => {
      const tr = h("tr", {},
        h("td", { class: "num" }, hz.id),
        h("td", {}, hz.area || "—"),
        h("td", { class: "desc-cell" }, hz.desc),
        h("td", {}, hz.reporter || "—"),
        h("td", {}),
        h("td", { class: "num" }, hz.found),
        h("td", {}, hz.owner || "—"),
        h("td", {}, statusBadge(hz)),
        h("td", { class: "note-cell" }, hz.note || "—"),
        h("td", {}),
        h("td", {}, dueTag(hz)),
        h("td", { class: "num" }, hz.closed || "—"),
        h("td", {}, levelTag(hz.level)),
        h("td", { class: "actions" }, hazardAction(hz, false))
      );
      tr.children[4].append(photoCell(hz, "photoBefore"));
      tr.children[9].append(photoCell(hz, "photoAfter"));
      tbody.append(tr);
    });
  }

  RENDER.hazards = function () {
    fillSelect(byId("hf-type"), db.types);
    fillSelect(byId("hf-dept"), db.depts);
    fillSelect(byId("hf-level"), LEVELS);
    fillSelect(byId("hz-dept"), db.depts, "全部部门");
    byId("hz-dept").value = state.hzDept;
    byId("hz-search").value = state.hzSearch;
    $$("#hz-status-seg button").forEach(b => b.classList.toggle("on", b.dataset.st === state.hzStatus));
    fillDatalist("owner-list", db.hazards.map(x => x.owner));
    fillDatalist("reporter-list", db.hazards.map(x => x.reporter));
    fillDatalist("area-list", db.hazards.map(x => x.area));
    if (!byId("hf-found").value) { byId("hf-found").value = todayStr(); autoDue(); }
    renderHazardTable();
  };

  byId("hz-status-seg").addEventListener("click", ev => {
    const btn = ev.target.closest("button[data-st]");
    if (!btn) return;
    state.hzStatus = btn.dataset.st;
    state.hzShowAll = false;
    $$("#hz-status-seg button").forEach(b => b.classList.toggle("on", b === btn));
    renderHazardTable();
  });
  byId("hz-dept").addEventListener("change", ev => { state.hzDept = ev.target.value; renderHazardTable(); });
  byId("hz-search").addEventListener("input", ev => { state.hzSearch = ev.target.value; renderHazardTable(); });
  byId("hz-more").addEventListener("click", () => { state.hzShowAll = true; renderHazardTable(); });

  byId("global-search").addEventListener("keydown", ev => {
    if (ev.key !== "Enter") return;
    state.hzSearch = ev.target.value;
    state.hzStatus = "all";
    switchView("hazards");
  });

  /* ================= 现场检查 ================= */
  function tplLastRun(t) {
    const recs = db.checkRecs.filter(r => r.tplId === t.id);
    return recs.length ? recs.reduce((m, r) => r.date > m ? r.date : m, "0000") : null;
  }

  function renderTplGrid() {
    const grid = byId("tpl-grid");
    grid.innerHTML = "";
    if (!db.checkTpls.length) {
      grid.append(h("div", { class: "card" }, h("p", { class: "form-hint" }, "还没有检查模板,先在下方创建一个吧。")));
    }
    db.checkTpls.forEach(t => {
      const last = tplLastRun(t);
      const overdue = !last || Math.round((today() - parseD(last)) / DAY) >= FREQ_DAYS[t.freq];
      grid.append(h("div", { class: "card tpl-card" },
        h("div", {}, h("span", { class: "tpl-name" }, t.name), h("span", { class: "freq-tag" }, "每" + t.freq)),
        h("div", { class: "tpl-meta" }, t.items.length + " 个检查项 · 默认部门:" + t.dept),
        h("div", { class: "tpl-meta" },
          last ? "上次检查:" + last + " " : "尚未检查过 ",
          overdue ? h("span", { class: "due-tag soon" }, "· 待检") : h("span", { class: "due-tag ok" }, "· 已按时")
        ),
        h("div", { class: "tpl-actions" },
          h("button", { class: "btn sm primary", onclick: () => startRun(t) }, "开始检查"),
          h("button", { class: "btn sm danger", onclick: () => {
            if (!confirm("删除模板『" + t.name + "』?已有的检查记录会保留。")) return;
            db.checkTpls = db.checkTpls.filter(x => x !== t);
            save(); renderTplGrid(); renderNavBadges();
          } }, "删除")
        )
      ));
    });
  }

  function renderCheckRecs() {
    const tbody = $("#check-rec-table tbody");
    tbody.innerHTML = "";
    const recs = [...db.checkRecs].sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 10);
    byId("check-rec-count").textContent = "共 " + db.checkRecs.length + " 次,显示最近 " + recs.length + " 次";
    if (!recs.length) {
      tbody.append(h("tr", { class: "empty-row" }, h("td", { colspan: "5" }, "暂无检查记录")));
      return;
    }
    recs.forEach(r => {
      tbody.append(h("tr", {},
        h("td", { class: "num" }, r.date),
        h("td", {}, r.tplName),
        h("td", { class: "num" }, r.total),
        h("td", { class: "num" }, r.passed),
        h("td", {}, r.issues ? h("span", { class: "due-tag overdue" }, r.issues + " 项,已转隐患") : h("span", { class: "due-tag ok" }, "无"))
      ));
    });
  }

  function startRun(tpl) {
    state.runTpl = tpl;
    byId("check-home").hidden = true;
    byId("check-run").hidden = false;
    byId("run-title").textContent = tpl.name;
    byId("run-sub").textContent = todayStr() + " · 共 " + tpl.items.length + " 项";
    fillSelect(byId("run-dept"), db.depts);
    byId("run-dept").value = tpl.dept;
    const box = byId("run-items");
    box.innerHTML = "";
    tpl.items.forEach((item, idx) => {
      const row = h("div", { class: "check-item", "data-idx": idx },
        h("span", { class: "ci-name" }, (idx + 1) + ". " + item),
        h("div", { class: "toggle" },
          h("button", { type: "button", class: "on-pass", "data-v": "pass" }, "合格"),
          h("button", { type: "button", "data-v": "fail" }, "不合格")
        ),
        h("div", { class: "ci-extra" },
          h("input", { type: "text", placeholder: "问题描述(留空则用检查项内容)" }),
          h("select", { class: "ci-level" }, ...LEVELS.map(lv => {
            const o = h("option", { value: lv }, lv);
            if (lv === "一般") o.selected = true;
            return o;
          })),
          h("input", { type: "text", class: "ci-owner", placeholder: "责任人", style: "max-width:120px" })
        )
      );
      row.querySelector(".toggle").addEventListener("click", ev => {
        const b = ev.target.closest("button");
        if (!b) return;
        const fail = b.dataset.v === "fail";
        row.classList.toggle("failed", fail);
        row.querySelectorAll(".toggle button").forEach(x => { x.className = ""; });
        b.className = fail ? "on-fail" : "on-pass";
      });
      box.append(row);
    });
  }
  function exitRun() {
    state.runTpl = null;
    byId("check-run").hidden = true;
    byId("check-home").hidden = false;
    renderTplGrid();
    renderCheckRecs();
    renderNavBadges();
  }
  byId("run-cancel").addEventListener("click", exitRun);

  byId("run-submit").addEventListener("click", () => {
    const tpl = state.runTpl;
    if (!tpl) return;
    let issues = 0;
    $$("#run-items .check-item").forEach(row => {
      if (!row.classList.contains("failed")) return;
      issues++;
      const idx = Number(row.dataset.idx);
      const desc = row.querySelector(".ci-extra input").value.trim() || (tpl.name + ":" + tpl.items[idx]);
      const level = row.querySelector(".ci-level").value;
      db.hazards.push({
        id: nextHazardId(),
        desc, area: "", type: guessType(tpl.name), dept: byId("run-dept").value, level,
        reporter: db.meta.userName || "现场检查",
        owner: row.querySelector(".ci-owner").value.trim(), note: "",
        found: todayStr(), due: fmt(addDays(today(), LEVEL_DUE[level])),
        status: "待整改", closed: null, source: "现场检查",
        photoBefore: null, photoAfter: null
      });
    });
    db.checkRecs.push({
      id: "R" + Date.now(),
      tplId: tpl.id, tplName: tpl.name, date: todayStr(),
      total: tpl.items.length, passed: tpl.items.length - issues, issues
    });
    save();
    exitRun();
    toast(issues ? "检查完成,自动生成 " + issues + " 条隐患" : "检查完成,全部合格");
  });

  function guessType(name) {
    if (name.includes("消防")) return "消防设施";
    if (name.includes("危化") || name.includes("化学")) return "危化品";
    if (name.includes("特种") || name.includes("设备")) return "机械设备";
    return db.types.includes("其他") ? "其他" : db.types[db.types.length - 1];
  }

  byId("tpl-form").addEventListener("submit", ev => {
    ev.preventDefault();
    const items = byId("tf-items").value.split("\n").map(s => s.trim()).filter(Boolean);
    if (!items.length) return;
    db.checkTpls.push({
      id: "T" + Date.now(),
      name: byId("tf-name").value.trim(),
      freq: byId("tf-freq").value,
      dept: byId("tf-dept").value,
      items
    });
    save();
    byId("tpl-form").reset();
    renderTplGrid();
    renderNavBadges();
    toast("模板已创建");
  });

  RENDER.checks = function () {
    fillSelect(byId("tf-dept"), db.depts);
    byId("check-run").hidden = true;
    byId("check-home").hidden = false;
    renderTplGrid();
    renderCheckRecs();
  };

  /* ================= 通用增删改表单 ================= */
  function wireCrud(cfg) {
    const st = { editing: null };
    const read = () => {
      const d = {};
      for (const [f, id] of Object.entries(cfg.map)) {
        const input = byId(id);
        d[f] = (cfg.num || []).includes(f) ? (Number(input.value) || 0) : input.value.trim();
      }
      return d;
    };
    const reset = () => {
      st.editing = null;
      byId(cfg.form).reset();
      if (cfg.onReset) cfg.onReset();
      byId(cfg.title).textContent = cfg.addTitle;
      byId(cfg.submit).textContent = "保存";
      byId(cfg.cancel).hidden = true;
    };
    const edit = rec => {
      st.editing = rec;
      for (const [f, id] of Object.entries(cfg.map)) byId(id).value = rec[f] == null ? "" : rec[f];
      byId(cfg.title).textContent = cfg.editTitle;
      byId(cfg.submit).textContent = "保存修改";
      byId(cfg.cancel).hidden = false;
      byId(Object.values(cfg.map)[0]).focus();
    };
    byId(cfg.form).addEventListener("submit", ev => {
      ev.preventDefault();
      const data = read();
      if (cfg.valid && !cfg.valid(data)) return;
      if (st.editing) {
        Object.assign(st.editing, data);
        toast("已更新");
      } else {
        cfg.coll().push(Object.assign({ id: uid() }, cfg.extra ? cfg.extra() : {}, data));
        toast("已保存");
      }
      save();
      reset();
      cfg.render();
      renderNavBadges();
    });
    byId(cfg.cancel).addEventListener("click", reset);
    return { edit, reset };
  }
  function matchQ(q, ...vals) {
    if (!q) return true;
    return vals.join(" ").toLowerCase().includes(q.toLowerCase());
  }
  function delRow(coll, setColl, rec, label, render) {
    if (!confirm("删除" + label + "?")) return;
    setColl(coll().filter(x => x !== rec));
    save();
    render();
    renderNavBadges();
    toast("已删除");
  }

  /* ================= 特种设备 ================= */
  const eqCrud = wireCrud({
    form: "eq-form", title: "eq-form-title", submit: "ef-submit", cancel: "ef-cancel",
    addTitle: "新增设备", editTitle: "编辑设备",
    map: { name: "ef-name", applyNo: "ef-applyNo", regCode: "ef-regCode", useCert: "ef-useCert", kind: "ef-kind", cat: "ef-cat", unit: "ef-unit", place: "ef-place", lastInspect: "ef-lastInspect", nextInspect: "ef-nextInspect", cycle: "ef-cycle", manager: "ef-manager", status: "ef-status", note: "ef-note" },
    num: ["cycle"],
    valid: d => !!d.name,
    coll: () => db.equipment,
    render: renderEquipTable,
    onReset: () => { byId("ef-cycle").value = 12; byId("ef-status").value = "在用"; }
  });

  function equipDone(e) {
    e.lastInspect = todayStr();
    e.nextInspect = fmt(addMonths(today(), e.cycle || 12));
    save();
    renderEquipTable();
    renderNavBadges();
    toast("已记录检验,下次检验 " + e.nextInspect);
  }

  function renderEquipTable() {
    const tbody = $("#eq-table tbody");
    tbody.innerHTML = "";
    const list = db.equipment
      .filter(e => matchQ(state.eqSearch, e.name, e.useCert, e.regCode, e.place, e.applyNo))
      .sort((a, b) => (a.nextInspect || "9999") < (b.nextInspect || "9999") ? -1 : 1);
    byId("eq-count").textContent = "共 " + list.length + " 台";
    if (!list.length) {
      tbody.append(h("tr", { class: "empty-row" }, h("td", { colspan: "12" }, "暂无设备,可手工录入或导入 Excel")));
      return;
    }
    list.forEach(e => {
      tbody.append(h("tr", {},
        h("td", { class: "num" }, e.applyNo || "—"),
        h("td", { class: "num" }, e.regCode || "—"),
        h("td", { class: "num" }, e.useCert || "—"),
        h("td", { class: "desc-cell" }, e.name),
        h("td", {}, e.kind || "—"),
        h("td", {}, e.cat || "—"),
        h("td", {}, e.unit || "—"),
        h("td", {}, e.place || "—"),
        h("td", { class: "num" }, e.nextInspect || "—"),
        h("td", {}, e.status === "报废" ? h("span", { class: "due-tag ok" }, "—") : daysBadge(e.nextInspect, WARN.equipment)),
        h("td", {}, e.status || "在用"),
        h("td", { class: "actions" },
          h("button", { class: "btn sm primary", onclick: () => equipDone(e) }, "完成检验"),
          h("button", { class: "btn sm", onclick: () => eqCrud.edit(e) }, "编辑"),
          h("button", { class: "btn sm danger", onclick: () => delRow(() => db.equipment, v => db.equipment = v, e, "设备『" + e.name + "』", renderEquipTable) }, "删除")
        )
      ));
    });
  }
  byId("eq-search").addEventListener("input", ev => { state.eqSearch = ev.target.value; renderEquipTable(); });
  RENDER.equipment = renderEquipTable;

  /* ================= 人员证书 ================= */
  const certCrud = wireCrud({
    form: "cert-form", title: "cf-form-title", submit: "cf-submit", cancel: "cf-cancel",
    addTitle: "新增证书", editTitle: "编辑证书",
    map: { name: "cf-name", dept: "cf-dept", post: "cf-post", cert: "cf-cert", certNo: "cf-certNo", authority: "cf-authority", issueDate: "cf-issueDate", expiry: "cf-expiry", note: "cf-note" },
    valid: d => !!d.name && !!d.cert && !!d.expiry,
    coll: () => db.certs,
    render: renderCertTable
  });

  function renderCertTable() {
    const tbody = $("#cert-table tbody");
    tbody.innerHTML = "";
    const list = db.certs
      .filter(c => matchQ(state.certSearch, c.name, c.cert, c.dept, c.certNo))
      .sort((a, b) => (a.expiry || "9999") < (b.expiry || "9999") ? -1 : 1);
    byId("cert-count").textContent = "共 " + list.length + " 本";
    if (!list.length) {
      tbody.append(h("tr", { class: "empty-row" }, h("td", { colspan: "11" }, "暂无证书,可手工录入或导入 Excel")));
      return;
    }
    list.forEach((c, i) => {
      tbody.append(h("tr", {},
        h("td", { class: "num" }, i + 1),
        h("td", {}, c.name),
        h("td", {}, c.dept || "—"),
        h("td", {}, c.post || "—"),
        h("td", { class: "desc-cell" }, c.cert),
        h("td", { class: "num" }, c.certNo || "—"),
        h("td", {}, c.authority || "—"),
        h("td", { class: "num" }, c.issueDate || "—"),
        h("td", { class: "num" }, c.expiry || "—"),
        h("td", {}, daysBadge(c.expiry, WARN.cert)),
        h("td", { class: "actions" },
          h("button", { class: "btn sm", onclick: () => certCrud.edit(c) }, "编辑"),
          h("button", { class: "btn sm danger", onclick: () => delRow(() => db.certs, v => db.certs = v, c, "证书『" + c.name + " " + c.cert + "』", renderCertTable) }, "删除")
        )
      ));
    });
  }
  byId("cert-search").addEventListener("input", ev => { state.certSearch = ev.target.value; renderCertTable(); });
  RENDER.certs = function () {
    fillDatalist("cert-dept-list", db.depts.concat(db.certs.map(c => c.dept)));
    renderCertTable();
  };

  /* ================= 消防器材 ================= */
  const faCrud = wireCrud({
    form: "fa-form", title: "fa-form-title", submit: "fa-submit", cancel: "fa-cancel",
    addTitle: "新增报警器", editTitle: "编辑报警器",
    map: { code: "fa-code", zone: "fa-zone", name: "fa-name", spot: "fa-spot", inspectDate: "fa-inspectDate", validTo: "fa-validTo" },
    valid: d => !!d.code && !!d.validTo,
    coll: () => db.fireAlarms,
    render: renderFireTables
  });
  const feCrud = wireCrud({
    form: "fe-form", title: "fe-form-title", submit: "fe-submit", cancel: "fe-cancel",
    addTitle: "新增灭火器", editTitle: "编辑灭火器",
    map: { code: "fe-code", zone: "fe-zone", name: "fe-name", floor: "fe-floor", spot: "fe-spot", prodDate: "fe-prodDate", validTo: "fe-validTo" },
    valid: d => !!d.code && !!d.validTo,
    coll: () => db.fireExts,
    render: renderFireTables
  });

  function fireRenew(rec, isAlarm) {
    rec.validTo = fmt(addMonths(parseD(rec.validTo) > today() ? parseD(rec.validTo) : today(), 12));
    if (isAlarm) rec.inspectDate = todayStr();
    save();
    renderFireTables();
    renderNavBadges();
    toast("已顺延至 " + rec.validTo);
  }

  function zoneOptions(sel, list, cur) {
    const zones = [...new Set(list.map(x => x.zone).filter(Boolean))];
    sel.innerHTML = "";
    sel.append(h("option", { value: "all" }, "全部区位"));
    zones.forEach(z => sel.append(h("option", { value: z }, z)));
    sel.value = cur === "all" || zones.includes(cur) ? cur : "all";
  }

  function renderFireTables() {
    // 报警器
    const faBody = $("#fa-table tbody");
    faBody.innerHTML = "";
    zoneOptions(byId("fa-zone-filter"), db.fireAlarms, state.faZone);
    const fa = db.fireAlarms
      .filter(a => (state.faZone === "all" || a.zone === state.faZone) && matchQ(state.faSearch, a.code, a.name, a.spot))
      .sort((a, b) => (a.validTo || "9999") < (b.validTo || "9999") ? -1 : 1);
    byId("fa-count").textContent = "共 " + fa.length + " 个";
    if (!fa.length) {
      faBody.append(h("tr", { class: "empty-row" }, h("td", { colspan: "9" }, "暂无报警器,可手工录入或导入 Excel")));
    }
    fa.forEach((a, i) => {
      faBody.append(h("tr", {},
        h("td", { class: "num" }, i + 1),
        h("td", { class: "num" }, a.code),
        h("td", {}, a.zone || "—"),
        h("td", {}, a.name || "—"),
        h("td", {}, a.spot || "—"),
        h("td", { class: "num" }, a.inspectDate || "—"),
        h("td", { class: "num" }, a.validTo || "—"),
        h("td", {}, daysBadge(a.validTo, WARN.fire)),
        h("td", { class: "actions" },
          h("button", { class: "btn sm primary", onclick: () => fireRenew(a, true) }, "完成检验"),
          h("button", { class: "btn sm", onclick: () => faCrud.edit(a) }, "编辑"),
          h("button", { class: "btn sm danger", onclick: () => delRow(() => db.fireAlarms, v => db.fireAlarms = v, a, "报警器 " + a.code, renderFireTables) }, "删除")
        )
      ));
    });
    // 灭火器
    const feBody = $("#fe-table tbody");
    feBody.innerHTML = "";
    zoneOptions(byId("fe-zone-filter"), db.fireExts, state.feZone);
    const fe = db.fireExts
      .filter(x => (state.feZone === "all" || x.zone === state.feZone) && matchQ(state.feSearch, x.code, x.name, x.spot))
      .sort((a, b) => (a.validTo || "9999") < (b.validTo || "9999") ? -1 : 1);
    byId("fe-count").textContent = "共 " + fe.length + " 具";
    if (!fe.length) {
      feBody.append(h("tr", { class: "empty-row" }, h("td", { colspan: "10" }, "暂无灭火器,可手工录入或导入 Excel")));
    }
    fe.forEach((x, i) => {
      feBody.append(h("tr", {},
        h("td", { class: "num" }, i + 1),
        h("td", { class: "num" }, x.code),
        h("td", {}, x.zone || "—"),
        h("td", {}, x.name || "—"),
        h("td", {}, x.floor || "—"),
        h("td", {}, x.spot || "—"),
        h("td", { class: "num" }, x.prodDate || "—"),
        h("td", { class: "num" }, x.validTo || "—"),
        h("td", {}, daysBadge(x.validTo, WARN.fire)),
        h("td", { class: "actions" },
          h("button", { class: "btn sm primary", onclick: () => fireRenew(x, false) }, "换药/换新"),
          h("button", { class: "btn sm", onclick: () => feCrud.edit(x) }, "编辑"),
          h("button", { class: "btn sm danger", onclick: () => delRow(() => db.fireExts, v => db.fireExts = v, x, "灭火器 " + x.code, renderFireTables) }, "删除")
        )
      ));
    });
    fillDatalist("fire-zone-list", db.fireAlarms.map(a => a.zone).concat(db.fireExts.map(x => x.zone)));
  }
  byId("fire-tab-seg").addEventListener("click", ev => {
    const btn = ev.target.closest("button[data-tab]");
    if (!btn) return;
    state.fireTab = btn.dataset.tab;
    $$("#fire-tab-seg button").forEach(b => b.classList.toggle("on", b === btn));
    byId("fire-alarms-pane").hidden = state.fireTab !== "alarms";
    byId("fire-exts-pane").hidden = state.fireTab !== "exts";
  });
  byId("fa-search").addEventListener("input", ev => { state.faSearch = ev.target.value; renderFireTables(); });
  byId("fe-search").addEventListener("input", ev => { state.feSearch = ev.target.value; renderFireTables(); });
  byId("fa-zone-filter").addEventListener("change", ev => { state.faZone = ev.target.value; renderFireTables(); });
  byId("fe-zone-filter").addEventListener("change", ev => { state.feZone = ev.target.value; renderFireTables(); });
  RENDER.fire = renderFireTables;

  /* ================= 到期提醒 ================= */
  function resetReminderForm() {
    state.editReminder = null;
    byId("rm-form").reset();
    byId("rf-cycle").value = 12;
    byId("rm-form-title").textContent = "新增提醒";
    byId("rf-submit").textContent = "保存";
    byId("rf-cancel").hidden = true;
  }
  byId("rf-cancel").addEventListener("click", resetReminderForm);

  byId("rm-form").addEventListener("submit", ev => {
    ev.preventDefault();
    const data = {
      name: byId("rf-name").value.trim(),
      cat: byId("rf-cat").value,
      due: byId("rf-due").value,
      cycle: Math.max(0, Number(byId("rf-cycle").value) || 0),
      owner: byId("rf-owner").value.trim()
    };
    if (!data.name || !data.due) return;
    if (state.editReminder) {
      Object.assign(state.editReminder, data);
      toast("已更新提醒");
    } else {
      db.reminders.push(Object.assign({ id: "M" + uid() }, data));
      toast("已添加提醒");
    }
    save();
    resetReminderForm();
    renderReminderTable();
    renderNavBadges();
  });

  function renderReminderTable() {
    const tbody = $("#rm-table tbody");
    tbody.innerHTML = "";
    const list = [...db.reminders].sort((a, b) => a.due < b.due ? -1 : 1);
    byId("rm-count").textContent = "共 " + list.length + " 项,按到期日排序";
    if (!list.length) {
      tbody.append(h("tr", { class: "empty-row" }, h("td", { colspan: "6" }, "暂无提醒事项")));
      return;
    }
    list.forEach(r => {
      tbody.append(h("tr", {},
        h("td", { class: "desc-cell" }, r.name),
        h("td", {}, r.cat),
        h("td", { class: "num" }, r.due),
        h("td", {}, daysBadge(r.due, 30)),
        h("td", {}, r.owner || "—"),
        h("td", { class: "actions" },
          h("button", { class: "btn sm primary", onclick: () => completeReminder(r) }, r.cycle ? "完成,顺延 " + r.cycle + " 个月" : "完成并移除"),
          h("button", { class: "btn sm", onclick: () => {
            state.editReminder = r;
            byId("rf-name").value = r.name; byId("rf-cat").value = r.cat;
            byId("rf-due").value = r.due; byId("rf-cycle").value = r.cycle; byId("rf-owner").value = r.owner || "";
            byId("rm-form-title").textContent = "编辑提醒";
            byId("rf-submit").textContent = "保存修改";
            byId("rf-cancel").hidden = false;
            byId("rf-name").focus();
          } }, "编辑"),
          h("button", { class: "btn sm danger", onclick: () => delRow(() => db.reminders, v => db.reminders = v, r, "提醒『" + r.name + "』", renderReminderTable) }, "删除")
        )
      ));
    });
  }

  function completeReminder(r) {
    if (r.cycle) {
      const base = parseD(r.due) > today() ? parseD(r.due) : today();
      r.due = fmt(addMonths(base, r.cycle));
      toast("已顺延至 " + r.due);
    } else {
      db.reminders = db.reminders.filter(x => x !== r);
      toast("已完成并移除");
    }
    save();
    renderReminderTable();
    renderNavBadges();
  }

  RENDER.reminders = renderReminderTable;

  /* ================= Excel 导入 ================= */
  const normKey = s => String(s).toLowerCase().replace(/[\s*()()/／\\\-_—:.:。、]/g, "");

  function normDateVal(v) {
    if (v == null || v === "") return "";
    if (v instanceof Date && !isNaN(v)) return fmt(v);
    if (typeof v === "number" && v > 20000 && v < 80000) {
      // Excel 序列日期(以 UTC 计算,避免时区偏移)
      const d = new Date(Math.round((v - 25569) * DAY));
      return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
    }
    let s = String(v).trim().replace(/[年月./]/g, "-").replace(/日/g, "");
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
    return "";
  }

  function mapHzStatus(s, hasClosed) {
    if (hasClosed) return "已闭环";
    s = String(s || "");
    if (/闭环|完成|关闭|完毕|销项/.test(s)) return "已闭环";
    if (/整改中|进行|处理中|跟进中/.test(s)) return "整改中";
    return "待整改";
  }

  const IMPORT_SPECS = {
    hazards: {
      title: "导入隐患风险清单",
      help: "识别列:自动编号、区域、问题描述(必填)、填报人、反馈日期、跟进人、进展状态、后续/备注、预计修复日期、实际修复日期,以及可选的等级/类型/部门。照片列无法从 Excel 带入,导入后在清单里点相机图标补传。",
      template: ["自动编号", "区域", "问题描述", "填报人", "反馈日期", "跟进人", "进展状态", "后续/备注", "预计修复日期", "实际修复日期", "等级", "类型", "部门"],
      fields: {
        id: ["自动编号", "编号", "隐患编号"],
        area: ["区域", "所在区域", "位置"],
        desc: ["问题描述", "隐患描述", "问题", "描述"],
        reporter: ["填报人", "上报人", "报告人"],
        found: ["反馈日期", "发现日期", "上报日期"],
        owner: ["跟进人", "责任人", "负责人"],
        status: ["进展状态", "状态", "进展"],
        note: ["后续备注", "备注", "后续"],
        due: ["预计修复日期", "预计完成日期", "整改期限"],
        closed: ["实际修复日期", "完成日期", "闭环日期"],
        level: ["等级", "风险等级", "隐患等级"],
        type: ["类型", "隐患类型"],
        dept: ["部门", "责任部门"]
      },
      dates: ["found", "due", "closed"],
      previewCols: [["id", "编号"], ["area", "区域"], ["desc", "问题描述"], ["found", "反馈日期"], ["status", "状态"], ["due", "预计修复"]],
      normalize(r) {
        if (!r.desc) return null;
        const level = LEVELS.includes(r.level) ? r.level : "一般";
        const found = r.found || todayStr();
        const closed = r.closed || null;
        const status = mapHzStatus(r.status, !!closed);
        return {
          id: r.id || "",
          desc: r.desc, area: r.area || "", reporter: r.reporter || "",
          owner: r.owner || "", note: r.note || "",
          found, level,
          due: r.due || fmt(addDays(parseD(found), LEVEL_DUE[level])),
          closed: status === "已闭环" ? (closed || r.due || found) : null,
          status,
          type: r.type || "其他", dept: r.dept || "",
          source: "导入", photoBefore: null, photoAfter: null
        };
      },
      apply(rows, mode) {
        if (mode === "replace") { db.hazards = []; db.meta.seq = {}; }
        const existing = new Set(db.hazards.map(x => x.id));
        rows.forEach(r => {
          const rec = Object.assign({}, r);
          rec.id = rec.id && !existing.has(rec.id) ? rec.id : nextHazardId();
          existing.add(rec.id);
          db.hazards.push(rec);
        });
      }
    },
    equipment: {
      title: "导入特种设备台账",
      help: "识别列:申请号、设备注册代码、使用证号、设备名称(必填)、设备种类、设备类别、使用单位、使用地点、上次检验日期、下次检验日期、检验周期、安全管理员、状态、备注。",
      template: ["申请号", "设备注册代码", "使用证号", "设备名称", "设备种类", "设备类别", "使用单位", "使用地点", "上次检验日期", "下次检验日期", "检验周期(月)", "安全管理员", "状态", "备注"],
      fields: {
        applyNo: ["申请号"],
        regCode: ["设备注册代码", "注册代码", "设备代码"],
        useCert: ["使用证号", "使用登记证号"],
        name: ["设备名称", "名称"],
        kind: ["设备种类", "种类"],
        cat: ["设备类别", "类别"],
        unit: ["使用单位"],
        place: ["使用地点", "安装地点", "地点"],
        lastInspect: ["上次检验日期", "检验日期"],
        nextInspect: ["下次检验日期", "下次检验", "下检日期"],
        cycle: ["检验周期月", "检验周期", "周期"],
        manager: ["安全管理员", "管理人员", "管理员"],
        status: ["状态", "设备状态"],
        note: ["备注"]
      },
      dates: ["lastInspect", "nextInspect"],
      previewCols: [["name", "设备名称"], ["useCert", "使用证号"], ["place", "使用地点"], ["nextInspect", "下次检验"], ["status", "状态"]],
      normalize(r) {
        if (!r.name) return null;
        return Object.assign({}, r, {
          cycle: Number(r.cycle) || 12,
          status: ["在用", "停用", "报废"].includes(r.status) ? r.status : "在用"
        });
      },
      apply: stdApply(() => db.equipment, v => db.equipment = v)
    },
    certs: {
      title: "导入人员证书台账",
      help: "识别列:姓名(必填)、部门、岗位、证书名称(必填)、证书编号、发证机关、发证时间、有效期(至)、备注。「序号」列自动忽略。",
      template: ["序号", "姓名", "部门", "岗位", "证书名称", "证书编号", "发证机关", "发证时间", "有效期至", "备注"],
      fields: {
        name: ["姓名"],
        dept: ["部门"],
        post: ["岗位", "工种"],
        cert: ["证书名称", "证书", "资格名称"],
        certNo: ["证书编号", "证号"],
        authority: ["发证机关", "发证单位"],
        issueDate: ["发证时间", "发证日期", "初领日期"],
        expiry: ["有效期至", "有效期", "到期日期", "复审日期"],
        note: ["备注"]
      },
      dates: ["issueDate", "expiry"],
      previewCols: [["name", "姓名"], ["dept", "部门"], ["cert", "证书名称"], ["expiry", "有效期至"]],
      normalize(r) {
        if (!r.name || !r.cert) return null;
        return Object.assign({}, r);
      },
      apply: stdApply(() => db.certs, v => db.certs = v)
    },
    fireAlarms: {
      title: "导入报警器清单",
      help: "识别列:编号(必填)、区位、设备名称、点位、检验日期、有效期至(必填)。「序号」列自动忽略。",
      template: ["序号", "编号", "区位", "设备名称", "点位", "检验日期", "有效期至"],
      fields: {
        code: ["编号"],
        zone: ["区位", "区域"],
        name: ["设备名称", "名称", "类型"],
        spot: ["点位", "位置"],
        inspectDate: ["检验日期", "检测日期"],
        validTo: ["有效期至", "有效期", "到期日期"]
      },
      dates: ["inspectDate", "validTo"],
      previewCols: [["code", "编号"], ["zone", "区位"], ["name", "设备名称"], ["spot", "点位"], ["validTo", "有效期至"]],
      normalize(r) { return r.code ? Object.assign({ note: "" }, r) : null; },
      apply: stdApply(() => db.fireAlarms, v => db.fireAlarms = v)
    },
    fireExts: {
      title: "导入灭火器清单",
      help: "识别列:编号(必填)、区位、设备名称、楼层、点位、生产日期、有效期至(必填)。「序号」列自动忽略。",
      template: ["序号", "编号", "区位", "设备名称", "楼层", "点位", "生产日期", "有效期至"],
      fields: {
        code: ["编号"],
        zone: ["区位", "区域"],
        name: ["设备名称", "名称", "类型"],
        floor: ["楼层"],
        spot: ["点位", "位置"],
        prodDate: ["生产日期", "出厂日期"],
        validTo: ["有效期至", "有效期", "到期日期"]
      },
      dates: ["prodDate", "validTo"],
      previewCols: [["code", "编号"], ["zone", "区位"], ["name", "设备名称"], ["floor", "楼层"], ["validTo", "有效期至"]],
      normalize(r) { return r.code ? Object.assign({ note: "" }, r) : null; },
      apply: stdApply(() => db.fireExts, v => db.fireExts = v)
    }
  };
  function stdApply(coll, setColl) {
    return function (rows, mode) {
      const withIds = rows.map(r => Object.assign({ id: uid() }, r));
      if (mode === "replace") setColl(withIds);
      else setColl(coll().concat(withIds));
    };
  }

  function openImport(specKey) {
    state.importSpec = specKey;
    state.importRows = null;
    const spec = IMPORT_SPECS[specKey];
    byId("import-title").textContent = spec.title;
    byId("import-help").textContent = spec.help + " 支持 .xlsx / .xls / .csv,第一张工作表,首行为表头;列顺序随意,按列名自动识别。";
    byId("import-file").value = "";
    byId("import-result").hidden = true;
    byId("import-apply").disabled = true;
    byId("import-overlay").classList.add("open");
  }
  document.addEventListener("click", ev => {
    const imp = ev.target.closest("[data-import]");
    if (imp) openImport(imp.dataset.import);
    const exp = ev.target.closest("[data-export]");
    if (exp) EXPORTS[exp.dataset.export]();
  });
  byId("import-close").addEventListener("click", () => byId("import-overlay").classList.remove("open"));

  byId("import-template").addEventListener("click", () => {
    const spec = IMPORT_SPECS[state.importSpec];
    downloadFile("模板_" + spec.title.replace("导入", "") + ".csv", toCSV(spec.template, []), "text/csv;charset=utf-8");
  });

  byId("import-file").addEventListener("change", async ev => {
    const file = ev.target.files[0];
    if (!file) return;
    const spec = IMPORT_SPECS[state.importSpec];
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
      // 别名表
      const aliasMap = {};
      for (const [f, names] of Object.entries(spec.fields)) names.forEach(nm => { aliasMap[normKey(nm)] = f; });
      // 在前 10 行中找匹配列最多的一行作为表头
      let headerIdx = -1, best = 0;
      for (let i = 0; i < Math.min(rows.length, 10); i++) {
        const hits = rows[i].filter(c => aliasMap[normKey(c)]).length;
        if (hits > best) { best = hits; headerIdx = i; }
      }
      if (headerIdx < 0 || best < 2) {
        byId("import-summary").textContent = "没有识别到表头,请确认第一张工作表首行是列名(可先下载模板对照)。";
        byId("import-result").hidden = false;
        byId("import-preview").innerHTML = "";
        byId("import-apply").disabled = true;
        return;
      }
      const header = rows[headerIdx];
      const colMap = {};
      const matched = [], unmatched = [];
      header.forEach((c, i) => {
        const f = aliasMap[normKey(c)];
        if (f && !(f in colMap)) { colMap[i] = f; matched.push(String(c)); }
        else if (String(c).trim() && normKey(c) !== "序号") unmatched.push(String(c));
      });
      const records = [];
      let skipped = 0;
      rows.slice(headerIdx + 1).forEach(row => {
        if (!row.some(c => c !== "" && c != null)) return;
        const obj = {};
        for (const [i, f] of Object.entries(colMap)) {
          let v = row[i];
          if (spec.dates.includes(f)) v = normDateVal(v);
          else v = v == null ? "" : String(v).trim();
          obj[f] = v;
        }
        const rec = spec.normalize(obj);
        if (rec) records.push(rec); else skipped++;
      });
      state.importRows = records;
      const sum = byId("import-summary");
      sum.innerHTML = "";
      sum.append(
        "识别到 " + records.length + " 行有效数据" + (skipped ? "(跳过 " + skipped + " 行缺必填项)" : "") + "。",
        h("br"),
        "已匹配列:" + matched.join("、")
      );
      if (unmatched.length) sum.append(h("br"), h("span", { class: "miss" }, "未识别列(将忽略):" + unmatched.join("、")));
      // 预览前 5 行
      const pv = byId("import-preview");
      pv.innerHTML = "";
      const tbl = h("table", {},
        h("thead", {}, h("tr", {}, ...spec.previewCols.map(([, label]) => h("th", {}, label)))),
        h("tbody", {}, ...records.slice(0, 5).map(r =>
          h("tr", {}, ...spec.previewCols.map(([f]) => h("td", {}, r[f] == null || r[f] === "" ? "—" : r[f])))
        ))
      );
      pv.append(tbl);
      byId("import-result").hidden = false;
      byId("import-apply").disabled = records.length === 0;
    } catch (e) {
      byId("import-summary").textContent = "文件解析失败:" + (e && e.message ? e.message : "格式不支持");
      byId("import-preview").innerHTML = "";
      byId("import-result").hidden = false;
      byId("import-apply").disabled = true;
    }
  });

  byId("import-apply").addEventListener("click", () => {
    const spec = IMPORT_SPECS[state.importSpec];
    if (!state.importRows || !state.importRows.length) return;
    const mode = $$('input[name="import-mode"]').find(r => r.checked).value;
    if (mode === "replace" && !confirm("替换将删除该清单现有全部记录,确定?")) return;
    spec.apply(state.importRows, mode);
    save();
    byId("import-overlay").classList.remove("open");
    rerenderCurrent();
    renderNavBadges();
    toast("已导入 " + state.importRows.length + " 条记录");
  });

  /* ================= CSV / 备份 / 月报 ================= */
  function downloadFile(name, content, mime) {
    const blob = new Blob([content], { type: mime });
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function toCSV(headers, rows) {
    const esc = v => {
      v = v == null ? "" : String(v);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    // BOM 让 Excel 正确识别 UTF-8 中文
    return "\uFEFF" + [headers, ...rows].map(r => r.map(esc).join(",")).join("\r\n");
  }

  function exportHazardCSV() {
    const rows = db.hazards.map(x => [x.id, x.area, x.desc, x.reporter, x.found, x.owner, x.status, x.note, x.due, x.closed || "", x.level, x.type, x.dept, x.source || ""]);
    downloadFile("隐患风险清单_" + todayStr() + ".csv",
      toCSV(["编号", "区域", "问题描述", "填报人", "反馈日期", "跟进人", "进展状态", "后续/备注", "预计修复日期", "实际修复日期", "等级", "类型", "部门", "来源"], rows),
      "text/csv;charset=utf-8");
    toast("已导出隐患清单 " + db.hazards.length + " 条");
  }
  const EXPORTS = {
    equipment() {
      const rows = db.equipment.map(e => [e.applyNo, e.regCode, e.useCert, e.name, e.kind, e.cat, e.unit, e.place, e.lastInspect, e.nextInspect, e.cycle, e.manager, e.status, e.note]);
      downloadFile("特种设备台账_" + todayStr() + ".csv",
        toCSV(["申请号", "设备注册代码", "使用证号", "设备名称", "设备种类", "设备类别", "使用单位", "使用地点", "上次检验日期", "下次检验日期", "检验周期(月)", "安全管理员", "状态", "备注"], rows),
        "text/csv;charset=utf-8");
      toast("已导出特种设备 " + db.equipment.length + " 台");
    },
    certs() {
      const list = [...db.certs].sort((a, b) => (a.expiry || "9999") < (b.expiry || "9999") ? -1 : 1);
      const rows = list.map((c, i) => [i + 1, c.name, c.dept, c.post, c.cert, c.certNo, c.authority, c.issueDate, c.expiry, c.expiry ? daysUntil(c.expiry) : "", c.note]);
      downloadFile("人员证书台账_" + todayStr() + ".csv",
        toCSV(["序号", "姓名", "部门", "岗位", "证书名称", "证书编号", "发证机关", "发证时间", "有效期至", "剩余天数", "备注"], rows),
        "text/csv;charset=utf-8");
      toast("已导出证书 " + db.certs.length + " 本");
    },
    fireAlarms() {
      const list = [...db.fireAlarms].sort((a, b) => (a.validTo || "9999") < (b.validTo || "9999") ? -1 : 1);
      const rows = list.map((a, i) => [i + 1, a.code, a.zone, a.name, a.spot, a.inspectDate, a.validTo, a.validTo ? daysUntil(a.validTo) : ""]);
      downloadFile("报警器清单_" + todayStr() + ".csv",
        toCSV(["序号", "编号", "区位", "设备名称", "点位", "检验日期", "有效期至", "剩余天数"], rows),
        "text/csv;charset=utf-8");
      toast("已导出报警器 " + db.fireAlarms.length + " 个");
    },
    fireExts() {
      const list = [...db.fireExts].sort((a, b) => (a.validTo || "9999") < (b.validTo || "9999") ? -1 : 1);
      const rows = list.map((x, i) => [i + 1, x.code, x.zone, x.name, x.floor, x.spot, x.prodDate, x.validTo, x.validTo ? daysUntil(x.validTo) : ""]);
      downloadFile("灭火器清单_" + todayStr() + ".csv",
        toCSV(["序号", "编号", "区位", "设备名称", "楼层", "点位", "生产日期", "有效期至", "剩余天数"], rows),
        "text/csv;charset=utf-8");
      toast("已导出灭火器 " + db.fireExts.length + " 具");
    }
  };
  byId("exp-hazard").addEventListener("click", exportHazardCSV);
  byId("hz-export").addEventListener("click", exportHazardCSV);
  byId("exp-check").addEventListener("click", () => {
    const rows = [...db.checkRecs].sort((a, b) => a.date < b.date ? -1 : 1)
      .map(r => [r.date, r.tplName, r.total, r.passed, r.issues]);
    downloadFile("现场检查记录台账_" + todayStr() + ".csv",
      toCSV(["检查日期", "检查表", "检查项数", "合格项数", "发现问题数"], rows), "text/csv;charset=utf-8");
    toast("已导出检查记录 " + db.checkRecs.length + " 条");
  });
  byId("exp-remind").addEventListener("click", () => {
    const rows = [...db.reminders].sort((a, b) => a.due < b.due ? -1 : 1)
      .map(r => [r.name, r.cat, r.due, daysUntil(r.due), r.cycle || "一次性", r.owner]);
    downloadFile("到期事项台账_" + todayStr() + ".csv",
      toCSV(["事项", "类别", "到期日", "剩余天数", "周期(月)", "责任人"], rows), "text/csv;charset=utf-8");
    toast("已导出到期事项 " + db.reminders.length + " 条");
  });

  byId("backup-export").addEventListener("click", async () => {
    const photos = await photoDB.all().catch(() => ({}));
    const backup = Object.assign({}, db, { photos });
    downloadFile("蓝雀EHS备份_" + todayStr() + ".json", JSON.stringify(backup), "application/json");
    toast("备份已导出(含 " + Object.keys(photos).length + " 张照片)");
  });
  byId("backup-import").addEventListener("click", () => byId("backup-file").click());
  byId("backup-file").addEventListener("change", ev => {
    const file = ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const d = JSON.parse(reader.result);
        if (!d || !Array.isArray(d.hazards) || !d.meta) throw new Error("bad");
        if (!confirm("导入将覆盖当前全部数据(隐患 " + db.hazards.length + " 条 → " + d.hazards.length + " 条),确定继续?")) return;
        const photos = d.photos || {};
        delete d.photos;
        db = Object.assign(defaults(), d);
        db.meta = Object.assign(defaults().meta, d.meta || {});
        save();
        await photoDB.clear().catch(() => {});
        for (const [id, data] of Object.entries(photos)) await photoDB.put(id, data);
        updateUserUI();
        rerenderCurrent();
        renderNavBadges();
        toast("备份已导入");
      } catch (e) {
        toast("文件格式不正确,导入失败");
      }
    };
    reader.readAsText(file);
  });

  RENDER.export = function () {
    const m = today();
    byId("report-month").value = m.getFullYear() + "-" + String(m.getMonth() + 1).padStart(2, "0");
    byId("backup-stats").textContent =
      "隐患 " + db.hazards.length + " · 检查 " + db.checkRecs.length + " · 设备 " + db.equipment.length +
      " · 证书 " + db.certs.length + " · 消防 " + (db.fireAlarms.length + db.fireExts.length) + " · 提醒 " + db.reminders.length;
  };

  /* ---------- 月度报告 ---------- */
  byId("report-gen").addEventListener("click", () => {
    const val = byId("report-month").value;
    if (!val) return;
    const [y, m] = val.split("-").map(Number);
    buildReport(y, m);
    byId("report-overlay").classList.add("open");
  });
  byId("report-close").addEventListener("click", () => byId("report-overlay").classList.remove("open"));
  byId("report-print").addEventListener("click", () => window.print());

  function buildReport(y, m) {
    const from = new Date(y, m - 1, 1), to = new Date(y, m, 0);
    const inMonth = s => { const d = parseD(s); return d >= from && d <= to; };
    const added = db.hazards.filter(x => inMonth(x.found));
    const closed = db.hazards.filter(x => x.closed && inMonth(x.closed));
    const openEnd = db.hazards.filter(x => parseD(x.found) <= to && (!x.closed || parseD(x.closed) > to));
    const overdueEnd = openEnd.filter(x => x.due && parseD(x.due) < to);
    const rate = added.length ? Math.round(added.filter(x => !isOpen(x)).length / added.length * 1000) / 10 : null;
    const recs = db.checkRecs.filter(r => inMonth(r.date));
    const recIssues = recs.reduce((s, r) => s + r.issues, 0);
    const nextFrom = new Date(y, m, 1), nextTo = new Date(y, m + 1, 0);
    const nextDue = expiringSources().filter(x => { const d = parseD(x.due); return d >= nextFrom && d <= nextTo; })
      .sort((a, b) => a.due < b.due ? -1 : 1);

    const countBy = (arr, key) => {
      const map = {};
      arr.forEach(x => { const k = x[key] || "未指定"; map[k] = (map[k] || 0) + 1; });
      return Object.entries(map).sort((a, b) => b[1] - a[1]);
    };
    const distTable = (name, entries, total) => {
      if (!entries.length) return h("p", {}, "本月无新增隐患。");
      return h("table", {},
        h("thead", {}, h("tr", {}, h("th", {}, name), h("th", {}, "数量"), h("th", {}, "占比"))),
        h("tbody", {}, ...entries.map(([k, v]) =>
          h("tr", {}, h("td", {}, k), h("td", {}, v), h("td", {}, Math.round(v / total * 100) + "%"))
        ))
      );
    };

    const page = byId("report-page");
    page.innerHTML = "";
    page.append(
      h("h1", {}, db.meta.org + " EHS 月度报告"),
      h("div", { class: "rp-sub" }, y + " 年 " + m + " 月 · 生成日期 " + todayStr()),
      h("h2", {}, "一、总体情况"),
      h("p", {}, "本月新增隐患 " + added.length + " 项,闭环 " + closed.length + " 项" +
        (rate == null ? "" : ",当月新增隐患整改率 " + rate + "%") +
        ";月末未闭环 " + openEnd.length + " 项,其中逾期 " + overdueEnd.length + " 项。" +
        "开展现场检查 " + recs.length + " 次,检查发现并转入整改 " + recIssues + " 项。"),
      h("h2", {}, "二、新增隐患分布"),
      distTable("类型", countBy(added, "type"), added.length),
      distTable("部门", countBy(added, "dept"), added.length),
      h("h2", {}, "三、月末未闭环隐患清单")
    );
    if (openEnd.length) {
      page.append(h("table", {},
        h("thead", {}, h("tr", {}, ...["编号", "区域", "问题描述", "等级", "跟进人", "预计修复", "状态"].map(t => h("th", {}, t)))),
        h("tbody", {}, ...[...openEnd].sort((a, b) => (a.due || "9999") < (b.due || "9999") ? -1 : 1).map(x =>
          h("tr", {}, h("td", {}, x.id), h("td", {}, x.area || "—"), h("td", {}, x.desc), h("td", {}, x.level), h("td", {}, x.owner || "—"), h("td", {}, x.due || "—"), h("td", {}, x.due && parseD(x.due) < to ? "逾期" : x.status))
        ))
      ));
    } else {
      page.append(h("p", {}, "月末所有隐患均已闭环。"));
    }
    page.append(h("h2", {}, "四、下月到期事项(设备检验 / 证书复审 / 消防器材 / 其他)"));
    if (nextDue.length) {
      page.append(h("table", {},
        h("thead", {}, h("tr", {}, ...["类别", "事项", "到期日", "位置/责任人"].map(t => h("th", {}, t)))),
        h("tbody", {}, ...nextDue.map(r =>
          h("tr", {}, h("td", {}, r.cat), h("td", {}, r.label), h("td", {}, r.due), h("td", {}, r.meta || "—"))
        ))
      ));
    } else {
      page.append(h("p", {}, "下月暂无到期的检验、证照或演练事项。"));
    }
    page.append(h("div", { class: "rp-foot" },
      h("span", {}, "编制:" + (db.meta.userName || "EHS 管理员")),
      h("span", {}, "审核:__________"),
      h("span", {}, "日期:" + todayStr())
    ));
  }

  /* ================= 自动同步(sync-data.json) ================= */
  const SYNC_MODULES = ["hazards", "equipment", "certs", "fireAlarms", "fireExts"];
  async function checkSync() {
    if (!/^https?:$/.test(location.protocol)) return;
    try {
      const res = await fetch("sync-data.json?ts=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      if (!d || !d.generatedAt || d.generatedAt === db.meta.lastSync) return;
      const mods = SYNC_MODULES.filter(k => Array.isArray(d[k]));
      if (!mods.length) return;
      state.syncData = d;
      byId("sync-info").textContent = "(生成于 " + d.generatedAt + ",包含:" + mods.join("、") + ")";
      byId("sync-banner").hidden = false;
    } catch (e) { /* 无同步文件时静默 */ }
  }
  byId("sync-apply").addEventListener("click", () => {
    const d = state.syncData;
    if (!d) return;
    SYNC_MODULES.forEach(k => {
      if (!Array.isArray(d[k])) return;
      const spec = IMPORT_SPECS[k];
      const rows = d[k].map(r => spec.normalize(r)).filter(Boolean);
      spec.apply(rows, "replace");
    });
    db.meta.lastSync = d.generatedAt;
    save();
    byId("sync-banner").hidden = true;
    rerenderCurrent();
    renderNavBadges();
    toast("同步数据已导入");
  });
  byId("sync-dismiss").addEventListener("click", () => {
    if (state.syncData) { db.meta.lastSync = state.syncData.generatedAt; save(); }
    byId("sync-banner").hidden = true;
  });

  /* ================= 系统设置 ================= */
  RENDER.settings = function () {
    byId("set-org").value = db.meta.org;
    byId("set-user").value = db.meta.userName || "";
    byId("set-incident").value = db.meta.lastIncident;
    byId("set-depts").value = db.depts.join("\n");
    byId("set-types").value = db.types.join("\n");
  };
  byId("set-save-base").addEventListener("click", () => {
    db.meta.org = byId("set-org").value.trim() || db.meta.org;
    db.meta.userName = byId("set-user").value.trim();
    if (byId("set-incident").value) db.meta.lastIncident = byId("set-incident").value;
    save();
    updateUserUI();
    toast("基础信息已保存");
  });
  byId("set-save-depts").addEventListener("click", () => {
    const list = byId("set-depts").value.split("\n").map(s => s.trim()).filter(Boolean);
    if (!list.length) { toast("至少保留一个部门"); return; }
    db.depts = [...new Set(list)];
    save();
    toast("部门列表已保存");
  });
  byId("set-save-types").addEventListener("click", () => {
    const list = byId("set-types").value.split("\n").map(s => s.trim()).filter(Boolean);
    if (!list.length) { toast("至少保留一个类型"); return; }
    db.types = [...new Set(list)];
    save();
    toast("隐患类型已保存");
  });
  byId("set-clear").addEventListener("click", async () => {
    if (!confirm("清空全部隐患、检查记录、特种设备、证书、消防器材、提醒事项和照片?\n检查模板与设置会保留。建议先导出备份。")) return;
    db.hazards = [];
    db.checkRecs = [];
    db.equipment = [];
    db.certs = [];
    db.fireAlarms = [];
    db.fireExts = [];
    db.reminders = [];
    db.meta.seq = {};
    db.meta.demo = false;
    save();
    await photoDB.clear().catch(() => {});
    rerenderCurrent();
    renderNavBadges();
    toast("已清空,现在录入的就是正式数据了");
  });
  byId("set-demo").addEventListener("click", () => {
    if (!confirm("恢复演示数据会覆盖当前全部业务数据,确定?")) return;
    db = seedDemo(defaults());
    save();
    updateUserUI();
    rerenderCurrent();
    renderNavBadges();
    toast("已恢复演示数据");
  });

  /* ================= 启动 ================= */
  function rerenderCurrent() { (RENDER[state.view] || (() => {}))(); }

  function updateUserUI() {
    const name = db.meta.userName || "EHS 管理员";
    byId("user-name").textContent = name;
    byId("user-avatar").textContent = name.slice(0, 1);
  }

  byId("theme-toggle").addEventListener("click", () => {
    const root = document.documentElement;
    const dark = root.dataset.theme === "dark" ||
      (!root.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
    root.dataset.theme = dark ? "light" : "dark";
    try { localStorage.setItem("lanqueEHS.theme", root.dataset.theme); } catch (e) {}
    rerenderCurrent();
  });
  try {
    const savedTheme = localStorage.getItem("lanqueEHS.theme");
    if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  } catch (e) {}

  const now = new Date();
  byId("page-date").textContent = now.getFullYear() + " 年 " + (now.getMonth() + 1) + " 月 " + now.getDate() + " 日";

  db = load();
  updateUserUI();
  switchView("dashboard");
  checkSync();
})();
